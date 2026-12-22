import { describe, expect, test } from "bun:test";
import {
  DAILY_FALLBACK_15M_PROVIDER,
  aggregateDailyFrom15m,
  dailyBarsReplacingFallback,
  dailyFallbackCandidateDates,
  dailyFallback15mRange,
  isDailySessionClosed,
  latestDailyCandleTs,
} from "../../src/lib/market-data/daily-fallback-15m";
import type { RawCandle } from "../../src/lib/market-data/types";

const brt = (dateTime: string) => new Date(`${dateTime}-03:00`);
const DAY = "2026-12-21";
const AFTER_CLOSE = brt("2026-12-21T18:15:00");
const EXPECTED = {
  ts: "2026-12-21T13:00:00.000Z",
  open: 163.539993,
  high: 165.429993,
  low: 163.020004,
  close: 165.320007,
  volume: 5516914,
};

function bova11RegularSession(): RawCandle[] {
  const baseVolume = Math.floor(EXPECTED.volume / 28);
  const lastVolume = EXPECTED.volume - baseVolume * 27;
  return Array.from({ length: 28 }, (_, i) => {
    const isFirst = i === 0;
    const isLast = i === 27;
    const close = isLast ? EXPECTED.close : 164;
    return {
      ts: new Date(Date.parse(EXPECTED.ts) + i * 15 * 60_000).toISOString(),
      open: isFirst ? EXPECTED.open : 164,
      high: i === 10 ? EXPECTED.high : isLast ? EXPECTED.close : 164.5,
      low: i === 20 ? EXPECTED.low : 163.5,
      close,
      volume: isLast ? lastVolume : baseVolume,
    };
  });
}

describe("fallback diário B3 a partir do 15m", () => {
  test("agrega exatamente as 28 barras do caso BOVA11 em 21/12/2026 e ignora extras", () => {
    const bars = bova11RegularSession();
    bars.push({ ...bars[27]!, ts: "2026-12-21T20:00:00.000Z", high: 999, low: 1, close: 999, volume: 999999 });
    expect(aggregateDailyFrom15m(DAY, bars, AFTER_CLOSE)).toEqual(EXPECTED);
    expect(dailyFallback15mRange(DAY)).toEqual({
      from: "2026-12-21T03:00:00.000Z",
      to: "2026-12-22T03:00:00.000Z",
    });
  });

  test("recusa pregão incompleto, ainda aberto, futuro ou fim de semana", () => {
    const bars = bova11RegularSession();
    expect(aggregateDailyFrom15m(DAY, bars.filter((_, i) => i !== 0), AFTER_CLOSE)).toBeNull();
    expect(aggregateDailyFrom15m(DAY, bars.filter((_, i) => i !== 12), AFTER_CLOSE)).toBeNull();
    expect(aggregateDailyFrom15m(DAY, bars, brt("2026-12-21T18:14:00"))).toBeNull();
    expect(isDailySessionClosed("2026-12-22", AFTER_CLOSE)).toBe(false);
    expect(isDailySessionClosed("2026-12-20", AFTER_CLOSE)).toBe(false);
  });

  test("Yahoo válido substitui somente fallback e o último status não regride", () => {
    const yahooBar: RawCandle = { ...EXPECTED, close: 165.4 };
    const olderYahoo: RawCandle = { ...yahooBar, ts: "2026-12-17T13:00:00.000Z" };
    expect(dailyBarsReplacingFallback(
      [yahooBar, olderYahoo],
      [
        { ts: yahooBar.ts, provider: DAILY_FALLBACK_15M_PROVIDER },
        { ts: olderYahoo.ts, provider: "yahoo_finance" },
      ],
      "yahoo_finance",
    )).toEqual([yahooBar]);
    expect(dailyBarsReplacingFallback([yahooBar], [{ ts: yahooBar.ts, provider: DAILY_FALLBACK_15M_PROVIDER }], "outro")).toEqual([]);
    expect(latestDailyCandleTs(olderYahoo.ts, yahooBar.ts)).toBe(yahooBar.ts);
    expect(latestDailyCandleTs(yahooBar.ts, olderYahoo.ts)).toBe(yahooBar.ts);
  });

  test("candidatos são apenas diárias ausentes, após a última gravada e dentro da janela", () => {
    expect(dailyFallbackCandidateDates(["2026-12-17T13:00:00.000Z"], brt("2026-12-21T18:20:00"))).toEqual([
      "2026-12-18",
      "2026-12-21",
    ]);
    expect(dailyFallbackCandidateDates([], brt("2026-12-21T18:20:00"), 3)).toEqual(["2026-12-21"]);
  });
});
