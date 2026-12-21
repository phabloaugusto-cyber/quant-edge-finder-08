import { describe, test, expect } from "bun:test";
import { US_CAPITAL, US_COST_RATE, US_CLOSE_MIN, eligibleUsSignal, isUsEntryTime, firstUsPostEntryBarEnd } from "../../src/lib/us-research/live-policy";
import { evaluateDayTradeExit } from "../../src/lib/virtual-daytrade-exit";
describe("US paper C rules", () => {
  test("100 USD per position with fractional ETF quantity", () => {
    expect(US_CAPITAL).toBe(100);
    expect(US_CAPITAL / 500).toBe(0.2);
  });
  test("US fallback round-trip cost is the SPY/QQQ average", () => { expect(US_COST_RATE).toBe(0.0002156); expect(US_CAPITAL * US_COST_RATE).toBeCloseTo(0.02156, 6); });
  test("only approved 15m opportunities", () => {
    expect(eligibleUsSignal("15m", "APROVADO")).toBe(true);
    expect(eligibleUsSignal("15m", "APROVADO COM RESSALVAS")).toBe(false);
    expect(eligibleUsSignal("1h", "APROVADO")).toBe(false);
    expect(eligibleUsSignal("15m", "OBSERVAR")).toBe(false);
    expect(eligibleUsSignal("15m", "REJEITADO")).toBe(false);
  });
  test("entry window respects NY DST and closes 30 minutes before 16:00", () => {
    expect(isUsEntryTime(Date.parse("2026-11-06T14:29:00Z"))).toBe(false);
    expect(isUsEntryTime(Date.parse("2026-11-06T14:30:00Z"))).toBe(true);
    expect(isUsEntryTime(Date.parse("2026-07-06T13:30:00Z"))).toBe(true);
    expect(isUsEntryTime(Date.parse("2026-11-06T20:30:00Z"))).toBe(false);
    expect(isUsEntryTime(Date.parse("2026-11-07T15:00:00Z"))).toBe(false);
    expect(US_CLOSE_MIN).toBe(960);
  });
  test("only candles fully after registration can trigger exits", () => {
    expect(new Date(firstUsPostEntryBarEnd("2026-11-06T15:02:00Z")).toISOString()).toBe("2026-11-06T15:30:00.000Z");
  });
  test("same-day regular-session exit uses final close", () => {
    const result = evaluateDayTradeExit({ bars: [{ts:"2026-11-06T20:45:00Z", open:100,high:100.4,low:99.9,close:100.2}], direction:"long",entry:100,stop:99,target:103,closeAt:"2026-11-06T21:00:00.000Z",barMs:900000 });
    expect(result?.price).toBe(100.2);
    expect(result?.at).toBe("2026-11-06T21:00:00.000Z");
  });
});