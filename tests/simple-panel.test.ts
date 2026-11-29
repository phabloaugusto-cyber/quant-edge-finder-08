import { describe, expect, test } from "bun:test";
import { isMarketOpen, lossStreak, marketLight, protectionActive } from "../src/lib/simple-panel-rules";
const bar = (h: number, l: number, c: number) => ({ ts: "2026-12-01T14:00:00Z", open: c, high: h, low: l, close: c });
describe("Painel Simples", () => {
  test("B3 open 10:00–17:00 BRT on weekdays", () => {
    expect(isMarketOpen(Date.parse("2026-12-01T13:30:00Z"), "B3")).toBe(true); // 10:30 BRT
    expect(isMarketOpen(Date.parse("2026-12-01T20:30:00Z"), "B3")).toBe(false); // 17:30 BRT
    expect(isMarketOpen(Date.parse("2026-11-29T15:00:00Z"), "B3")).toBe(false); // domingo
  });
  test("US open 09:30–16:00 NY", () => { expect(isMarketOpen(Date.parse("2026-12-01T15:00:00Z"), "US")).toBe(true); expect(isMarketOpen(Date.parse("2026-12-01T14:00:00Z"), "US")).toBe(false); });
  test("lights", () => {
    const now = 1_000_000_000_000;
    expect(marketLight(true, now - 60_000, now, 5).light).toBe("green");
    expect(marketLight(true, now - 60 * 60_000, now, 5).light).toBe("red");
    expect(marketLight(false, null, now, 5).light).toBe("yellow");
  });
  test("protection: 1.0 needs close, 2.0 a touch", () => {
    const bars = [bar(101.2, 99.9, 100.4)];
    expect(protectionActive(bars, "long", 100, 99, "close")).toBe(false);
    expect(protectionActive(bars, "long", 100, 99, "touch")).toBe(true);
  });
  test("loss streak counts only the trailing run", () => { expect(lossStreak([-1, -1, 1, -1, -2])).toBe(2); });
});
