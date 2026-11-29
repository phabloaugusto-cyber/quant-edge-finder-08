import { describe, expect, test } from "bun:test";
import { simulateSwingB3, swingCosts, swingExit, swingStats, type SwingTrade } from "../../src/lib/b3-swing";
// B3 15m bars (UTC). 13:00Z = 10:00 BRT.
const bar = (ts: string, o: number, h: number, l: number, c: number) => ({ ts, open: o, high: h, low: l, close: c });
function days(n: number, price = 100) {
  const out = []; const start = Date.parse("2026-11-02T13:00:00Z");
  for (let i = 0; i < n; i++) { const t = new Date(start + i * 86_400_000).toISOString(); out.push(bar(t, price, price + 0.1, price - 0.1, price)); }
  return out;
}
describe("Carteira Swing B3", () => {
  test("cost is 0.06% round trip", () => { expect(swingCosts(100)).toBeCloseTo(0.06, 10); });
  test("no forced session close: position stays open across sessions until target", () => {
    const bars = [...days(3), bar("2026-11-05T13:00:00Z", 100, 103.5, 100, 103)];
    const e = swingExit({ bars, direction: "long", entry: 100, stop: 98.5, target: 103 });
    expect(e?.price).toBe(103); expect(e?.reason).toBe("alvo");
  });
  test("original stop is respected", () => {
    const e = swingExit({ bars: [bar("2026-11-02T13:00:00Z", 100, 100.2, 98, 98.4)], direction: "long", entry: 100, stop: 98.5, target: 103 });
    expect(e?.price).toBe(98.5); expect(e?.reason).toBe("stop");
  });
  test("trailing after +1R protects profit", () => {
    const bars = [bar("2026-11-02T13:00:00Z", 100, 101.6, 100, 101.5), bar("2026-11-03T13:00:00Z", 101.5, 102.4, 101.5, 102.2), bar("2026-11-04T13:00:00Z", 102, 102, 100.5, 100.6)];
    const e = swingExit({ bars, direction: "long", entry: 100, stop: 98.5, target: 103 });
    expect(e?.reason).toBe("proteção progressiva"); expect(e?.price).toBeCloseTo(100.7, 10);
  });
  test("closes at the 10th session when nothing is hit", () => {
    const e = swingExit({ bars: days(11), direction: "long", entry: 100, stop: 98.5, target: 103 });
    expect(e?.reason).toBe("limite de 10 pregões"); expect(e?.sessions).toBe(10); expect(e?.at.slice(0, 10)).toBe("2026-11-11");
  });
  test("before 10 complete sessions the trade stays open, never counted as closed", () => {
    expect(swingExit({ bars: days(10), direction: "long", entry: 100, stop: 98.5, target: 103 })).toBeNull();
  });
  test("one position per asset: a new approval while open is ignored", () => {
    const bars = days(12);
    const r = simulateSwingB3([{ id: "a", assetId: "x", generatedAt: "2026-11-01T13:00:00Z", direction: "long", stop: 98.5, target: 103 }, { id: "b", assetId: "x", generatedAt: "2026-11-03T13:00:00Z", direction: "long", stop: 98.5, target: 103 }], new Map([["x", bars]]), "swing");
    expect(r.trades.length).toBe(1);
  });
  test("profit factor and max drawdown on net results", () => {
    const t = (net: number, at: string): SwingTrade => ({ decisionId: at, assetId: "x", mode: "swing", entryAt: at, entry: 1, exitAt: at, exit: 1, reason: "", gross: net, costs: 0, net, sessions: 1 });
    const s = swingStats([t(2, "1"), t(-1, "2"), t(-2, "3"), t(1, "4")]);
    expect(s.profitFactor).toBe(1); expect(s.maxDrawdown).toBe(3); expect(s.net).toBe(0);
  });
});
test("1h bars: 10-session limit also works with hourly candles", () => {
  const bars = Array.from({ length: 11 }, (_, i) => ({ ts: new Date(Date.parse("2026-11-02T19:00:00Z") + i * 86_400_000).toISOString(), open: 100, high: 100.1, low: 99.9, close: 100 }));
  const e = swingExit({ bars, direction: "long", entry: 100, stop: 98.5, target: 103, barMs: 3_600_000 });
  expect(e?.at).toBe("2026-11-11T20:00:00.000Z");
});
