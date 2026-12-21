// OUTCOME ENGINE
// Função única: verificar POSTERIORMENTE o que aconteceu com cada candidato.
// Nunca toma decisões, nunca recalcula score, protection, confiança ou gate,
// nunca altera o snapshot original. Só lê candles futuros ao instante da
// decisão e registra o desfecho em candidate_outcomes.
//
// Candidatos rejeitados entram como SHADOW TRADE: simulação contrafactual com
// EXATAMENTE os mesmos critérios de entrada, stop, alvo e encerramento usados
// nos aprovados. Nenhuma regra diferente para nenhum grupo.

import type { Json } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { countNewerBars, mergeById, usDailyDecisionFinality, US_DAILY_FINAL_MIN_AGE_MS } from "@/lib/us-research/daily-final";
import { TIMEFRAME_MINUTES, type IngestTimeframe } from "@/lib/market-data/types";
import {
  computeDecisionFreshness,
  readStoredFreshness,
  type DecisionFreshness,
} from "@/lib/analysis/freshness";

export const OUTCOME_ENGINE_VERSION = "outcome-1.0";
export const OUTCOME_EVAL_TIME_BUDGET_MS = 45_000;

const DEFAULT_MAX_BARS: Record<string, number> = { "5m": 48, "15m": 32, "1h": 24, "4h": 20, "1d": 20 };
const DEFAULT_HORIZONS = [1, 4, 12, 24];

interface OutcomeConfig {
  max_bars: Record<string, number>;
  horizons_bars: number[];
}

export interface OutcomeRunResult {
  enrolled: number;
  evaluated: number;
  closed: number;
  stillTracking: number;
  episodesAssigned: number;
  episodesCreated: number;
  episodesClosed: number;
  paperTradesClosed: number;
  virtualPortfolioTradesClosed: number;
  deferred?: number;
}

interface Bar {
  ts: string;
  open: number;
  high: number;
  low: number;
  close: number;
}

async function readConfig(): Promise<OutcomeConfig> {
  const { data } = await supabaseAdmin
    .from("system_settings")
    .select("value")
    .eq("key", "outcome_engine")
    .maybeSingle();
  const v = (data?.value ?? {}) as Partial<OutcomeConfig>;
  return {
    max_bars: { ...DEFAULT_MAX_BARS, ...(v.max_bars ?? {}) },
    horizons_bars: v.horizons_bars?.length ? v.horizons_bars : DEFAULT_HORIZONS,
  };
}

/**
 * Início oficial da Forward Validation (engine ativo congelado).
 * Só decisões criadas em ou após esse instante entram na amostra prospectiva.
 */
async function forwardValidationStartedAt(): Promise<string | null> {
  const { data } = await supabaseAdmin
    .from("engine_versions")
    .select("validation_started_at")
    .eq("is_active", true)
    .order("frozen_at", { ascending: false })
    .limit(1);
  return data?.[0]?.validation_started_at ?? null;
}

/** Classificação temporal imutável de um candidato. */
function temporalFields(
  signalCandleAt: string,
  decisionCreatedAt: string,
  fvStart: string | null,
) {
  const cohort =
    fvStart && new Date(decisionCreatedAt).getTime() >= new Date(fvStart).getTime()
      ? "forward"
      : "historical";
  // O Outcome Engine nunca pode observar mercado anterior à decisão real,
  // mesmo que o candle de origem seja mais antigo.
  const observation =
    new Date(decisionCreatedAt).getTime() > new Date(signalCandleAt).getTime()
      ? decisionCreatedAt
      : signalCandleAt;
  return {
    signal_candle_at: signalCandleAt,
    decision_created_at: decisionCreatedAt,
    observation_started_at: observation,
    sample_cohort: cohort,
  };
}

/**
 * Decisões 1d do Engine 1.0 nos EUA (modo us_forward_validation) já com barra diária final.
 * Só leitura: devolve as linhas aptas; as tomadas sobre barra depois revisada ficam de fora.
 */
async function loadFinalUsDailyCandidates() {
  const cutoff = new Date(Date.now() - US_DAILY_FINAL_MIN_AGE_MS).toISOString();
  const [{ data: sig }, { data: rej }] = await Promise.all([
    supabaseAdmin
      .from("signals")
      .select(
        "id, asset_id, setup_id, engine_version, analysis_mode, timeframe, verdict, risk_gate_decision, direction, generated_at, created_at, price, stop_price, target_price, score, protection_score, confidence_grade, sample_size, regime, indicators_snapshot",
      )
      .eq("analysis_mode", "us_forward_validation")
      .eq("timeframe", "1d")
      .lte("generated_at", cutoff)
      .order("generated_at", { ascending: false })
      .limit(500),
    supabaseAdmin
      .from("rejected_candidates")
      .select(
        "id, asset_id, setup_id, engine_version, analysis_mode, timeframe, rejected_stage, direction, generated_at, created_at, price, stop_price, target_price, opportunity_score, protection_score, confidence_grade, sample_size, regime, indicators_snapshot",
      )
      .eq("analysis_mode", "us_forward_validation")
      .eq("timeframe", "1d")
      .lte("generated_at", cutoff)
      .order("generated_at", { ascending: false })
      .limit(500),
  ]);
  const all = [...(sig ?? []), ...(rej ?? [])];
  if (!all.length) return { signals: sig ?? [], rejected: rej ?? [], notFinal: 0 };
  const assetIds = [...new Set(all.map((r) => r.asset_id))];
  const minTs = all.reduce((m, r) => (r.generated_at < m ? r.generated_at : m), all[0]!.generated_at);
  const { data: candles } = await supabaseAdmin
    .from("candles")
    .select("asset_id, ts, close")
    .eq("timeframe", "1d")
    .in("asset_id", assetIds)
    .gte("ts", minTs)
    .limit(5000);
  const close = new Map((candles ?? []).map((c) => [`${c.asset_id}|${new Date(c.ts).getTime()}`, Number(c.close)]));
  const barTimes = new Map<string, number[]>();
  for (const c of candles ?? []) barTimes.set(c.asset_id, [...(barTimes.get(c.asset_id) ?? []), new Date(c.ts).getTime()]);
  const nowMs = Date.now();
  let notFinal = 0;
  const ok = <T extends { asset_id: string; generated_at: string; price: number | string | null }>(r: T) => {
    const g = new Date(r.generated_at).getTime();
    const f = usDailyDecisionFinality({ generatedAtMs: g, nowMs, newerBars: countNewerBars(barTimes.get(r.asset_id) ?? [], g), decisionPrice: r.price == null ? null : Number(r.price), finalClose: close.get(`${r.asset_id}|${g}`) ?? null });
    if (f === "not_final") notFinal += 1;
    return f === "final";
  };
  return { signals: (sig ?? []).filter(ok), rejected: (rej ?? []).filter(ok), notFinal };
}

/** Intradiário dos EUA; o diário continua exclusivamente na seleção de barras finais. */
async function loadUsIntradayCandidates() {
  const [sig, rej] = await Promise.all([
    supabaseAdmin
      .from("signals")
      .select(
        "id, asset_id, setup_id, engine_version, analysis_mode, timeframe, verdict, risk_gate_decision, direction, generated_at, created_at, price, stop_price, target_price, score, protection_score, confidence_grade, sample_size, regime, indicators_snapshot",
      )
      .eq("analysis_mode", "us_forward_validation")
      .in("timeframe", ["15m", "1h"])
      .order("generated_at", { ascending: false })
      .limit(1000),
    supabaseAdmin
      .from("rejected_candidates")
      .select(
        "id, asset_id, setup_id, engine_version, analysis_mode, timeframe, rejected_stage, direction, generated_at, created_at, price, stop_price, target_price, opportunity_score, protection_score, confidence_grade, sample_size, regime, indicators_snapshot",
      )
      .eq("analysis_mode", "us_forward_validation")
      .in("timeframe", ["15m", "1h"])
      .order("generated_at", { ascending: false })
      .limit(1000),
  ]);
  if (sig.error) throw new Error(sig.error.message);
  if (rej.error) throw new Error(rej.error.message);
  return { signals: sig.data ?? [], rejected: rej.data ?? [] };
}

export const MAX_ENROLL_PER_CYCLE = 150;

export function capEnrollmentRows<T extends { source?: unknown; generated_at?: unknown }>(
  rows: T[],
  limit = MAX_ENROLL_PER_CYCLE,
): { selected: T[]; deferred: number } {
  const sourceRank = (source: unknown) => source === "signal" ? 0 : source === "rejected" ? 1 : 2;
  const generatedAtMs = (value: unknown) => {
    const ms = new Date(String(value ?? "")).getTime();
    return Number.isFinite(ms) ? ms : 0;
  };
  const sorted = [...rows].sort((a, b) =>
    sourceRank(a.source) - sourceRank(b.source) || generatedAtMs(b.generated_at) - generatedAtMs(a.generated_at)
  );
  const selected = sorted.slice(0, Math.max(0, limit));
  return { selected, deferred: Math.max(0, rows.length - selected.length) };
}

/** Cria o registro de acompanhamento para todo candidato ainda não inscrito. */
async function enrollCandidates(cfg: OutcomeConfig): Promise<number> {
  const [{ data: baseSignals }, { data: baseRejected }, fvStart] = await Promise.all([
    supabaseAdmin
      .from("signals")
      .select(
        "id, asset_id, setup_id, engine_version, analysis_mode, timeframe, verdict, risk_gate_decision, direction, generated_at, created_at, price, stop_price, target_price, score, protection_score, confidence_grade, sample_size, regime, indicators_snapshot",
      )
      .neq("analysis_mode", "us_forward_validation")
      .order("generated_at", { ascending: false })
      .limit(3000),
    supabaseAdmin
      .from("rejected_candidates")
      .select(
        "id, asset_id, setup_id, engine_version, analysis_mode, timeframe, rejected_stage, direction, generated_at, created_at, price, stop_price, target_price, opportunity_score, protection_score, confidence_grade, sample_size, regime, indicators_snapshot",
      )
      .neq("analysis_mode", "us_forward_validation")
      .order("generated_at", { ascending: false })
      .limit(3000),
    forwardValidationStartedAt(),
  ]);

  // Diário dos EUA: entra só a decisão 1d tomada sobre a barra FINAL (ver us-research/daily-final).
  const [usDaily, usIntraday] = await Promise.all([
    loadFinalUsDailyCandidates(),
    loadUsIntradayCandidates(),
  ]);
  const signals = mergeById(mergeById(baseSignals ?? [], usDaily.signals), usIntraday.signals);
  const rejected = mergeById(mergeById(baseRejected ?? [], usDaily.rejected), usIntraday.rejected);

  const seenSignals = new Set<string>();
  const seenRejected = new Set<string>();
  const signalIds = signals.map((s) => s.id);
  for (let i = 0; i < signalIds.length; i += 1200) {
    await Promise.all(Array.from({ length: Math.ceil(Math.min(1200, signalIds.length - i) / 200) }, async (_, j) => {
      const { data, error } = await supabaseAdmin
        .from("candidate_outcomes")
        .select("signal_id")
        .in("signal_id", signalIds.slice(i + j * 200, i + (j + 1) * 200));
      if (error) throw new Error(error.message);
      for (const t of data ?? []) if (t.signal_id) seenSignals.add(t.signal_id);
    }));
  }
  const rejectedIds = rejected.map((r) => r.id);
  for (let i = 0; i < rejectedIds.length; i += 1200) {
    await Promise.all(Array.from({ length: Math.ceil(Math.min(1200, rejectedIds.length - i) / 200) }, async (_, j) => {
      const { data, error } = await supabaseAdmin
        .from("candidate_outcomes")
        .select("rejected_candidate_id")
        .in("rejected_candidate_id", rejectedIds.slice(i + j * 200, i + (j + 1) * 200));
      if (error) throw new Error(error.message);
      for (const t of data ?? []) if (t.rejected_candidate_id) seenRejected.add(t.rejected_candidate_id);
    }));
  }

  const rows: Record<string, unknown>[] = [];

  for (const s of signals) {
    if (seenSignals.has(s.id)) continue;
    if (s.direction !== "long" && s.direction !== "short") continue;
    rows.push({
      source: "signal",
      signal_id: s.id,
      asset_id: s.asset_id,
      setup_id: s.setup_id,
      engine_version: s.engine_version,
      analysis_mode: s.analysis_mode ?? "forward_validation",
      timeframe: s.timeframe,
      decision_status: s.verdict ?? "APROVADO",
      gate_decision: s.risk_gate_decision,
      is_shadow: false,
      direction: s.direction,
      generated_at: s.generated_at,
      entry_price: s.price,
      stop_price: s.stop_price,
      target_price: s.target_price,
      risk_per_unit: s.stop_price === null ? null : Math.abs(Number(s.price) - Number(s.stop_price)),
      opportunity_score: s.score,
      protection_score: s.protection_score,
      confidence_grade: s.confidence_grade,
      sample_size: s.sample_size ?? 0,
      regime: s.regime,
      max_bars: cfg.max_bars[s.timeframe] ?? 24,
      details: { data_freshness: freshnessOf(s) } as unknown as Json,
      ...temporalFields(s.generated_at, s.created_at, fvStart),
    });
  }

  for (const r of rejected) {
    if (seenRejected.has(r.id)) continue;
    if (r.direction !== "long" && r.direction !== "short") continue;
    rows.push({
      source: "rejected",
      rejected_candidate_id: r.id,
      asset_id: r.asset_id,
      setup_id: r.setup_id,
      engine_version: r.engine_version,
      analysis_mode: r.analysis_mode ?? "forward_validation",
      timeframe: r.timeframe,
      decision_status: r.rejected_stage === "data" ? "DADOS INSUFICIENTES" : "REJEITADO",
      gate_decision: "blocked",
      is_shadow: true,
      direction: r.direction,
      generated_at: r.generated_at,
      entry_price: r.price,
      stop_price: r.stop_price,
      target_price: r.target_price,
      risk_per_unit: r.stop_price === null ? null : Math.abs(Number(r.price) - Number(r.stop_price)),
      opportunity_score: r.opportunity_score,
      protection_score: r.protection_score,
      confidence_grade: r.confidence_grade,
      sample_size: r.sample_size ?? 0,
      regime: r.regime,
      max_bars: cfg.max_bars[r.timeframe] ?? 24,
      details: { data_freshness: freshnessOf(r) } as unknown as Json,
      ...temporalFields(r.generated_at, r.created_at, fvStart),
    });
  }

  const { selected, deferred } = capEnrollmentRows(rows, MAX_ENROLL_PER_CYCLE);
  let inserted = 0;
  let failed = 0;
  const errors = new Set<string>();
  for (let i = 0; i < selected.length; i += 500) {
    const chunk = selected.slice(i, i + 500);
    const { error } = await supabaseAdmin.from("candidate_outcomes").insert(chunk as never);
    if (!error) {
      inserted += chunk.length;
      continue;
    }
    for (const row of chunk) {
      const { error: rowError } = await supabaseAdmin.from("candidate_outcomes").insert(row as never);
      if (!rowError) inserted += 1;
      else if (rowError.code !== "23505") {
        failed += 1;
        if (errors.size < 5) errors.add(rowError.message);
      }
    }
  }
  if (deferred > 0) {
    await supabaseAdmin.from("system_logs").insert({
      level: "info",
      source: "outcome_engine",
      message: `Outcome Engine: ${inserted} candidatos inscritos; ${deferred} adiados para o próximo ciclo`,
      context: { enrolled: inserted, deferred },
    });
  }
  if (failed > 0) {
    await supabaseAdmin.from("system_logs").insert({
      level: "warn",
      source: "outcome_engine",
      message: `Outcome Engine: ${failed} candidatos não inscritos por erro`,
      context: { failed, errors: [...errors] },
    });
  }
  return inserted;
}

// ============================================================================
// OPPORTUNITY EPISODES
// Camada exclusivamente estatística (validação): agrupa sinais consecutivos do
// mesmo ativo + timeframe + direção + setup em UMA oportunidade. Nenhum sinal é
// apagado ou reescrito — cada decisão continua registrada individualmente, só
// passa a ser marcada como "primary" (primeira do episódio) ou "continuation"
// (reforço). O Engine 1.0 não é tocado.
// ============================================================================

/**
 * Frescor do dado usado na decisão. Preferimos o valor capturado ao vivo no
 * snapshot imutável; quando o registro é anterior à instrumentação, o valor é
 * reconstruído a partir do candle usado + instante real da decisão. Se nem
 * isso existir, fica explicitamente "unknown" — nunca é misturado com "fresh".
 */
function freshnessOf(row: {
  timeframe: string;
  generated_at: string;
  created_at?: string | null;
  indicators_snapshot?: unknown;
}): DecisionFreshness {
  const stored = readStoredFreshness(row.indicators_snapshot);
  if (stored) return stored;
  return computeDecisionFreshness(row.timeframe, row.generated_at, row.created_at ?? null, {
    source: "reconstructed",
  });
}

/**
 * Preenche o frescor dos candidatos já gravados antes da instrumentação.
 * Não altera nenhum outro campo do registro.
 */
async function backfillFreshness(): Promise<number> {
  const { data: rows } = await supabaseAdmin
    .from("candidate_outcomes")
    .select("id, timeframe, generated_at, decision_created_at, signal_id, rejected_candidate_id, details")
    .is("backtest_run_id", null)
    .limit(5000);

  let filled = 0;
  for (const row of rows ?? []) {
    if (readStoredFreshness(row.details)) continue;
    const f = computeDecisionFreshness(
      row.timeframe,
      row.generated_at,
      row.decision_created_at ?? null,
      { source: "reconstructed" },
    );
    const details = { ...(typeof row.details === "object" && row.details ? row.details : {}), data_freshness: f };
    const { error } = await supabaseAdmin
      .from("candidate_outcomes")
      .update({ details: details as unknown as NonNullable<Json> })
      .eq("id", row.id);
    if (!error) filled += 1;
  }
  return filled;
}

export type EpisodeRole = "primary" | "continuation";

const episodeKey = (r: {
  asset_id: string;
  timeframe: string;
  direction: string;
  setup_id: string | null;
  is_shadow: boolean;
}) => `${r.asset_id}|${r.timeframe}|${r.direction}|${r.setup_id ?? "none"}|${r.is_shadow}`;

/**
 * Atribui episódio a todo candidato ainda sem episódio (inclui backfill dos
 * candidatos já existentes, em ordem cronológica da DECISÃO). Um episódio está
 * ativo enquanto o sinal primário não tiver desfecho registrado.
 */
async function assignEpisodes(): Promise<{ assigned: number; created: number }> {
  const { data: pendingRows } = await supabaseAdmin
    .from("candidate_outcomes")
    .select(
      "id, asset_id, timeframe, direction, setup_id, is_shadow, engine_version, generated_at, decision_created_at",
    )
    .is("episode_id", null)
    .is("backtest_run_id", null)
    .limit(5000);

  if (!pendingRows?.length) return { assigned: 0, created: 0 };

  const { data: openEpisodes } = await supabaseAdmin
    .from("opportunity_episodes")
    .select("id, asset_id, timeframe, direction, setup_id, is_shadow, signals_count, primary_outcome_id")
    .eq("status", "open");

  const primaryIds = (openEpisodes ?? [])
    .map((e) => e.primary_outcome_id)
    .filter(Boolean) as string[];
  const primaryStatus = new Map<string, string>();
  if (primaryIds.length) {
    const { data: prim } = await supabaseAdmin
      .from("candidate_outcomes")
      .select("id, status")
      .in("id", primaryIds);
    for (const p of prim ?? []) primaryStatus.set(p.id, p.status);
  }

  const active = new Map<string, { id: string; count: number; open: boolean }>();
  for (const e of openEpisodes ?? []) {
    const stillOpen = !e.primary_outcome_id || primaryStatus.get(e.primary_outcome_id) !== "closed";
    active.set(episodeKey(e as never), { id: e.id, count: e.signals_count, open: stillOpen });
  }

  const sorted = [...pendingRows].sort((a, b) => {
    const ta = new Date(a.decision_created_at ?? a.generated_at).getTime();
    const tb = new Date(b.decision_created_at ?? b.generated_at).getTime();
    return ta - tb;
  });

  let assigned = 0;
  let created = 0;

  for (const row of sorted) {
    const key = episodeKey(row as never);
    const at = row.decision_created_at ?? row.generated_at;
    const current = active.get(key);

    if (current?.open) {
      const seq = current.count + 1;
      await supabaseAdmin
        .from("candidate_outcomes")
        .update({ episode_id: current.id, episode_role: "continuation", episode_seq: seq })
        .eq("id", row.id);
      await supabaseAdmin
        .from("opportunity_episodes")
        .update({ signals_count: seq, last_signal_at: at })
        .eq("id", current.id);
      active.set(key, { ...current, count: seq });
      assigned += 1;
      continue;
    }

    const { data: created_ep } = await supabaseAdmin
      .from("opportunity_episodes")
      .insert({
        asset_id: row.asset_id,
        timeframe: row.timeframe,
        direction: row.direction,
        setup_id: row.setup_id,
        is_shadow: row.is_shadow,
        engine_version: row.engine_version,
        status: "open",
        started_at: at,
        last_signal_at: at,
        signals_count: 1,
        primary_outcome_id: row.id,
      })
      .select("id")
      .maybeSingle();

    if (!created_ep?.id) continue;
    await supabaseAdmin
      .from("candidate_outcomes")
      .update({ episode_id: created_ep.id, episode_role: "primary", episode_seq: 1 })
      .eq("id", row.id);
    active.set(key, { id: created_ep.id, count: 1, open: true });
    assigned += 1;
    created += 1;
  }

  return { assigned, created };
}

/**
 * Encerra episódios cujo sinal primário já teve desfecho registrado pelo
 * Outcome Engine (stop, alvo ou fim do horizonte). Nenhuma outra regra.
 */
async function closeFinishedEpisodes(): Promise<number> {
  const { data: open } = await supabaseAdmin
    .from("opportunity_episodes")
    .select("id, primary_outcome_id")
    .eq("status", "open")
    .limit(2000);
  const ids = (open ?? []).map((e) => e.primary_outcome_id).filter(Boolean) as string[];
  if (!ids.length) return 0;

  const { data: prim } = await supabaseAdmin
    .from("candidate_outcomes")
    .select("id, status, first_hit, exit_ts")
    .in("id", ids)
    .eq("status", "closed");

  let closed = 0;
  for (const p of prim ?? []) {
    const ep = (open ?? []).find((e) => e.primary_outcome_id === p.id);
    if (!ep) continue;
    await supabaseAdmin
      .from("opportunity_episodes")
      .update({
        status: "closed",
        closed_at: p.exit_ts ?? new Date().toISOString(),
        closed_reason: `desfecho do sinal primário: ${p.first_hit ?? "fim do horizonte"}`,
      })
      .eq("id", ep.id);
    closed += 1;
  }
  return closed;
}


/** Candles FECHADOS estritamente posteriores à decisão, no timeframe da análise. */
async function loadForwardBars(
  assetId: string,
  timeframe: string,
  afterIso: string,
  limit: number,
): Promise<Bar[]> {
  const { data } = await supabaseAdmin
    .from("candles")
    .select("ts, open, high, low, close")
    .eq("asset_id", assetId)
    .eq("timeframe", timeframe as IngestTimeframe)
    .gt("ts", afterIso)
    .order("ts", { ascending: true })
    .limit(limit);
  const stepMs = (TIMEFRAME_MINUTES[timeframe as IngestTimeframe] ?? 60) * 60_000;
  const now = Date.now();
  return (data ?? [])
    .map((c) => ({ ts: c.ts, open: Number(c.open), high: Number(c.high), low: Number(c.low), close: Number(c.close) }))
    .filter((c) => new Date(c.ts).getTime() + stepMs <= now);
}

interface Candidate {
  id: string;
  asset_id: string;
  timeframe: string;
  direction: string;
  generated_at: string;
  entry_price: number;
  stop_price: number | null;
  target_price: number | null;
  risk_per_unit: number | null;
  max_bars: number;
}

interface Evaluation {
  status: "tracking" | "closed";
  bars_tracked: number;
  mfe: number | null;
  mae: number | null;
  mfe_r: number | null;
  mae_r: number | null;
  returns_by_horizon: Record<string, number>;
  first_hit: string | null;
  outcome: string | null;
  exit_price: number | null;
  exit_ts: string | null;
  result_r: number | null;
  bars_to_outcome: number | null;
  minutes_to_outcome: number | null;
}

/**
 * Avaliação pura do desfecho. Mesmos critérios para aprovados e rejeitados.
 * Se a abertura saltar o stop, a saída usa o preço de abertura; se o stop for
 * tocado durante a barra, usa o preço do stop. Quando stop e alvo são tocados
 * na mesma barra, assume-se o STOP primeiro. O alvo sempre sai no preço-limite,
 * mesmo com abertura favorável além dele (hipóteses conservadoras e idênticas
 * para os dois grupos).
 */
export function evaluateOutcome(c: Candidate, bars: Bar[], horizons: number[]): Evaluation {
  const long = c.direction === "long";
  const entry = Number(c.entry_price);
  const risk = c.risk_per_unit && c.risk_per_unit > 0 ? Number(c.risk_per_unit) : null;
  const stepMin = TIMEFRAME_MINUTES[c.timeframe as IngestTimeframe] ?? 60;

  let mfe = 0;
  let mae = 0;
  let firstHit: string | null = null;
  let exitPrice: number | null = null;
  let exitTs: string | null = null;
  let barsToOutcome: number | null = null;
  const returns: Record<string, number> = {};

  const usable = bars.slice(0, c.max_bars);

  for (let i = 0; i < usable.length; i++) {
    const b = usable[i]!;
    const fav = long ? b.high - entry : entry - b.low;
    const adv = long ? entry - b.low : b.high - entry;
    if (fav > mfe) mfe = fav;
    if (adv > mae) mae = adv;

    if (!firstHit) {
      const gapStop =
        c.stop_price !== null && (long ? b.open <= Number(c.stop_price) : b.open >= Number(c.stop_price));
      const hitStop =
        c.stop_price !== null && (long ? b.low <= Number(c.stop_price) : b.high >= Number(c.stop_price));
      const hitTarget =
        c.target_price !== null &&
        (long ? b.high >= Number(c.target_price) : b.low <= Number(c.target_price));
      if (gapStop || hitStop) {
        firstHit = "stop";
        exitPrice = gapStop ? b.open : Number(c.stop_price);
      } else if (hitTarget) {
        firstHit = "target";
        exitPrice = Number(c.target_price);
      }
      if (firstHit) {
        exitTs = b.ts;
        barsToOutcome = i + 1;
      }
    }

    for (const h of horizons) {
      if (i + 1 === h) {
        const move = long ? b.close - entry : entry - b.close;
        returns[`h${h}`] = Number(((move / entry) * 100).toFixed(4));
      }
    }
  }

  const closed = firstHit !== null || usable.length >= c.max_bars;
  if (!firstHit && closed && usable.length > 0) {
    const last = usable[usable.length - 1]!;
    exitPrice = last.close;
    exitTs = last.ts;
    barsToOutcome = usable.length;
    firstHit = "none";
  }

  const move = exitPrice === null ? null : long ? exitPrice - entry : entry - exitPrice;
  const resultR = move === null || risk === null ? null : Number((move / risk).toFixed(4));

  return {
    status: closed ? "closed" : "tracking",
    bars_tracked: usable.length,
    mfe: usable.length ? Number(mfe.toFixed(6)) : null,
    mae: usable.length ? Number(mae.toFixed(6)) : null,
    mfe_r: usable.length && risk ? Number((mfe / risk).toFixed(4)) : null,
    mae_r: usable.length && risk ? Number((mae / risk).toFixed(4)) : null,
    returns_by_horizon: returns,
    first_hit: closed ? firstHit : null,
    outcome: closed && move !== null ? (move > 0 ? "win" : move < 0 ? "loss" : "neutral") : null,
    exit_price: closed ? exitPrice : null,
    exit_ts: closed ? exitTs : null,
    result_r: closed ? resultR : null,
    bars_to_outcome: closed ? barsToOutcome : null,
    minutes_to_outcome: closed && barsToOutcome ? barsToOutcome * stepMin : null,
  };
}

/** Ciclo completo: inscreve novos candidatos e atualiza os em acompanhamento. */
export async function runOutcomeEngine(): Promise<OutcomeRunResult> {
  const startedAt = Date.now();
  const cfg = await readConfig();
  const enrolled = await enrollCandidates(cfg);
  // Agrupa (e faz backfill de) sinais consecutivos em episódios de oportunidade.
  const { assigned: episodesAssigned, created: episodesCreated } = await assignEpisodes();
  // Instrumentação: garante frescor registrado também nos candidatos antigos.
  const freshnessFilled = await backfillFreshness();

  const { data: pending } = await supabaseAdmin
    .from("candidate_outcomes")
    .select(
      "id, asset_id, timeframe, direction, generated_at, observation_started_at, decision_created_at, entry_price, stop_price, target_price, risk_per_unit, max_bars, bars_tracked, details",
    )
    .eq("status", "tracking")
    .is("backtest_run_id", null)
    .order("generated_at", { ascending: true })
    .limit(2000);

  let evaluated = 0;
  let closed = 0;
  let stillTracking = 0;
  let deferred = 0;

  const groups = new Map<string, { assetId: string; timeframe: string; minObsStart: string }>();
  for (const row of pending ?? []) {
    const key = `${row.asset_id}|${row.timeframe}`;
    const observationStart = row.observation_started_at ?? row.decision_created_at ?? row.generated_at;
    const group = groups.get(key);
    if (!group || new Date(observationStart).getTime() < new Date(group.minObsStart).getTime()) {
      groups.set(key, { assetId: row.asset_id, timeframe: row.timeframe, minObsStart: observationStart });
    }
  }
  const cachedBars = new Map<string, { bars: Bar[]; capped: boolean }>();
  const pairs = [...groups.entries()];
  for (let i = 0; i < pairs.length; i += 6) {
    if (Date.now() - startedAt > OUTCOME_EVAL_TIME_BUDGET_MS) break;
    await Promise.all(pairs.slice(i, i + 6).map(async ([key, group]) => {
      const { data } = await supabaseAdmin
        .from("candles")
        .select("ts, open, high, low, close")
        .eq("asset_id", group.assetId)
        .eq("timeframe", group.timeframe as IngestTimeframe)
        .gt("ts", group.minObsStart)
        .order("ts", { ascending: true })
        .limit(2000);
      const stepMs = (TIMEFRAME_MINUTES[group.timeframe as IngestTimeframe] ?? 60) * 60_000;
      const now = Date.now();
      cachedBars.set(key, {
        capped: (data?.length ?? 0) >= 2000,
        bars: (data ?? [])
          .map((c) => ({ ts: c.ts, open: Number(c.open), high: Number(c.high), low: Number(c.low), close: Number(c.close) }))
          .filter((c) => new Date(c.ts).getTime() + stepMs <= now),
      });
    }));
  }

  for (let i = 0; i < (pending?.length ?? 0); i += 8) {
    if (Date.now() - startedAt > OUTCOME_EVAL_TIME_BUDGET_MS) break;
    await Promise.all((pending ?? []).slice(i, i + 8).map(async (row) => {
      if (Date.now() - startedAt > OUTCOME_EVAL_TIME_BUDGET_MS) return;

      const c: Candidate = {
        id: row.id,
        asset_id: row.asset_id,
        timeframe: row.timeframe,
        direction: row.direction,
        generated_at: row.generated_at,
        entry_price: Number(row.entry_price),
        stop_price: row.stop_price === null ? null : Number(row.stop_price),
        target_price: row.target_price === null ? null : Number(row.target_price),
        risk_per_unit: row.risk_per_unit === null ? null : Number(row.risk_per_unit),
        max_bars: row.max_bars,
      };
      // CORTE TEMPORAL: nunca observar mercado anterior ao momento real da decisão.
      const observationStart =
        row.observation_started_at ?? row.decision_created_at ?? row.generated_at;
      const cached = cachedBars.get(`${c.asset_id}|${c.timeframe}`);
      const bars = cached?.capped
        ? await loadForwardBars(c.asset_id, c.timeframe, observationStart, c.max_bars + 2)
        : (cached?.bars ?? []).filter((b) => new Date(b.ts).getTime() > new Date(observationStart).getTime()).slice(0, c.max_bars + 2);
      const ev = evaluateOutcome(c, bars, cfg.horizons_bars);
      if (ev.status === "tracking" && row.bars_tracked !== null && Number(row.bars_tracked) === ev.bars_tracked) {
        evaluated += 1;
        stillTracking += 1;
        return;
      }
      if (Date.now() - startedAt > OUTCOME_EVAL_TIME_BUDGET_MS) return;

      await supabaseAdmin
        .from("candidate_outcomes")
        .update({
          status: ev.status,
          bars_tracked: ev.bars_tracked,
          mfe: ev.mfe,
          mae: ev.mae,
          mfe_r: ev.mfe_r,
          mae_r: ev.mae_r,
          returns_by_horizon: ev.returns_by_horizon as unknown as NonNullable<Json>,
          first_hit: ev.first_hit,
          outcome: ev.outcome,
          exit_price: ev.exit_price,
          exit_ts: ev.exit_ts,
          result_r: ev.result_r,
          bars_to_outcome: ev.bars_to_outcome,
          minutes_to_outcome: ev.minutes_to_outcome,
          evaluated_at: new Date().toISOString(),
          // PRESERVA a instrumentação já gravada (frescor, anotação de qualidade
          // de dado). O Outcome Engine só ACRESCENTA o que ele mesmo apurou.
          details: {
            ...(typeof row.details === "object" && row.details ? row.details : {}),
            outcome_engine_version: OUTCOME_ENGINE_VERSION,
            bars_available: bars.length,
            same_bar_rule: "stop primeiro",
          } as unknown as NonNullable<Json>,
        })
        .eq("id", c.id);

      evaluated += 1;
      if (ev.status === "closed") closed += 1;
      else stillTracking += 1;
    }));
  }
  deferred = (pending?.length ?? 0) - evaluated;

  const episodesClosed = await closeFinishedEpisodes();

  // PONTE: copia para paper_trades o desfecho já gravado em candidate_outcomes.
  const { syncPaperTradesFromOutcomes } = await import("./paper-sync.server");
  const paperSync = await syncPaperTradesFromOutcomes();
  // As carteiras virtuais são day trade e não herdam o horizonte multidiário
  // da pesquisa causal. O Outcome Engine continua registrando seus desfechos.
  const { settleVirtualDayTrades } = await import("@/lib/virtual-daytrade.server");
  const virtualPortfolioSync = await settleVirtualDayTrades();

  await supabaseAdmin.from("system_logs").insert({
    level: "info",
    source: "outcome_engine",
    message: `Outcome Engine: ${enrolled} novos candidatos, ${evaluated} avaliados, ${closed} encerrados${deferred > 0 ? ` (${deferred} adiados para o próximo ciclo por limite de tempo)` : ""}`,
    context: {
      enrolled,
      evaluated,
      closed,
      stillTracking,
      episodesAssigned,
      episodesCreated,
      episodesClosed,
      paperTradesClosed: paperSync.closed,
      virtualPortfolioTradesClosed: virtualPortfolioSync.closed,
      freshnessFilled,
      ...(deferred > 0 ? { deferred } : {}),
    } as unknown as NonNullable<Json>,
    duration_ms: Date.now() - startedAt,
  });

  return {
    enrolled,
    evaluated,
    closed,
    stillTracking,
    episodesAssigned,
    episodesCreated,
    episodesClosed,
    paperTradesClosed: paperSync.closed,
    virtualPortfolioTradesClosed: virtualPortfolioSync.closed,
    deferred,
  };
}
