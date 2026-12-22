// Constrói barras diárias da B3 somente quando o pregão já encerrou e a
// grade regular de 15 minutos está completa. Não acessa banco nem provedor.
import { expectedLastClosedCandle, SESSION_START_MIN } from "./session";
import type { RawCandle } from "./types";

export const DAILY_FALLBACK_15M_PROVIDER = "yahoo_finance_agg_15m";
export const DAILY_FALLBACK_WINDOW_DAYS = 10;

const DAY_MS = 24 * 60 * 60 * 1000;
const BRT_OFFSET_MS = 3 * 60 * 60 * 1000;
const BAR_15M_MS = 15 * 60 * 1000;
const REGULAR_15M_BARS = 28;
const YAHOO_PROVIDER = "yahoo_finance";

function parseDateOnly(date: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const ms = Date.parse(`${date}T00:00:00.000Z`);
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== date) return null;
  return ms;
}

function dateOnly(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function brtDateFromTs(ts: string): string | null {
  const ms = Date.parse(ts);
  return Number.isFinite(ms) ? dateOnly(ms - BRT_OFFSET_MS) : null;
}

function isBusinessDate(dateMs: number): boolean {
  const weekday = new Date(dateMs).getUTCDay();
  return weekday !== 0 && weekday !== 6;
}

/** Timestamp UTC de abertura do pregão (10:00 BRT = 13:00 UTC). */
export function dailySessionOpenTs(date: string): string | null {
  const dateMs = parseDateOnly(date);
  return dateMs === null ? null : new Date(dateMs + (SESSION_START_MIN + 180) * 60_000).toISOString();
}

/** O pregão D só fecha para o diário a partir das 18:15 BRT do próprio dia. */
export function isDailySessionClosed(date: string, now = new Date()): boolean {
  const dateMs = parseDateOnly(date);
  const openTs = dailySessionOpenTs(date);
  if (dateMs === null || !openTs || !isBusinessDate(dateMs)) return false;
  const expectedMs = Date.parse(expectedLastClosedCandle("1d", now));
  return Date.parse(openTs) <= expectedMs;
}

/** Intervalo UTC que cobre o dia civil BRT, incluindo barras fora da grade. */
export function dailyFallback15mRange(date: string): { from: string; to: string } | null {
  const dateMs = parseDateOnly(date);
  if (dateMs === null) return null;
  return {
    from: new Date(dateMs + BRT_OFFSET_MS).toISOString(),
    to: new Date(dateMs + DAY_MS + BRT_OFFSET_MS).toISOString(),
  };
}

/**
 * Agrega exatamente as 28 barras de 10:00 a 16:45 BRT. Qualquer buraco recusa
 * o pregão; barras adicionais fora dessa grade não participam do cálculo.
 */
export function aggregateDailyFrom15m(
  date: string,
  bars: readonly RawCandle[],
  now = new Date(),
): RawCandle | null {
  if (!isDailySessionClosed(date, now)) return null;
  const openTs = dailySessionOpenTs(date);
  if (!openTs) return null;

  const byTimestamp = new Map<number, RawCandle>();
  for (const bar of bars) {
    const ms = Date.parse(bar.ts);
    if (Number.isFinite(ms)) byTimestamp.set(ms, bar);
  }

  const openMs = Date.parse(openTs);
  const complete: RawCandle[] = [];
  for (let i = 0; i < REGULAR_15M_BARS; i++) {
    const bar = byTimestamp.get(openMs + i * BAR_15M_MS);
    if (!bar) return null;
    complete.push(bar);
  }

  const first = complete[0]!;
  const last = complete[REGULAR_15M_BARS - 1]!;
  return {
    ts: openTs,
    open: Number(first.open),
    high: Math.max(...complete.map((bar) => Number(bar.high))),
    low: Math.min(...complete.map((bar) => Number(bar.low))),
    close: Number(last.close),
    volume: complete.reduce((sum, bar) => sum + Number(bar.volume), 0),
  };
}

/**
 * Lista dias úteis ausentes entre a última diária armazenada e o último pregão
 * encerrado, dentro da janela recente. A última diária existente não é refeita.
 */
export function dailyFallbackCandidateDates(
  storedDailyTs: readonly string[],
  now = new Date(),
  windowDays = DAILY_FALLBACK_WINDOW_DAYS,
): string[] {
  const expectedDate = brtDateFromTs(expectedLastClosedCandle("1d", now));
  const today = brtDateFromTs(now.toISOString());
  const expectedMs = expectedDate ? parseDateOnly(expectedDate) : null;
  const todayMs = today ? parseDateOnly(today) : null;
  if (expectedMs === null || todayMs === null) return [];

  const days = Number.isFinite(windowDays) ? Math.max(1, Math.floor(windowDays)) : DAILY_FALLBACK_WINDOW_DAYS;
  const windowStartMs = todayMs - (days - 1) * DAY_MS;
  const storedDates = new Set<string>();
  let lastStoredDateMs: number | null = null;

  for (const ts of storedDailyTs) {
    const date = brtDateFromTs(ts);
    const dateMs = date ? parseDateOnly(date) : null;
    if (!date || dateMs === null) continue;
    storedDates.add(date);
    if (lastStoredDateMs === null || dateMs > lastStoredDateMs) lastStoredDateMs = dateMs;
  }

  const startMs = Math.max(windowStartMs, lastStoredDateMs === null ? windowStartMs : lastStoredDateMs + DAY_MS);
  const candidates: string[] = [];
  for (let ms = startMs; ms <= expectedMs; ms += DAY_MS) {
    const date = dateOnly(ms);
    if (isBusinessDate(ms) && !storedDates.has(date)) candidates.push(date);
  }
  return candidates;
}

/** Somente uma diária válida do Yahoo pode substituir uma diária de fallback. */
export function dailyBarsReplacingFallback(
  incomingBars: readonly RawCandle[],
  storedRows: readonly { ts: string; provider: string | null }[],
  incomingProvider: string,
): RawCandle[] {
  if (incomingProvider !== YAHOO_PROVIDER) return [];
  const storedProviders = new Map<number, string | null>();
  for (const row of storedRows) {
    const ms = Date.parse(row.ts);
    if (Number.isFinite(ms)) storedProviders.set(ms, row.provider);
  }
  return incomingBars.filter((bar) => storedProviders.get(Date.parse(bar.ts)) === DAILY_FALLBACK_15M_PROVIDER);
}

/** O status diário usa o maior instante, portanto nunca regride para o lote Yahoo. */
export function latestDailyCandleTs(
  yahooLastTs: string | null | undefined,
  storedLastTs: string | null | undefined,
): string | null {
  let latest: string | null = null;
  let latestMs = Number.NEGATIVE_INFINITY;
  for (const ts of [yahooLastTs, storedLastTs]) {
    if (!ts) continue;
    const ms = Date.parse(ts);
    if (Number.isFinite(ms) && ms > latestMs) {
      latest = ts;
      latestMs = ms;
    }
  }
  return latest;
}
