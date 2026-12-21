import { describe, expect, test } from "bun:test";
import { engine2SetupAllowed, intrabarTrailExit, maxGapDuring } from "../../src/lib/engine2-shadow";
import { simulateEngine2Us, type E2Quote } from "../../src/lib/us-research/engine2-us";
const bar = (ts: string, o: number, h: number, l: number, c: number) => ({ ts, open: o, high: h, low: l, close: c });
const far = "9999-12-31T00:00:00.000Z";
describe("Engine 2.0 (Shadow)", () => {
  test("blocks only trend continuation", () => {
    expect(engine2SetupAllowed("Continuação de tendência")).toBe(false);
    for (const s of ["Rompimento", "Pullback", "Momentum", "Reversão", "Mean Reversion"]) expect(engine2SetupAllowed(s)).toBe(true);
  });
  test("+1R touched by the high (close below +1R) activates trailing", () => {
    // entry 100, stop 99 (R=1): high 101.2 with close 100.3, then falls -> exits at 100.2, not at the stop
    const e = intrabarTrailExit({ bars: [bar("2026-12-01T14:00:00Z", 100, 101.2, 99.9, 100.3), bar("2026-12-01T14:15:00Z", 100.3, 100.3, 98.5, 98.6)], direction: "long", entry: 100, stop: 99, target: 103, closeAt: far, barMs: 900_000 });
    expect(e?.reason).toBe("proteção +1R intrabar"); expect(e?.price).toBeCloseTo(100.2, 10);
  });
  test("short uses the low to activate", () => {
    const e = intrabarTrailExit({ bars: [bar("2026-12-01T14:00:00Z", 100, 100.1, 98.8, 99.7), bar("2026-12-01T14:15:00Z", 99.7, 101, 99.7, 100.9)], direction: "short", entry: 100, stop: 101, target: 97, closeAt: far, barMs: 900_000 });
    expect(e?.price).toBeCloseTo(99.8, 10);
  });
  test("gap check flags a 30% jump", () => {
    expect(maxGapDuring([bar("2026-10-23T20:00:00Z", 24.85, 25, 24.8, 24.85), bar("2026-10-26T13:00:00Z", 17, 17, 16.4, 16.5)], 24.85, "2026-10-23T00:00:00Z", null)).toBeGreaterThan(0.15);
  });
  test("US: ignores entries before 10:00 NY and continuation setups", () => {
    const q = (iso: string, p: number): E2Quote => ({ quoteAt: iso, bid: p, ask: p });
    // 14:50Z = 09:50 NY (Dec, EST). First eligible quote is 15:00Z = 10:00 NY.
    const quotes = new Map([["a", [q("2026-12-01T14:50:00Z", 600), q("2026-12-01T15:00:00Z", 601), q("2026-12-01T15:01:00Z", 607)]]]);
    const base = { assetId: "a", symbol: "SPY", createdAt: "2026-12-01T14:49:00Z", direction: "long" as const, stop: 595, target: 607 };
    const t = simulateEngine2Us([{ ...base, id: "c", setup: "Continuação de tendência" }, { ...base, id: "r", setup: "Rompimento" }], quotes, Date.parse("2026-12-01T16:00:00Z"));
    expect(t.length).toBe(1); expect(t[0]?.signalId).toBe("r"); expect(t[0]?.entry).toBe(601); expect(t[0]?.reason).toBe("alvo");
    expect(t[0]?.net).toBeCloseTo(100 / 601 * 6 - 100 * 0.0001948, 12);
  });
});
