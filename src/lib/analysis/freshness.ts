// FRESCOR DO DADO NO MOMENTO DA DECISÃO
// ---------------------------------------------------------------------------
// Camada de INSTRUMENTAÇÃO apenas. Não altera nenhuma regra, peso, threshold
// ou filtro do Engine 1.0: nada aqui aprova, rejeita ou pontua candidato.
// Serve só para registrar (e depois filtrar) se a decisão foi tomada com a
// série em dia ou atrasada.
//
// Critério aprovado (tolerância de 1 barra no intradiário, zero no diário):
//   5m/15m/1h/4h → fresco se o candle usado estiver no máximo 1 barra atrás
//                  do último candle fechado esperado pela sessão da B3
//   1d           → fresco somente se o candle usado FOR o último pregão fechado
// Atraso é medido em minutos de PREGÃO (fim de semana e madrugada não contam).

import {
  BRT_OFFSET_MIN,
  SESSION_END_MIN,
  SESSION_START_MIN,
  expectedLastClosedCandle,
} from "@/lib/market-data/session";
import { TIMEFRAME_MINUTES, type IngestTimeframe } from "@/lib/market-data/types";

export type FreshnessState = "fresh" | "stale" | "unknown";

export interface DecisionFreshness {
  /** fresco / atrasado / desconhecido (anterior à instrumentação) */
  state: FreshnessState;
  /** Candle efetivamente usado na análise (abertura, ISO UTC). */
  candle_used_ts: string | null;
  /** Último candle fechado esperado no instante da decisão. */
  expected_candle_ts: string | null;
  /** Atraso em minutos de pregão entre o esperado e o usado. */
  lag_minutes: number | null;
  /** Atraso em barras do timeframe. */
  lag_bars: number | null;
  /** Tolerância aplicada (em barras) para este timeframe. */
  tolerance_bars: number;
  /** asset_data_status.is_stale no instante da decisão (quando disponível). */
  series_marked_stale: boolean | null;
  /** "live" = capturado na decisão; "reconstructed" = derivado depois; "unknown". */
  source: "live" | "reconstructed" | "unknown";
  criterion: string;
  /** Por que o estado acima foi atribuído (atraso de barras ou monitor). */
  reason?: "within_tolerance" | "lag_above_tolerance" | "series_marked_stale" | "unknown";
}

/** Tolerância em barras por timeframe (critério aprovado). */
export function toleranceBars(timeframe: string): number {
  return timeframe === "1d" ? 0 : 1;
}

export const FRESHNESS_CRITERION =
  "Fresco = candle usado no máximo 1 barra atrás do último candle fechado esperado (intradiário) ou exatamente o último pregão fechado (1d).";

function toLocalParts(ms: number) {
  const shifted = new Date(ms + BRT_OFFSET_MIN * 60_000);
  return {
    minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
    weekday: shifted.getUTCDay(),
    midnightUtcMs:
      Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) -
      BRT_OFFSET_MIN * 60_000,
  };
}

/** Minutos de pregão (dias úteis, 10:00–18:15 BRT) entre dois instantes. */
export function sessionMinutesBetween(fromMs: number, toMs: number): number {
  if (toMs <= fromMs) return 0;
  let total = 0;
  let cursor = toLocalParts(fromMs).midnightUtcMs;
  const endMidnight = toLocalParts(toMs).midnightUtcMs;
  let guard = 0;
  while (cursor <= endMidnight && guard < 400) {
    guard += 1;
    const wd = toLocalParts(cursor).weekday;
    if (wd !== 0 && wd !== 6) {
      const dayStart = cursor + SESSION_START_MIN * 60_000;
      const dayEnd = cursor + SESSION_END_MIN * 60_000;
      const a = Math.max(dayStart, fromMs);
      const b = Math.min(dayEnd, toMs);
      if (b > a) total += (b - a) / 60_000;
    }
    cursor += 24 * 60 * 60 * 1000;
  }
  return Math.round(total);
}

/**
 * Calcula o frescor de uma decisão. `at` é o instante REAL da decisão
 * (quando o Engine rodou), `candleUsedTs` é o candle fechado analisado.
 */
export function computeDecisionFreshness(
  timeframe: string,
  candleUsedTs: string | null | undefined,
  at: string | Date | null | undefined,
  opts: { seriesMarkedStale?: boolean | null; source?: "live" | "reconstructed" } = {},
): DecisionFreshness {
  const tol = toleranceBars(timeframe);
  const base: DecisionFreshness = {
    state: "unknown",
    candle_used_ts: candleUsedTs ?? null,
    expected_candle_ts: null,
    lag_minutes: null,
    lag_bars: null,
    tolerance_bars: tol,
    series_marked_stale: opts.seriesMarkedStale ?? null,
    source: "unknown",
    criterion: FRESHNESS_CRITERION,
  };
  if (!candleUsedTs || !at) return base;
  const step = TIMEFRAME_MINUTES[timeframe as IngestTimeframe];
  if (!step) return base;

  const now = typeof at === "string" ? new Date(at) : at;
  if (Number.isNaN(now.getTime())) return base;

  const expected = expectedLastClosedCandle(timeframe as IngestTimeframe, now);
  const usedMs = new Date(candleUsedTs).getTime();
  const expectedMs = new Date(expected).getTime();

  let lagMinutes: number;
  let lagBars: number;
  if (timeframe === "1d") {
    // Em dias de pregão: 1 barra = 1 pregão.
    lagMinutes = Math.max(0, Math.round((expectedMs - usedMs) / 60_000));
    const sessionMin = SESSION_END_MIN - SESSION_START_MIN;
    lagBars =
      expectedMs <= usedMs
        ? 0
        : Math.max(1, Math.round(sessionMinutesBetween(usedMs, expectedMs) / sessionMin));
  } else {
    lagMinutes = sessionMinutesBetween(usedMs, expectedMs);
    lagBars = Math.max(0, Math.round(lagMinutes / step));
  }

  // A tolerância de 1 barra nunca pode mascarar um problema real de qualidade:
  // se o monitor de ingestão marcou a série como atrasada (gap, falha ou
  // candle não entregue), a decisão é registrada como ATRASADA mesmo que o
  // atraso medido caiba na tolerância.
  const withinTolerance = lagBars <= tol;
  const markedStale = opts.seriesMarkedStale === true;
  const state: FreshnessState = markedStale || !withinTolerance ? "stale" : "fresh";
  const reason = markedStale
    ? ("series_marked_stale" as const)
    : withinTolerance
      ? ("within_tolerance" as const)
      : ("lag_above_tolerance" as const);

  return {
    ...base,
    expected_candle_ts: expected,
    lag_minutes: lagMinutes,
    lag_bars: lagBars,
    state,
    reason,
    source: opts.source ?? "reconstructed",
  };
}

/** Lê o frescor gravado no snapshot/details, quando existir. */
export function readStoredFreshness(container: unknown): DecisionFreshness | null {
  if (!container || typeof container !== "object") return null;
  const f = (container as Record<string, unknown>)["data_freshness"];
  if (!f || typeof f !== "object") return null;
  const v = f as Partial<DecisionFreshness>;
  if (v.state !== "fresh" && v.state !== "stale" && v.state !== "unknown") return null;
  return v as DecisionFreshness;
}

export const FRESHNESS_LABEL: Record<FreshnessState, string> = {
  fresh: "Dado fresco",
  stale: "Dado atrasado",
  unknown: "Frescor desconhecido",
};

export const FRESHNESS_TONE: Record<FreshnessState, string> = {
  fresh: "text-success",
  stale: "text-warning",
  unknown: "text-muted-foreground",
};

/** Descrição curta para tooltip/legenda. */
export function freshnessDetail(f: DecisionFreshness | null): string {
  if (!f || f.state === "unknown") {
    return "Frescor desconhecido — decisão anterior à instrumentação ou sem dados suficientes para reconstruir.";
  }
  const lag =
    f.lag_bars === null ? "atraso não medido" : `atraso de ${f.lag_bars} barra(s) (${f.lag_minutes} min de pregão)`;
  const src = f.source === "live" ? "capturado na decisão" : "reconstruído a posteriori";
  const marked =
    f.series_marked_stale === null ? "" : ` · série marcada como ${f.series_marked_stale ? "atrasada" : "em dia"} no monitor`;
  const why =
    f.reason === "series_marked_stale"
      ? " Motivo: o monitor de ingestão apontou problema na série, o que prevalece sobre a tolerância de barras."
      : "";
  return `${FRESHNESS_LABEL[f.state]}: ${lag}, tolerância ${f.tolerance_bars} barra(s) · ${src}${marked}.${why} Candle usado: ${f.candle_used_ts ?? "—"} · esperado: ${f.expected_candle_ts ?? "—"}.`;
}
