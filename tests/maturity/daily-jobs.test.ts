import { describe, expect, test } from "bun:test";
import { brtParts, shouldRunDailyJobs } from "../../src/lib/maturity/daily-jobs";

describe("daily post-cycle jobs schedule", () => {
  test("BRT parts", () => {
    expect(brtParts(Date.parse("2026-12-07T21:30:00Z"))).toEqual({ date: "2026-12-07", minute: 18 * 60 + 30, weekday: "Mon" });
  });
  test("runs once per weekday after 18:30 BRT", () => {
    expect(shouldRunDailyJobs(Date.parse("2026-12-07T21:15:00Z"), null)).toBe(false); // 18:15 BRT
    expect(shouldRunDailyJobs(Date.parse("2026-12-07T21:30:00Z"), "2026-12-04")).toBe(true);
    expect(shouldRunDailyJobs(Date.parse("2026-12-07T21:45:00Z"), "2026-12-07")).toBe(false);
  });
  test("never on weekends", () => {
    expect(shouldRunDailyJobs(Date.parse("2026-12-05T22:00:00Z"), null)).toBe(false);
    expect(shouldRunDailyJobs(Date.parse("2026-12-06T22:00:00Z"), null)).toBe(false);
  });
});
