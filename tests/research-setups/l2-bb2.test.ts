import { describe, expect, test } from "bun:test";
import { l2Bb2Episodes, l2Bb2ForwardStatus, l2Bb2Returns, L2_BB2_HOLDOUT, type ResearchBar } from "../../src/lib/research-setups/l2-bb2";

const day = (i: number) => new Date(Date.UTC(2020, 0, 1) + i * 86_400_000).toISOString();
const mk = (closes: number[], opens?: number[]): ResearchBar[] => closes.map((c, i) => ({ ts: day(i), open: opens?.[i] ?? c, high: c, low: c, close: c, volume: 1 }));
const warmup = [...Array.from({ length: 241 }, (_, i) => 100 + i * 0.1), ...Array(19).fill(140)];
// No índice 260: SMA20 = 139,4, DP20 populacional = √6,84, banda inferior = 139,4 − 2√6,84; SMA200 ≈ 126,605.
const signal = 128;

describe("l2Bb2Episodes", () => {
  test("SMA20, DP20 populacional e gatilho close > SMA200 e close < SMA20 − 2·DP20", () => {
    const eps = l2Bb2Episodes(mk([...warmup, signal]));
    expect(eps).toHaveLength(1);
    const e = eps[0]!;
    expect(e.signalIdx).toBe(260);
    expect(e.sma20).toBeCloseTo(139.4, 10);
    expect(e.sd20).toBeCloseTo(Math.sqrt(6.84), 10);
    expect(e.lowerBand).toBeCloseTo(139.4 - 2 * Math.sqrt(6.84), 10);
    expect(e.signalClose).toBeGreaterThan(e.sma200);
    expect(e.signalClose).toBeLessThan(e.lowerBand);
    expect(e.status).toBe("signal");
  });

  test("compra na abertura seguinte e sai por SMA20 na abertura seguinte", () => {
    const closes = [...warmup, signal, 127, 126, 150, 151];
    const opens = closes.map((c) => c + 0.5);
    const eps = l2Bb2Episodes(mk(closes, opens));
    expect(eps).toHaveLength(1);
    const e = eps[0]!;
    expect(e.entryPrice).toBe(opens[261]);
    expect(e.exitReason).toBe("sma20");
    expect(e.exitSignalTs).toBe(day(263));
    expect(e.exitPrice).toBe(opens[264]);
    expect(e.barsHeld).toBe(3);
    expect(e.status).toBe("closed");
  });

  test("trava de 20 pregões e remoção de barras de preenchimento antes do cálculo", () => {
    const closes = [...warmup, signal, ...Array.from({ length: 20 }, (_, i) => 127 - i * 0.1), 125];
    const bars = mk(closes);
    bars.splice(100, 0, { ts: day(100), open: 1, high: 1, low: 1, close: 1, volume: 0 });
    const eps = l2Bb2Episodes(bars);
    expect(eps).toHaveLength(1);
    const e = eps[0]!;
    expect(e.signalIdx).toBe(260);
    expect(e.exitReason).toBe("max_bars");
    expect(e.barsHeld).toBe(20);
    expect(e.exitSignalTs).toBe(day(280));
    expect(e.exitTs).toBe(day(281));
    expect(e.status).toBe("closed");
  });
});

describe("custos e regra de parada", () => {
  test.each([
    ["SPY", 1.948, 10.454],
    ["QQQ", 2.363, 13.449],
    ["IWM", 3.0, 15.0],
  ])("retorno líquido base/estresse de %s", (symbol, base, stress) => {
    const r = l2Bb2Returns(symbol, 100, 101);
    expect(r.grossPct).toBeCloseTo(1, 10);
    expect(r.netBasePct).toBeCloseTo(1 - base / 100, 10);
    expect(r.netStressPct).toBeCloseTo(1 - stress / 100, 10);
    expect(r.costBaseBps).toBe(base);
    expect(r.costStressBps).toBe(stress);
  });

  test("pré-piloto e avaliação de piloto", () => {
    const now = Date.parse("2027-06-01T00:00:00Z");
    expect(l2Bb2ForwardStatus([], now).tier).toBe("pre_piloto");
    expect(l2Bb2ForwardStatus([0.5, 0.2, -0.1, 0.4], now).tier).toBe("pre_piloto");
    expect(l2Bb2ForwardStatus(Array(10).fill(0.3), now).tier).toBe("avaliar_piloto");
  });

  test("parada (a): dez episódios com média não positiva", () => {
    const now = Date.parse("2027-06-01T00:00:00Z");
    expect(l2Bb2ForwardStatus([...Array(9).fill(0.1), -0.9], now).reason).toContain("parada (a)");
  });

  test("parada (b): média abaixo do limite do hold-out a partir de cinco episódios", () => {
    const now = Date.parse("2027-06-01T00:00:00Z");
    const limit = L2_BB2_HOLDOUT.baseMeanPct - (2 * L2_BB2_HOLDOUT.baseSdPct) / Math.sqrt(5);
    expect(l2Bb2ForwardStatus(Array(5).fill(limit - 0.01), now).reason).toContain("parada (b)");
    expect(l2Bb2ForwardStatus(Array(5).fill(limit + 0.01), now).killed).toBe(false);
  });

  test("parada (c): 24 meses sem dez episódios e média não positiva", () => {
    const later = Date.parse("2028-12-25T00:00:00Z");
    expect(l2Bb2ForwardStatus([], later).reason).toContain("parada (c)");
    expect(l2Bb2ForwardStatus([0.2], later).tier).toBe("pre_piloto");
  });
});
