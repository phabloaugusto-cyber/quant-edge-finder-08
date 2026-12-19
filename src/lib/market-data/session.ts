// Regras de pregão da B3 e cálculo do último candle FECHADO esperado.
// Usado tanto pela ingestão (servidor) quanto pela interface (cliente) para
// julgar se uma série está realmente em dia — nunca por "tem dado de ontem".
// O Brasil não usa horário de verão desde 2019: America/Sao_Paulo = UTC-3.

import { TIMEFRAME_MINUTES, type IngestTimeframe } from "./types";

export const BRT_OFFSET_MIN = -180;
/** Abertura do pregão regular: 10:00 BRT */
export const SESSION_START_MIN = 10 * 60;
/** Encerramento (incluindo leilão/after): 18:15 BRT */
export const SESSION_END_MIN = 18 * 60 + 15;
export const REGULAR_SESSION_END_MIN = 17 * 60; // 17:00 BRT, fechamento regular dos candles intradiários da B3 (15m fecha às 16:45, 1h às 16:00)

interface LocalParts {
  /** Data local (BRT) em formato YYYY-MM-DD */
  date: string;
  /** Minutos desde a meia-noite local */
  minutes: number;
  /** 0 = domingo */
  weekday: number;
  /** Timestamp UTC da meia-noite local */
  midnightUtcMs: number;
}

function toLocal(now: Date): LocalParts {
  const shifted = new Date(now.getTime() + BRT_OFFSET_MIN * 60_000);
  const minutes = shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
  const midnightUtcMs = Date.UTC(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth(),
    shifted.getUTCDate(),
  ) - BRT_OFFSET_MIN * 60_000;
  return {
    date: shifted.toISOString().slice(0, 10),
    minutes,
    weekday: shifted.getUTCDay(),
    midnightUtcMs,
  };
}

function isBusinessDay(weekday: number): boolean {
  return weekday !== 0 && weekday !== 6;
}

/** Pregão aberto agora (dias úteis, 10:00–18:15 BRT). Feriados não são tratados. */
export function isMarketOpen(now = new Date()): boolean {
  const l = toLocal(now);
  return isBusinessDay(l.weekday) && l.minutes >= SESSION_START_MIN && l.minutes <= SESSION_END_MIN;
}

/** Recua para o pregão anterior (dia útil), devolvendo a meia-noite local em UTC ms. */
function previousBusinessMidnight(midnightUtcMs: number, weekday: number): { ms: number; weekday: number } {
  let ms = midnightUtcMs;
  let wd = weekday;
  do {
    ms -= 24 * 60 * 60 * 1000;
    wd = (wd + 6) % 7;
  } while (!isBusinessDay(wd));
  return { ms, weekday: wd };
}

/**
 * Timestamp (ISO UTC) de abertura do último candle que JÁ FECHOU para o
 * timeframe informado. Candles em formação nunca são considerados.
 * Para 1d devolve a abertura do último pregão encerrado.
 */
export function expectedLastClosedCandle(timeframe: IngestTimeframe, now = new Date()): string {
  const l = toLocal(now);
  const step = TIMEFRAME_MINUTES[timeframe];

  if (timeframe === "1d") {
    let ms = l.midnightUtcMs;
    let wd = l.weekday;
    if (!isBusinessDay(wd) || l.minutes < SESSION_END_MIN) {
      const prev = previousBusinessMidnight(ms, wd);
      ms = prev.ms;
      wd = prev.weekday;
    }
    return new Date(ms + SESSION_START_MIN * 60_000).toISOString();
  }

  const capped = Math.min(l.minutes, REGULAR_SESSION_END_MIN);
  const sameDayHasClosedCandle = isBusinessDay(l.weekday) && capped >= SESSION_START_MIN + step;

  if (sameDayHasClosedCandle) {
    const closedBoundary =
      SESSION_START_MIN + Math.floor((capped - SESSION_START_MIN) / step) * step;
    return new Date(l.midnightUtcMs + (closedBoundary - step) * 60_000).toISOString();
  }

  const prev = previousBusinessMidnight(l.midnightUtcMs, l.weekday);
  const lastBoundary =
    SESSION_START_MIN + Math.floor((REGULAR_SESSION_END_MIN - SESSION_START_MIN) / step) * step;
  return new Date(prev.ms + (lastBoundary - step) * 60_000).toISOString();
}

/**
 * A série está atrasada quando o último candle armazenado é anterior ao
 * último candle fechado esperado para agora.
 */
export function isSeriesStale(
  timeframe: IngestTimeframe,
  lastCandleTs: string | null | undefined,
  now = new Date(),
): boolean {
  if (!lastCandleTs) return true;
  const expected = new Date(expectedLastClosedCandle(timeframe, now)).getTime();
  // Tolerância de 1 minuto para diferenças de arredondamento do provedor.
  return new Date(lastCandleTs).getTime() < expected - 60_000;
}
