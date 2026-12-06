import { describe, expect, test } from "bun:test";
import { atr14, currentState, featureSeries, finalBars, rsi14, suspectInWindow, volBucket, rsiBucket, type Bar } from "../../src/lib/consulta/features";

describe("indicadores", () => {
  test("RSI(14) Wilder: série só subindo = 100; alternada simétrica = 50", () => {
    const up = Array.from({ length: 20 }, (_, i) => 100 + i);
    expect(rsi14(up)[14]).toBe(100);
    const alt = Array.from({ length: 30 }, (_, i) => (i % 2 ? 101 : 100));
    expect(rsi14(alt)[14]!).toBeCloseTo(50, 10);
  });
  test("ATR(14) com TR constante", () => {
    const c = Array.from({ length: 20 }, () => 10), h = c.map((x) => x + 1), l = c.map((x) => x - 1);
    expect(atr14(h, l, c)[14]).toBe(2);
    expect(atr14(h, l, c)[19]).toBe(2);
  });
  test("baldes fixos", () => {
    expect(rsiBucket(29.99)).toBe("sobrevendido"); expect(rsiBucket(30)).toBe("neutro"); expect(rsiBucket(70)).toBe("neutro"); expect(rsiBucket(70.01)).toBe("sobrecomprado");
    expect(volBucket(0.33)).toBe("baixa"); expect(volBucket(0.5)).toBe("media"); expect(volBucket(2 / 3)).toBe("media"); expect(volBucket(0.7)).toBe("alta");
  });
});

// Série sintética determinística (LCG). Valores esperados calculados pelo features.py offline sobre a MESMA série.
function synthetic(): Bar[] {
  let x = 20261205;
  const u = () => { x = (1664525 * x + 1013904223) % 4294967296; return x / 4294967296; };
  const out: Bar[] = []; let prev = 100;
  for (let i = 0; i < 900; i++) {
    const r = (u() - 0.5) * 0.04, o = prev * (1 + (u() - 0.5) * 0.01), c = prev * (1 + r);
    const h = Math.max(o, c) * (1 + u() * 0.01), l = Math.min(o, c) * (1 - u() * 0.01);
    out.push({ ts: new Date(Date.UTC(2020, 0, 1) + i * 86_400_000).toISOString(), open: o, high: h, low: l, close: c, volume: 1000 }); prev = c;
  }
  return out;
}
const EXPECTED: [number, string, number, number, number, number][] = [
  [776, "alta|neutro|baixa", 66.56042262961708, 0.19047619047619047, 2.3156702841164973, 103.52508256099743],
  [800, "alta|neutro|media", 57.39779580870925, 0.5687830687830688, 2.4986339072930694, 106.83880832640028],
  [850, "alta|neutro|media", 56.02490359541374, 0.4444444444444444, 3.0353773760649596, 117.77005054931135],
  [899, "alta|neutro|media", 58.513029335107866, 0.4351851851851852, 3.2648815761175527, 132.33286552124264],
];

describe("paridade com o Python offline (features.py)", () => {
  test("série sintética: célula, RSI, percentil de vol, ATR e SMA200 iguais", () => {
    const bars = synthetic();
    const F = featureSeries(bars);
    expect(F[775]).toBeNull();
    for (const [i, cell, rsi, volPct, atr, sma200] of EXPECTED) {
      const f = F[i]!;
      expect(f.cell).toBe(cell);
      expect(f.rsi).toBeCloseTo(rsi, 8);
      expect(f.volPct).toBeCloseTo(volPct, 12);
      expect(f.atr).toBeCloseTo(atr, 8);
      expect(f.sma200).toBeCloseTo(sma200, 8);
    }
    expect(currentState(bars)!.cell).toBe("alta|neutro|media");
    expect(currentState(bars.slice(0, 776))).toBeNull();
  });
  test("barra de preenchimento e barra não final ficam de fora", () => {
    const bars = synthetic().slice(0, 5);
    const rows = [...bars, { ts: "2020-01-06T00:00:00.000Z", open: 1, high: 1, low: 1, close: 1, volume: 0 }];
    const last = Date.parse(bars.at(-1)!.ts);
    expect(finalBars(rows, last + 24 * 3600_000 * 10).length).toBe(5);
    expect(finalBars(bars, last + 17 * 3600_000).length).toBe(4);
  });
  test("barra suspeita da B3 (26/10/2026) é detectada na janela", () => {
    const bars: Bar[] = [{ ts: "2026-10-26T13:00:00.000Z", open: 1, high: 1, low: 1, close: 1, volume: 1 }, { ts: "2026-10-27T13:00:00.000Z", open: 1, high: 1, low: 1, close: 1, volume: 1 }];
    expect(suspectInWindow("PETR4", "B3", bars)).toEqual([{ date: "2026-10-26", barsAgo: 1 }]);
    expect(suspectInWindow("SPY", "US", bars)).toEqual([]);
  });
});
