// BACKTEST / HISTORICAL REPLAY DO ENGINE 1.0 CONGELADO
//
// Máquina do tempo: para cada candle fechado do passado, o Engine 1.0 decide
// usando SOMENTE informação disponível até aquele instante. Depois que a
// decisão está congelada, o Outcome Engine observa os candles seguintes.
//
// Garantias contra look-ahead:
//  1. Janela de candles truncada em cada barra simulada (mesma janela de 900
//     barras usada ao vivo).
//  2. Indicadores recalculados barra a barra sobre a janela truncada.
//  3. Estatística histórica do setup (N, win rate, expectancy) acumulada de
//     forma causal: numa decisão na barra i só entram operações históricas
//     cujo desfecho já estava conhecido antes de i.
//  4. Desfecho medido apenas com candles POSTERIORES à barra da decisão,
//     pela mesma função usada na validação prospectiva.
//  5. Configuração lida do snapshot CONGELADO da versão do motor.
//
// Nada aqui altera pesos, limiares, regras, indicadores, setups, Risk Gate,
// Protection Engine ou Opportunity Score. A decisão é tomada pelo núcleo
// compartilhado `decideCandidate`, o mesmo usado ao vivo.

import type { Json } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { MIN_CANDLES, computeSnapshot, type Candle, type IndicatorSnapshot } from "@/lib/analysis/indicators";
import { classifyRegime, timeframeBias, type TimeframeBias } from "@/lib/analysis/regime";
import { detectSetups, type Direction, type SetupStats } from "@/lib/analysis/setups";
import { ENGINE_VERSION } from "@/lib/analysis/scoring";
import { decideCandidate, type DecisionConfig } from "@/lib/analysis/decision-core";
import {
  decideCandidate as decideCandidate11,
  type DecisionConfig as DecisionConfig11,
} from "@/lib/analysis/engine-1.1/decision-core";
import { evaluateOutcome } from "@/lib/outcome/engine.server";
import { computeDecisionFreshness } from "@/lib/analysis/freshness";
import { loadFrozenEngineConfig } from "@/lib/engine-registry.server";
import type { IngestTimeframe } from "@/lib/market-data/types";
import {
  REPLAY_V2,
  REPLAY_V2_OUTPUT_TABLE,
  barAvailableAtMs,
  fetchAllPages,
  lastAvailableIndex,
  mergeCandleSources,
  summarizeOutcomeRows,
  windowedTradeRange,
} from "./replay-v2";

const HISTORY_WINDOW = 900; // mesma janela usada pelo ciclo ao vivo
const CONTEXT_TIMEFRAMES = ["15m", "1h", "1d"];
const BARS_PER_YEAR: Record<string, number> = { "5m": 252 * 80, "15m": 252 * 27, "1h": 252 * 7, "1d": 252 };
const DEFAULT_MAX_BARS: Record<string, number> = { "5m": 48, "15m": 32, "1h": 24, "4h": 20, "1d": 20 };
const DEFAULT_HORIZONS = [1, 4, 12, 24];
const BENCHMARK_SYMBOL = "BOVA11";

export const BACKTEST_COHORT = "backtest";

export interface BacktestCell {
  symbol: string;
  timeframe: string;
  done: boolean;
  decisions?: number;
  skippedQuality?: number;
}

// ---------------------------------------------------------------- utilidades

async function loadCandlesUpTo(assetId: string, timeframe: string, endIso: string, replayVersion: string | null = null): Promise<Candle[]> {
  if (replayVersion === REPLAY_V2) {
    // replay-v2: candles ∪ candles_history; candles prevalece no mesmo ts.
    const read = (table: "candles" | "candles_history") =>
      fetchAllPages<{ ts: string; open: number; high: number; low: number; close: number; volume: number }>((from, to) =>
        supabaseAdmin.from(table)
          .select("ts, open, high, low, close, volume")
          .eq("asset_id", assetId).eq("timeframe", timeframe as IngestTimeframe)
          .lte("ts", endIso).order("ts", { ascending: true }).range(from, to),
      );
    const merged = mergeCandleSources(await read("candles"), await read("candles_history"));
    return merged.map((c) => ({
      ts: c.ts,
      open: Number(c.open),
      high: Number(c.high),
      low: Number(c.low),
      close: Number(c.close),
      volume: Number(c.volume),
    }));
  }
  const data: { ts: string; open: number; high: number; low: number; close: number; volume: number }[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data: page, error } = await supabaseAdmin.from("candles")
      .select("ts, open, high, low, close, volume")
      .eq("asset_id", assetId).eq("timeframe", timeframe as IngestTimeframe)
      .lte("ts", endIso).order("ts", { ascending: true }).range(offset, offset + 999);
    if (error) throw new Error(error.message);
    data.push(...(page ?? []));
    if (!page || page.length < 1000) break;
  }
  return data.map((c) => ({
    ts: c.ts,
    open: Number(c.open),
    high: Number(c.high),
    low: Number(c.low),
    close: Number(c.close),
    volume: Number(c.volume),
  }));
}

/** Snapshot de indicadores em cada barra, sempre com janela truncada no passado. */
function snapshotSeries(candles: Candle[], barsPerYear?: number): (IndicatorSnapshot | null)[] {
  const out: (IndicatorSnapshot | null)[] = new Array(candles.length).fill(null);
  for (let i = MIN_CANDLES - 1; i < candles.length; i++) {
    const from = Math.max(0, i + 1 - HISTORY_WINDOW);
    out[i] = computeSnapshot(candles.slice(from, i + 1), barsPerYear) ?? null;
  }
  return out;
}

interface HistTrade {
  key: string;
  entryIndex: number;
  resultR: number;
}

/**
 * Operações históricas de cada setup, na MESMA regra de `evaluateSetupsHistory`
 * (entrada na abertura seguinte, stop primeiro em caso de empate na barra).
 * Cada operação fica marcada com o índice de entrada, para que a estatística
 * disponível numa decisão futura inclua apenas o que já havia terminado.
 */
function historicalTrades(
  candles: Candle[],
  statsSnaps: (IndicatorSnapshot | null)[],
  opts: { stopAtrMult: number; targetAtrMult: number; horizonBars: number },
): HistTrade[] {
  const trades: HistTrade[] = [];
  if (candles.length < MIN_CANDLES + opts.horizonBars + 2) return trades;

  let prevSnap: IndicatorSnapshot | null = null;
  for (let i = MIN_CANDLES; i < candles.length - opts.horizonBars - 1; i++) {
    const snap = statsSnaps[i];
    if (!snap) continue;
    const matches = detectSetups(snap, prevSnap);
    prevSnap = snap;
    if (matches.length === 0 || snap.atr14 === null || snap.atr14 <= 0) continue;

    for (const m of matches) {
      const entry = candles[i + 1]?.open ?? snap.close;
      const risk = snap.atr14 * opts.stopAtrMult;
      const reward = snap.atr14 * opts.targetAtrMult;
      const stop = m.direction === "long" ? entry - risk : entry + risk;
      const target = m.direction === "long" ? entry + reward : entry - reward;

      let resultR: number | null = null;
      for (let j = i + 1; j <= Math.min(i + opts.horizonBars, candles.length - 1); j++) {
        const c = candles[j]!;
        const hitStop = m.direction === "long" ? c.low <= stop : c.high >= stop;
        const hitTarget = m.direction === "long" ? c.high >= target : c.low <= target;
        if (hitStop) {
          resultR = -1;
          break;
        }
        if (hitTarget) {
          resultR = opts.targetAtrMult / opts.stopAtrMult;
          break;
        }
      }
      if (resultR === null) {
        const exit = candles[Math.min(i + opts.horizonBars, candles.length - 1)]!.close;
        resultR = ((m.direction === "long" ? exit - entry : entry - exit) / risk) || 0;
      }
      trades.push({ key: `${m.code}|${m.direction}`, entryIndex: i, resultR });
    }
  }
  trades.sort((a, b) => a.entryIndex - b.entryIndex);
  return trades;
}

function statsFrom(key: string, bucket: { occ: number; rs: number[] }, opts: { stopAtrMult: number; targetAtrMult: number; horizonBars: number }): SetupStats {
  const [code, direction] = key.split("|") as [string, Direction];
  const wins = bucket.rs.filter((r) => r > 0);
  const losses = bucket.rs.filter((r) => r <= 0);
  const grossWin = wins.reduce((a, b) => a + b, 0);
  const grossLoss = Math.abs(losses.reduce((a, b) => a + b, 0));
  return {
    setupCode: code,
    direction,
    occurrences: bucket.occ,
    trades: bucket.rs.length,
    wins: wins.length,
    winRate: bucket.rs.length ? (wins.length / bucket.rs.length) * 100 : null,
    expectancyR: bucket.rs.length ? bucket.rs.reduce((a, b) => a + b, 0) / bucket.rs.length : null,
    profitFactor: grossLoss === 0 ? (grossWin > 0 ? Infinity : null) : grossWin / grossLoss,
    avgWinR: wins.length ? grossWin / wins.length : null,
    avgLossR: losses.length ? -grossLoss / losses.length : null,
    horizonBars: opts.horizonBars,
    params: { stop_atr_mult: opts.stopAtrMult, target_atr_mult: opts.targetAtrMult, horizon_bars: opts.horizonBars },
  };
}

/** Barra "de preenchimento": sem negócios e sem variação — dado ausente, não mercado. */
function suspectBar(c: Candle, timeframe: string) {
  if (timeframe === "1d") return false;
  return !(c.volume > 0) && c.open === c.high && c.high === c.low && c.low === c.close;
}

function asOfBias(
  candles: Candle[],
  snaps: (IndicatorSnapshot | null)[],
  atMs: number,
): { bias: TimeframeBias; detail: string } {
  for (let i = candles.length - 1; i >= 0; i--) {
    if (new Date(candles[i]!.ts).getTime() > atMs) continue;
    const s = snaps[i];
    if (s) return timeframeBias(s);
    break;
  }
  return timeframeBias(null);
}

/** replay-v2: contexto só com barras já ENCERRADAS no instante da decisão (fim da barra). */
function asOfBiasV2(
  candles: Candle[],
  snaps: (IndicatorSnapshot | null)[],
  timeframe: string,
  market: string,
  decisionMs: number,
): { bias: TimeframeBias; detail: string } {
  const i = lastAvailableIndex(candles, timeframe, market, decisionMs);
  if (i < 0) return timeframeBias(null);
  return timeframeBias(snaps[i] ?? null);
}

// ------------------------------------------------------------------ execução

interface RunRow {
  id: string;
  engine_version: string;
  period_start: string;
  period_end: string;
  oos_start: string | null;
  symbols: string[];
  timeframes: string[];
  quality_mode: string;
  replay_version: string | null;
  progress: unknown;
  cells_total: number;
  cells_done: number;
  status: string;
}

export interface BacktestStepResult {
  status: string;
  stage: string;
  cellsDone: number;
  cellsTotal: number;
  finished: boolean;
}

/** Quantos candles/celulas o teste vai processar (estimativa mostrada antes de rodar). */
export async function estimateBacktest(input: {
  symbols: string[];
  timeframes: string[];
  periodStart: string;
  periodEnd: string;
}): Promise<{ cells: { symbol: string; timeframe: string; candles: number; firstTs: string | null; lastTs: string | null }[]; totalCandles: number }> {
  const { data: assets } = await supabaseAdmin.from("assets").select("id, symbol").in("symbol", input.symbols);
  const cells: { symbol: string; timeframe: string; candles: number; firstTs: string | null; lastTs: string | null }[] = [];
  for (const a of assets ?? []) {
    for (const tf of input.timeframes) {
      const { count } = await supabaseAdmin
        .from("candles")
        .select("id", { count: "exact", head: true })
        .eq("asset_id", a.id)
        .eq("timeframe", tf as IngestTimeframe)
        .gte("ts", input.periodStart)
        .lte("ts", input.periodEnd);
      const { data: first } = await supabaseAdmin
        .from("candles")
        .select("ts")
        .eq("asset_id", a.id)
        .eq("timeframe", tf as IngestTimeframe)
        .order("ts", { ascending: true })
        .limit(1)
        .maybeSingle();
      const { data: last } = await supabaseAdmin
        .from("candles")
        .select("ts")
        .eq("asset_id", a.id)
        .eq("timeframe", tf as IngestTimeframe)
        .order("ts", { ascending: false })
        .limit(1)
        .maybeSingle();
      cells.push({ symbol: a.symbol, timeframe: tf, candles: count ?? 0, firstTs: first?.ts ?? null, lastTs: last?.ts ?? null });
    }
  }
  return { cells, totalCandles: cells.reduce((s, c) => s + c.candles, 0) };
}

/** Processa UMA célula (ativo + timeframe) por chamada, para caber no tempo de execução. */
export async function stepBacktest(runId: string): Promise<BacktestStepResult> {
  const { data: run } = await supabaseAdmin
    .from("backtest_runs")
    .select("id, engine_version, period_start, period_end, oos_start, symbols, timeframes, quality_mode, replay_version, progress, cells_total, cells_done, status")
    .eq("id", runId)
    .maybeSingle();
  if (!run) throw new Error("Execução de teste histórico não encontrada.");
  const r = run as unknown as RunRow;
  const { data: runAssets } = await supabaseAdmin.from("assets").select("symbol, market").in("symbol", r.symbols);
  if (!runAssets || runAssets.length !== r.symbols.length || new Set(runAssets.map((a) => a.market)).size !== 1) throw new Error("Execução contém ativos de mercados misturados ou desconhecidos.");
  // replay-v2 (S5): libera US 1d (histórico diário completo via candles_history). replay-v1 inalterado.
  const usTimeframes = r.replay_version === REPLAY_V2 ? ["15m", "1h", "1d"] : ["15m", "1h"];
  if (runAssets[0]?.market === "US" && (r.engine_version !== "1.0" || r.symbols.some((s) => !["SPY", "QQQ"].includes(s)) || r.timeframes.some((tf) => !usTimeframes.includes(tf)))) throw new Error(`Pesquisa US limitada ao Engine 1.0 em SPY/QQQ ${usTimeframes.join("/")}.`);
  if (r.status === "done" || r.status === "error") {
    return { status: r.status, stage: "Concluído", cellsDone: r.cells_done, cellsTotal: r.cells_total, finished: true };
  }

  let cells: BacktestCell[] = ((r.progress as { cells?: BacktestCell[] } | null)?.cells ?? []) as BacktestCell[];
  if (!cells.length) {
    cells = [];
    for (const s of r.symbols) for (const tf of r.timeframes) cells.push({ symbol: s, timeframe: tf, done: false });
    await supabaseAdmin
      .from("backtest_runs")
      .update({
        status: "running",
        stage: "Carregando candles",
        cells_total: cells.length,
        progress: { cells } as unknown as NonNullable<Json>,
      })
      .eq("id", runId);
  }

  const next = cells.find((c) => !c.done);
  if (!next) {
    const totals = await summarize(runId);
    await supabaseAdmin
      .from("backtest_runs")
      .update({ status: "done", stage: "Relatório pronto", totals: totals as unknown as NonNullable<Json> })
      .eq("id", runId);
    return { status: "done", stage: "Relatório pronto", cellsDone: cells.length, cellsTotal: cells.length, finished: true };
  }

  await supabaseAdmin
    .from("backtest_runs")
    .update({ stage: `Simulando decisões — ${next.symbol} ${next.timeframe}` })
    .eq("id", runId);

  try {
    const res = await replayCell(r, next.symbol, next.timeframe);
    next.done = true;
    next.decisions = res.decisions;
    next.skippedQuality = res.skippedQuality;
  } catch (e) {
    await supabaseAdmin
      .from("backtest_runs")
      .update({
        status: "error",
        stage: "Erro",
        error: `Falha ao simular ${next.symbol} ${next.timeframe}: ${e instanceof Error ? e.message : String(e)}`,
        progress: { cells } as unknown as NonNullable<Json>,
      })
      .eq("id", runId);
    await supabaseAdmin.from("system_logs").insert({
      level: "error",
      source: "backtest",
      message: `Backtest ${runId} falhou em ${next.symbol} ${next.timeframe}`,
      context: { error: e instanceof Error ? e.stack ?? e.message : String(e) } as unknown as NonNullable<Json>,
    });
    return { status: "error", stage: "Erro", cellsDone: cells.filter((c) => c.done).length, cellsTotal: cells.length, finished: true };
  }

  const done = cells.filter((c) => c.done).length;
  const finished = done === cells.length;
  const totals = finished ? await summarize(runId, r.replay_version) : null;
  await supabaseAdmin
    .from("backtest_runs")
    .update({
      cells_done: done,
      progress: { cells } as unknown as NonNullable<Json>,
      status: finished ? "done" : "running",
      stage: finished ? "Relatório pronto" : `Simulando decisões (${done}/${cells.length})`,
      ...(totals ? { totals: totals as unknown as NonNullable<Json> } : {}),
    })
    .eq("id", runId);

  return {
    status: finished ? "done" : "running",
    stage: finished ? "Relatório pronto" : `Simulando decisões (${done}/${cells.length})`,
    cellsDone: done,
    cellsTotal: cells.length,
    finished,
  };
}

async function summarize(runId: string, replayVersion: string | null = null) {
  // Paginado: sem o teto de 1000 linhas do PostgREST (antes os totais saíam truncados).
  const table = replayVersion === REPLAY_V2 ? REPLAY_V2_OUTPUT_TABLE : "candidate_outcomes";
  const rows = await fetchAllPages<{ is_shadow: boolean | null; episode_role: string | null; status: string | null }>((from, to) =>
    supabaseAdmin
      .from(table as "candidate_outcomes")
      .select("is_shadow, episode_role, status")
      .eq("backtest_run_id", runId)
      .order("id", { ascending: true })
      .range(from, to),
  );
  return summarizeOutcomeRows(rows);
}

async function replayCell(run: RunRow, symbol: string, timeframe: string): Promise<{ decisions: number; skippedQuality: number }> {
  const frozen = await loadFrozenEngineConfig(run.engine_version);
  const cfg: DecisionConfig | DecisionConfig11 = {
    weights: (frozen?.['score_weights'] as Record<string, number>) ?? {},
    protectionWeights: (frozen?.['protection_weights'] as Record<string, number>) ?? {},
    protectionThresholds: (frozen?.['protection_thresholds'] as DecisionConfig["protectionThresholds"]) ?? {
      min_protection_score: 55,
      warn_protection_score: 65,
      max_adverse_factors: 3,
    },
    riskLimits: (frozen?.['risk_limits'] as DecisionConfig["riskLimits"]) ?? {
      min_risk_reward: 1.8,
      max_atr_pct: 6,
      min_confidence: 50,
      min_liquidity_score: 40,
    },
    bands: (frozen?.['score_bands'] as DecisionConfig["bands"]) ?? { exceptional: 85, strong: 75, moderate: 65, undefined: 55 },
    engineCfg: (frozen?.['engine'] as DecisionConfig["engineCfg"]) ?? { min_candles: 120, min_score_to_signal: 55 },
    tradeDefaults: (frozen?.['trade_defaults'] as DecisionConfig["tradeDefaults"]) ?? { stop_atr_mult: 1.5, target_atr_mult: 3 },
    confidenceRules: (frozen?.['confidence_rules'] as DecisionConfig["confidenceRules"]) ?? null,
  };

  const { data: asset } = await supabaseAdmin.from("assets").select("id, symbol, market").eq("symbol", symbol).maybeSingle();
  if (!asset) throw new Error(`Ativo ${symbol} não encontrado.`);
  const { data: setupRows } = await supabaseAdmin.from("setups").select("id, code, timeframes, allowed_regimes, is_active");
  const setupsByCode = new Map((setupRows ?? []).map((s) => [s.code, s]));
  const activeSetupCodes = (setupRows ?? []).filter((s) => s.is_active).map((s) => s.code);

  const endIso = run.period_end;
  const isV2 = run.replay_version === REPLAY_V2;
  const rv = isV2 ? REPLAY_V2 : null;
  const candles = await loadCandlesUpTo(asset.id, timeframe, endIso, rv);
  if (candles.length < MIN_CANDLES + 5) return { decisions: 0, skippedQuality: 0 };

  const barsPerYear = BARS_PER_YEAR[timeframe] ?? 252;
  const snaps = snapshotSeries(candles, barsPerYear);
  const statsSnaps = snapshotSeries(candles);

  // Contexto multi-timeframe e índice de referência, sempre "como estava" na data.
  const context: Record<string, { candles: Candle[]; snaps: (IndicatorSnapshot | null)[] }> = {};
  for (const tf of CONTEXT_TIMEFRAMES) {
    if (tf === timeframe) {
      context[tf] = { candles, snaps };
      continue;
    }
    const cs = await loadCandlesUpTo(asset.id, tf, endIso, rv);
    context[tf] = { candles: cs, snaps: snapshotSeries(cs, BARS_PER_YEAR[tf] ?? 252) };
  }

  let benchmark: { candles: Candle[]; snaps: (IndicatorSnapshot | null)[] } | null = null;
  if (asset.market === "US") {
    // The only market context for US is SPY, derived from US regular-session
    // 1m bars and timestamped at the close; never substitute BOVA11.
    if (symbol === "SPY") benchmark = context["1d"] ?? null;
    else {
      const { data: spy } = await supabaseAdmin.from("assets").select("id").eq("symbol", "SPY").eq("market", "US").maybeSingle();
      if (spy) {
        const bc = await loadCandlesUpTo(spy.id, "1d", endIso, rv);
        benchmark = { candles: bc, snaps: snapshotSeries(bc, 252) };
      }
    }
  } else if (symbol === BENCHMARK_SYMBOL) {
    benchmark = context["1d"] ?? null;
  } else {
    const { data: bench } = await supabaseAdmin.from("assets").select("id").eq("symbol", BENCHMARK_SYMBOL).eq("market", "B3").maybeSingle();
    if (bench) {
      const bc = await loadCandlesUpTo(bench.id, "1d", endIso, rv);
      benchmark = { candles: bc, snaps: snapshotSeries(bc, 252) };
    }
  }

  const horizon = timeframe === "1d" ? 10 : 20;
  const histOpts = {
    stopAtrMult: Number(cfg.tradeDefaults.stop_atr_mult ?? 1.5),
    targetAtrMult: Number(cfg.tradeDefaults.target_atr_mult ?? 3),
    horizonBars: horizon,
  };
  const trades = historicalTrades(candles, statsSnaps, histOpts);

  const maxBars = DEFAULT_MAX_BARS[timeframe] ?? 24;
  const minCandles = Math.max(MIN_CANDLES, Number(cfg.engineCfg.min_candles ?? MIN_CANDLES) / 2);
  const startMs = new Date(run.period_start).getTime();
  const endMs = new Date(run.period_end).getTime();
  const oosMs = run.oos_start ? new Date(run.oos_start).getTime() : null;
  const goodOnly = run.quality_mode === "good_only";

  const acc = new Map<string, { occ: number; rs: number[] }>();
  let ptr = 0;
  const episodes = new Map<string, { closeMs: number; seq: number }>();
  const rows: Record<string, unknown>[] = [];
  let skippedQuality = 0;

  for (let i = MIN_CANDLES; i < candles.length; i++) {
    // Estatística causal: só operações históricas já encerradas antes desta barra.
    while (ptr < trades.length && trades[ptr]!.entryIndex < i - horizon) {
      const t = trades[ptr]!;
      const b = acc.get(t.key) ?? { occ: 0, rs: [] };
      b.occ += 1;
      b.rs.push(t.resultR);
      acc.set(t.key, b);
      ptr += 1;
    }

    const bar = candles[i]!;
    const tsMs = new Date(bar.ts).getTime();
    // replay-v2: instante da decisão = FIM da barra (B3 grava ts = início).
    const decisionMs = isV2 ? barAvailableAtMs(bar.ts, timeframe, asset.market) : tsMs;
    if (tsMs < startMs || tsMs > endMs) continue; // warm-up e fim do período
    const snap = snaps[i];
    if (!snap) continue;
    if (Math.min(i + 1, HISTORY_WINDOW) < minCandles) continue;
    const regime = classifyRegime(snap);
    if (!regime) continue;

    const windowFrom = Math.max(0, i + 1 - 20);
    const suspect = candles.slice(windowFrom, i + 1).filter((c) => suspectBar(c, timeframe)).length;
    if (goodOnly && suspect > 0) {
      skippedQuality += 1;
      continue;
    }

    const commonDecisionInput = {
      snap,
      prev: snaps[i - 1] ?? null,
      regime,
      activeSetupCodes,
      allowedRegimes: (code: string) => ((setupsByCode.get(code)?.allowed_regimes ?? []) as string[]),
      setupStats: (code: string, dir: Direction) => {
        const key = `${code}|${dir}`;
        if (isV2) {
          // replay-v2: só operações nas últimas 900 barras (regra do ciclo ao vivo).
          const [lo, hi] = windowedTradeRange(trades, i, horizon, MIN_CANDLES);
          const b = { occ: 0, rs: [] as number[] };
          for (let k = lo; k < hi; k++) {
            const t = trades[k]!;
            if (t.key !== key) continue;
            b.occ += 1;
            b.rs.push(t.resultR);
          }
          return b.occ ? statsFrom(key, b, histOpts) : null;
        }
        const b = acc.get(key);
        return b ? statsFrom(key, b, histOpts) : null;
      },
      multiTimeframe: CONTEXT_TIMEFRAMES.filter((t) => t !== timeframe).map((t) => ({
        timeframe: t,
        ...(isV2
          ? asOfBiasV2(context[t]!.candles, context[t]!.snaps, t, asset.market, decisionMs)
          : asOfBias(context[t]!.candles, context[t]!.snaps, tsMs)),
      })),
      marketBias: benchmark && benchmark.candles.length
        ? (isV2
          ? asOfBiasV2(benchmark.candles, benchmark.snaps, "1d", asset.market, decisionMs)
          : asOfBias(benchmark.candles, benchmark.snaps, tsMs))
        : null,
      // Calendário econômico histórico não existe na base: componente
      // explicitamente NÃO AVALIADO no replay (nunca aproximado).
      upcomingEvents: [],
      hasEventCalendar: false,
      config: cfg,
    };
    const decision = run.engine_version === "1.1"
      ? decideCandidate11({
          ...commonDecisionInput,
          timeframe,
          allowedTimeframes: (code) => ((setupsByCode.get(code)?.timeframes ?? []) as string[]),
          config: cfg as DecisionConfig11,
        })
      : decideCandidate({ ...commonDecisionInput, config: cfg as DecisionConfig });
    if (!decision) continue;

    const isShadow = decision.verdict === "REJEITADO" || decision.verdict === "DADOS INSUFICIENTES";
    const setupRow = setupsByCode.get(decision.match.code) ?? null;

    // Desfecho: SOMENTE candles posteriores à barra da decisão.
    const forwardBars = candles.slice(i + 1, i + 1 + maxBars + 2).map((c) => ({ ts: c.ts, open: c.open, high: c.high, low: c.low, close: c.close }));
    const ev = evaluateOutcome(
      {
        id: "replay",
        asset_id: asset.id,
        timeframe,
        direction: decision.direction,
        generated_at: bar.ts,
        entry_price: snap.close,
        stop_price: decision.stopPrice,
        target_price: decision.targetPrice,
        risk_per_unit: decision.stopDistance,
        max_bars: maxBars,
      },
      forwardBars,
      DEFAULT_HORIZONS,
    );

    // Episódios: sinais consecutivos do mesmo ativo + timeframe + direção +
    // setup pertencem à MESMA oportunidade enquanto o primário não encerrou.
    const key = `${decision.direction}|${setupRow?.id ?? "none"}|${isShadow}`;
    const activeEp = episodes.get(key);
    let role: "primary" | "continuation" = "primary";
    let seq = 1;
    if (activeEp && activeEp.closeMs > tsMs) {
      role = "continuation";
      seq = activeEp.seq + 1;
      episodes.set(key, { ...activeEp, seq });
    } else {
      const closeMs = ev.exit_ts ? new Date(ev.exit_ts).getTime() : Number.POSITIVE_INFINITY;
      episodes.set(key, { closeMs, seq: 1 });
    }

    rows.push({
      source: isShadow ? "rejected" : "signal",
      backtest_run_id: run.id,
      asset_id: asset.id,
      setup_id: setupRow?.id ?? null,
      engine_version: run.engine_version,
      analysis_mode: "backtest",
      timeframe,
      decision_status: decision.verdict,
      gate_decision: decision.gateDecision,
      is_shadow: isShadow,
      direction: decision.direction,
      generated_at: bar.ts,
      entry_price: snap.close,
      stop_price: decision.stopPrice,
      target_price: decision.targetPrice,
      risk_per_unit: decision.stopDistance,
      opportunity_score: decision.score.score,
      protection_score: decision.protection.score,
      confidence_grade: decision.confidence.grade,
      sample_size: decision.stats?.trades ?? 0,
      regime: regime.insufficientData ? null : regime.regime,
      max_bars: maxBars,
      status: ev.status,
      bars_tracked: ev.bars_tracked,
      mfe: ev.mfe,
      mae: ev.mae,
      mfe_r: ev.mfe_r,
      mae_r: ev.mae_r,
      returns_by_horizon: ev.returns_by_horizon as unknown as Json,
      first_hit: ev.first_hit,
      outcome: ev.outcome,
      exit_price: ev.exit_price,
      exit_ts: ev.exit_ts,
      result_r: ev.result_r,
      bars_to_outcome: ev.bars_to_outcome,
      minutes_to_outcome: ev.minutes_to_outcome,
      evaluated_at: new Date().toISOString(),
      signal_candle_at: bar.ts,
      decision_created_at: bar.ts,
      observation_started_at: bar.ts,
      sample_cohort: BACKTEST_COHORT,
      episode_id: null,
      episode_role: role,
      episode_seq: seq,
      details: {
        cohort: BACKTEST_COHORT,
        ...(isV2
          ? {
              replay: {
                version: REPLAY_V2,
                decision_at: new Date(decisionMs).toISOString(),
                context_rule: "barra de contexto encerrada até o fim da barra de decisão",
                setup_stats_window_bars: 900,
                sources: "candles ∪ candles_history (candles prevalece)",
              },
            }
          : {}),
        out_of_sample: oosMs !== null && tsMs >= oosMs,
        costs: "RESULTADO BRUTO — SEM CUSTOS DE EXECUÇÃO",
        data_quality: {
          mode: run.quality_mode,
          suspect_bars_last20: suspect,
        },
         market: asset.market,
         universe: asset.market === "US" ? "US_ETF_RESEARCH" : "B3",
          not_evaluated: asset.market === "US"
            ? ["calendário econômico histórico (dado inexistente na base)", ...(!benchmark?.candles.length ? ["SPY diário indisponível; não substituído por B3"] : []), ...(!context["1d"]?.candles.length ? ["contexto diário do próprio ativo indisponível"] : [])]
           : ["calendário econômico histórico (dado inexistente na base)"],
        setup: { code: decision.match.code, name: decision.match.name, reason: decision.match.reason },
        verdict: decision.verdict,
        verdict_reason: decision.reasons.join(" · ") || "Todos os filtros aprovados.",
        rejected_stage: decision.stage,
        classification: decision.classification,
        favorable: decision.explanationFavorable,
        adverse: decision.protection.adverse.map((a) => ({ label: a.label, detail: a.detail })),
        confidence_reasons: decision.confidence.reasons,
        risk_engine: { decision: decision.riskDecision, reasons: decision.riskReasons },
        risk_gate: { decision: decision.gateDecision, reasons: decision.gateReasons },
        risk_reward: decision.riskReward,
        liquidity_score: decision.liquidityScore,
        setup_history: decision.stats,
        methodology: "methodology" in decision ? decision.methodology : { engine: "1.0 frozen" },
        indicators_snapshot: {
          ...snap,
          regime: { regime: regime.regime, confidence: regime.confidence, evidence: regime.evidence },
        },
        candles_available_at_decision: Math.min(i + 1, HISTORY_WINDOW),
        outcome_engine: { bars_available: forwardBars.length, same_bar_rule: "stop primeiro" },
        data_freshness: computeDecisionFreshness(timeframe, null, null, { source: "reconstructed" }),
      } as unknown as Json,
    });
  }

  const outputTable = isV2 ? REPLAY_V2_OUTPUT_TABLE : "candidate_outcomes";
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = isV2 ? rows.slice(i, i + 500).map((r) => ({ ...r, replay_version: REPLAY_V2 })) : rows.slice(i, i + 500);
    const { error } = await supabaseAdmin.from(outputTable as "candidate_outcomes").insert(chunk as never);
    if (error) throw new Error(error.message);
  }

  return { decisions: rows.length, skippedQuality };
}

export { ENGINE_VERSION };
