// REPLAY-V2 — utilitários puros do replay histórico (sem banco, sem núcleo do motor).
//
// Usado SOMENTE por `replay.server.ts` quando `backtest_runs.replay_version = 'replay-v2'`.
// Execuções sem versão (NULL) continuam no comportamento replay-v1.
//
//  (b) Disponibilidade por FIM da barra: um candle de contexto só entra numa
//      decisão se já estava ENCERRADO no instante da decisão.
//      B3: `ts` = início da barra → intradiário fica disponível em ts + duração;
//          diário fica disponível no início do dia civil seguinte (America/Sao_Paulo),
//          pois o pregão sempre termina antes da meia-noite local.
//      US: `ts` = fim da barra → disponível em ts.
//  (c) Estatística de setup na janela das últimas 900 barras (mesma regra de
//      `evaluateSetupsHistory` no ciclo ao vivo).
//  (d) Série = `candles` ∪ `candles_history`, com `candles` prevalecendo no mesmo ts.
//  (a) Leitura paginada sem teto de 1000 linhas.

import { TIMEFRAME_MINUTES, type IngestTimeframe } from "@/lib/market-data/types";

export const REPLAY_V1 = "replay-v1";
export const REPLAY_V2 = "replay-v2";
export const REPLAY_V2_OUTPUT_TABLE = "replay_outcomes";
export const STATS_WINDOW_BARS = 900;

export interface OhlcvCandle {
  ts: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

const SP_DAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Instante UTC (ms) da meia-noite local de America/Sao_Paulo do dia civil seguinte a `ms`. */
export function nextSaoPauloMidnightMs(ms: number): number {
  const day = SP_DAY.format(new Date(ms)); // YYYY-MM-DD local
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const nextUtcMidnight = Date.UTC(y, m - 1, d + 1);
  // Offset de São Paulo naquele instante (−3h, ou −2h no antigo horário de verão).
  for (const offsetH of [3, 2, 4]) {
    const candidate = nextUtcMidnight + offsetH * 3_600_000;
    const local = SP_DAY.format(new Date(candidate));
    const prev = SP_DAY.format(new Date(candidate - 1));
    if (local !== day && prev === day) return candidate;
  }
  return nextUtcMidnight + 3 * 3_600_000;
}

/** Instante (ms) em que a barra já está ENCERRADA e pode ser usada numa decisão. */
export function barAvailableAtMs(ts: string, timeframe: string, market: string): number {
  const startOrEnd = Date.parse(ts);
  if (market === "US") return startOrEnd; // US grava ts = fim da barra
  if (timeframe === "1d") return nextSaoPauloMidnightMs(startOrEnd);
  const minutes = TIMEFRAME_MINUTES[timeframe as IngestTimeframe];
  if (!minutes) throw new Error(`Timeframe sem duração conhecida: ${timeframe}`);
  return startOrEnd + minutes * 60_000;
}

/** Último índice cujo candle já estava encerrado em `decisionMs` (−1 se nenhum). */
export function lastAvailableIndex(
  candles: readonly { ts: string }[],
  timeframe: string,
  market: string,
  decisionMs: number,
): number {
  let lo = 0;
  let hi = candles.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (barAvailableAtMs(candles[mid]!.ts, timeframe, market) <= decisionMs) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

/** `candles` ∪ `candles_history`, ordenado; no mesmo instante prevalece `primary` (= `candles`). */
export function mergeCandleSources<T extends { ts: string }>(primary: readonly T[], history: readonly T[]): T[] {
  const byMs = new Map<number, T>();
  for (const c of history) byMs.set(Date.parse(c.ts), c);
  for (const c of primary) byMs.set(Date.parse(c.ts), c);
  return [...byMs.entries()].sort((a, b) => a[0] - b[0]).map(([, c]) => c);
}

/** Lê todas as páginas (sem o teto de 1000 linhas do PostgREST). */
export async function fetchAllPages<T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  pageSize = 1000,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await fetchPage(from, from + pageSize - 1);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < pageSize) break;
  }
  return out;
}

export interface OutcomeSummaryRow {
  is_shadow: boolean | null;
  episode_role: string | null;
  status: string | null;
}

export function summarizeOutcomeRows(rows: readonly OutcomeSummaryRow[]) {
  const primaries = rows.filter((x) => x.episode_role === "primary");
  return {
    raw_signals: rows.length,
    independent_opportunities: primaries.length,
    approved: primaries.filter((x) => !x.is_shadow).length,
    rejected: primaries.filter((x) => x.is_shadow).length,
    closed: primaries.filter((x) => x.status === "closed").length,
    costs: "RESULTADO BRUTO — SEM CUSTOS DE EXECUÇÃO",
  };
}

/**
 * Faixa [lo, hi) de `trades` (ordenados por entryIndex) visível numa decisão na barra `i`,
 * com a regra de `evaluateSetupsHistory` aplicada às últimas `window` barras:
 * entrada >= início da janela + minCandles e entrada < i − horizon.
 */
export function windowedTradeRange(
  trades: readonly { entryIndex: number }[],
  i: number,
  horizon: number,
  minCandles: number,
  window = STATS_WINDOW_BARS,
): [number, number] {
  const windowStart = Math.max(0, i + 1 - window);
  const minEntry = windowStart + minCandles;
  const maxEntryExclusive = i - horizon;
  const lowerBound = (x: number) => {
    let lo = 0;
    let hi = trades.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (trades[mid]!.entryIndex < x) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const lo = lowerBound(minEntry);
  const hi = Math.max(lo, lowerBound(maxEntryExclusive));
  return [lo, hi];
}
