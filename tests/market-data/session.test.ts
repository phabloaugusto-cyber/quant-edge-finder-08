import { describe, expect, test } from "bun:test";
import { expectedLastClosedCandle, isSeriesStale, REGULAR_SESSION_END_MIN, SESSION_END_MIN } from "../../src/lib/market-data/session";

const brt = (dateTime: string) => new Date(`${dateTime}-03:00`);
const iso = (dateTime: string) => brt(dateTime).toISOString();

describe("último candle fechado esperado da B3", () => {
  for (const time of ["17:30:00", "18:45:00"]) {
    test(`sexta às ${time} BRT mantém os últimos candles regulares em dia`, () => {
      const now = brt(`2026-12-18T${time}`);
      const last15m = iso("2026-12-18T16:45:00");
      const last1h = iso("2026-12-18T16:00:00");
      expect(expectedLastClosedCandle("15m", now)).toBe(last15m);
      expect(expectedLastClosedCandle("1h", now)).toBe(last1h);
      expect(isSeriesStale("15m", last15m, now)).toBe(false);
      expect(isSeriesStale("1h", last1h, now)).toBe(false);
    });
  }

  for (const dateTime of ["2026-12-19T10:00:00", "2026-12-21T09:30:00"]) {
    test(`${dateTime} BRT espera os candles da sexta anterior`, () => {
      const now = brt(dateTime);
      const last15m = iso("2026-12-18T16:45:00");
      const last1h = iso("2026-12-18T16:00:00");
      expect(expectedLastClosedCandle("15m", now)).toBe(last15m);
      expect(expectedLastClosedCandle("1h", now)).toBe(last1h);
      expect(isSeriesStale("15m", last15m, now)).toBe(false);
      expect(isSeriesStale("1h", last1h, now)).toBe(false);
    });
  }

  test("segunda às 14:35 BRT distingue candle atrasado de candle em dia", () => {
    const now = brt("2026-12-21T14:35:00");
    const expected = iso("2026-12-21T14:15:00");
    expect(expectedLastClosedCandle("15m", now)).toBe(expected);
    expect(isSeriesStale("15m", iso("2026-12-21T13:45:00"), now)).toBe(true);
    expect(isSeriesStale("15m", expected, now)).toBe(false);
  });

  test("1d mantém o encerramento às 18:15 BRT", () => {
    expect(REGULAR_SESSION_END_MIN).toBe(17 * 60);
    expect(SESSION_END_MIN).toBe(18 * 60 + 15);
    const friday = iso("2026-12-18T10:00:00");
    const monday = iso("2026-12-21T10:00:00");
    expect(expectedLastClosedCandle("1d", brt("2026-12-21T17:30:00"))).toBe(friday);
    expect(expectedLastClosedCandle("1d", brt("2026-12-21T18:14:00"))).toBe(friday);
    expect(expectedLastClosedCandle("1d", brt("2026-12-21T18:15:00"))).toBe(monday);
    expect(expectedLastClosedCandle("1d", brt("2026-12-21T18:45:00"))).toBe(monday);
  });
});