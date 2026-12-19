import { describe, expect, test } from "bun:test";
import { finalDailyBars, l2Bb2EventsFromBars, ns3EventsFromBars } from "../../src/lib/research-setups/ns3-events";

describe("finalDailyBars", () => {
  test("exclui barras ainda regraváveis e barras de preenchimento", () => {
    const now = Date.parse("2026-12-08T15:00:00Z");
    const rows = [
      { ts: "2026-12-07T21:00:00Z", open: 1, high: 2, low: 1, close: 2, volume: 10 },
      { ts: "2026-12-04T21:00:00Z", open: 1, high: 1, low: 1, close: 1, volume: 0 },
      { ts: "2026-12-08T21:00:00Z", open: 1, high: 2, low: 1, close: 2, volume: 10 },
    ];
    expect(finalDailyBars(rows, now).map((b) => b.ts)).toEqual([]);
    expect(finalDailyBars(rows, now - 1).length).toBe(0);
  });
  test("com 2 barras mais novas e idade ≥ 18h → incluída", () => {
    const rows = ["2026-12-09T21:00:00Z", "2026-12-07T21:00:00Z", "2026-12-08T21:00:00Z"].map((ts) => ({ ts, open: 1, high: 2, low: 1, close: 2, volume: 10 }));
    expect(finalDailyBars(rows, Date.parse("2026-12-09T22:00:00Z")).map((b) => b.ts)).toEqual(["2026-12-07T21:00:00.000Z"]);
  });
  test("com só 1 barra mais nova e idade < 5 dias → excluída", () => {
    const rows = ["2026-12-07T21:00:00Z", "2026-12-08T21:00:00Z"].map((ts) => ({ ts, open: 1, high: 2, low: 1, close: 2, volume: 10 }));
    expect(finalDailyBars(rows, Date.parse("2026-12-09T22:00:00Z"))).toEqual([]);
  });
  test("série parada com idade ≥ 5 dias → incluída", () => {
    const rows = [{ ts: "2026-12-07T21:00:00Z", open: 1, high: 2, low: 1, close: 2, volume: 10 }];
    expect(finalDailyBars(rows, Date.parse("2026-12-12T21:00:00Z")).map((b) => b.ts)).toEqual(["2026-12-07T21:00:00.000Z"]);
  });
});

describe("ns3EventsFromBars", () => {
  test("sinal, entrada e saída com retornos líquidos", () => {
    const day = (i: number) => new Date(Date.UTC(2027, 0, 1) + i * 86_400_000).toISOString();
    const closes = [...Array.from({ length: 260 }, (_, i) => 100 + i * 0.1), 120, 118, 117, 125, 126];
    const bars = closes.map((c, i) => ({ ts: day(i), open: c + 0.5, high: c + 1, low: c - 1, close: c, volume: 1 }));
    const ev = ns3EventsFromBars("QQQ", bars, "2026-12-05T00:00:00Z");
    expect(ev.map((e) => e.event_type)).toEqual(["signal", "entry", "exit"]);
    const x = ev[2]!;
    expect(x.entry_price).toBe(118.5);
    expect(x.price).toBe(126.5);
    expect(x.net_base_pct!).toBeCloseTo((126.5 / 118.5 - 1) * 100 - 0.02363, 9);
    expect(x.exit_reason).toBe("sma5");
  });
});

describe("l2Bb2EventsFromBars", () => {
  test("sinal, entrada e saída de L2_03_BB2 com custos corretos", () => {
    const day = (i: number) => new Date(Date.UTC(2027, 0, 1) + i * 86_400_000).toISOString();
    const warmup = [...Array.from({ length: 241 }, (_, i) => 100 + i * 0.1), ...Array(19).fill(140)];
    const closes = [...warmup, 128, 127, 126, 150, 151];
    const bars = closes.map((c, i) => ({ ts: day(i), open: c + 0.5, high: c + 1, low: c - 1, close: c, volume: 1 }));
    const ev = l2Bb2EventsFromBars("SPY", bars);
    expect(ev.map((e) => e.event_type)).toEqual(["signal", "entry", "exit"]);
    expect(ev.every((e) => e.setup_code === "L2_03_BB2")).toBe(true);
    expect(ev[0]!.details["sma200"]).toBeCloseTo(117.485, 9);
    expect(ev[0]!.details["sma20"]).toBeCloseTo(139.4, 9);
    expect(ev[0]!.details["sd20"]).toBeCloseTo(Math.sqrt(6.84), 9);
    expect(ev[0]!.details["lowerBand"]).toBeCloseTo(139.4 - 2 * Math.sqrt(6.84), 9);
    expect(ev[0]!.details["episode_role"]).toBe("primary");
    const x = ev[2]!;
    expect(x.entry_price).toBe(127.5);
    expect(x.price).toBe(151.5);
    expect(x.exit_reason).toBe("sma20");
    expect(x.cost_base_bps).toBe(1.948);
    expect(x.cost_stress_bps).toBe(10.454);
    expect(x.net_base_pct!).toBeCloseTo((151.5 / 127.5 - 1) * 100 - 0.01948, 9);
    expect(x.net_stress_pct!).toBeCloseTo((151.5 / 127.5 - 1) * 100 - 0.10454, 9);
  });
});
