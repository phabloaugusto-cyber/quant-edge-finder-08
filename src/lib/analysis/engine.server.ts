// Orquestração do ciclo analítico sobre dados REAIS do banco.
// Fluxo: candles fechados → indicadores → regime → setups → estatística
// histórica → Opportunity Score → Protection Engine → Risk Engine →
// Risk Gate → registro imutável (signals / rejected_candidates).

import type { Json } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { computeDecisionFreshness } from "@/lib/analysis/freshness";
import { TIMEFRAME_MINUTES, type IngestTimeframe } from "@/lib/market-data/types";
import {
  INDICATOR_CALC_VERSION,
  INDICATOR_PARAMS,
  MIN_CANDLES,
  computeSnapshot,
  type Candle,
  type IndicatorSnapshot,
} from "./indicators";
import { REGIME_CALC_VERSION, classifyRegime, timeframeBias, type RegimeResult, type TimeframeBias } from "./regime";
import { SETUP_CALC_VERSION, SETUPS, detectSetups, evaluateSetupsHistory, type Direction, type SetupStats } from "./setups";
import { ENGINE_VERSION, SCORE_CALC_VERSION } from "./scoring";
import { type ConfidenceGrade, type ConfidenceRules } from "@/lib/decision";
import { freezeEngineVersion, loadFrozenEngineConfig } from "@/lib/engine-registry.server";
import { decideCandidate, type CandidateStatus as CoreCandidateStatus } from "./decision-core";

const DEFAULT_TIMEFRAMES: IngestTimeframe[] = ["15m", "1h", "1d"];
const BARS_PER_YEAR: Record<string, number> = { "5m": 252 * 80, "15m": 252 * 27, "1h": 252 * 7, "1d": 252 };
const HISTORY_LIMIT = 900;
const INDICATOR_PERSIST_BARS = 120;
const BENCHMARK_SYMBOL = "BOVA11";
const US_BENCHMARK_SYMBOL = "SPY";
export const US_ANALYSIS_MODE = "us_forward_validation";

export type CandidateStatus = CoreCandidateStatus;

export interface AnalysisCandidateResult {
  symbol: string;
  timeframe: string;
  status: CandidateStatus;
  setup: string | null;
  direction: Direction | "none";
  score: number | null;
  protection: number | null;
  confidence: ConfidenceGrade | null;
  sampleSize: number;
  stage: string | null;
  reasons: string[];
}

export interface AnalysisRunResult {
  runId: string | null;
  engineVersion: string;
  indicatorsComputed: number;
  regimesComputed: number;
  funnel: Record<string, number>;
  insufficientData: number;
  candidates: AnalysisCandidateResult[];
}

async function readSetting<T>(key: string, fallback: T): Promise<T> {
  const { data } = await supabaseAdmin.from("system_settings").select("value").eq("key", key).maybeSingle();
  return (data?.value as T | undefined) ?? fallback;
}

/** Remove o candle ainda em formação: só entram candles com fechamento já ocorrido. */
export function closedCandles(rows: Candle[], timeframe: string, now = Date.now()): Candle[] {
  const stepMs = (TIMEFRAME_MINUTES[timeframe as IngestTimeframe] ?? 60) * 60_000;
  return rows.filter((c) => new Date(c.ts).getTime() + stepMs <= now);
}

async function loadCandles(assetId: string, timeframe: string, closeTimestamp = false): Promise<Candle[]> {
  const { data } = await supabaseAdmin
    .from("candles")
    .select("ts, open, high, low, close, volume")
    .eq("asset_id", assetId)
    .eq("timeframe", timeframe as IngestTimeframe)
    .order("ts", { ascending: false })
    .limit(HISTORY_LIMIT);
  const rows = (data ?? []).map((c) => ({
    ts: c.ts,
    open: Number(c.open),
    high: Number(c.high),
    low: Number(c.low),
    close: Number(c.close),
    volume: Number(c.volume),
  }));
  rows.reverse();
  return closeTimestamp ? rows.filter((c) => Date.parse(c.ts) <= Date.now()) : closedCandles(rows, timeframe);
}

/** Snapshots dos últimos N candles, cada um usando somente o passado. */
function snapshotsTail(candles: Candle[], bars: number, barsPerYear: number): IndicatorSnapshot[] {
  const out: IndicatorSnapshot[] = [];
  const start = Math.max(MIN_CANDLES - 1, candles.length - bars);
  for (let i = start; i < candles.length; i++) {
    const snap = computeSnapshot(candles.slice(0, i + 1), barsPerYear);
    if (snap) out.push(snap);
  }
  return out;
}

interface SeriesContext {
  timeframe: string;
  candles: Candle[];
  snapshots: IndicatorSnapshot[];
  snap: IndicatorSnapshot | null;
  prev: IndicatorSnapshot | null;
  regime: RegimeResult | null;
  bias: { bias: TimeframeBias; detail: string };
}

export async function runAnalysis(options: { trigger?: string; symbols?: string[]; timeframes?: string[]; market?: "B3" | "US" } = {}): Promise<AnalysisRunResult> {
  // US = universo experimental SPY/QQQ (ativos inativos no ciclo B3). Mesmo
  // núcleo de decisão; muda apenas a seleção de dados e o rótulo do registro.
  const market = options.market ?? "B3";
  const isUs = market === "US";
  const trigger = options.trigger ?? "manual";
  const startedAt = new Date();

  const universe = isUs ? ["SPY", "QQQ"] : options.symbols?.length ? options.symbols : await readSetting<string[]>("data.ingestion_universe", []);
  const timeframes = (options.timeframes?.length ? options.timeframes : await readSetting<string[]>("data.timeframes", DEFAULT_TIMEFRAMES)) as string[];
  const weights = await readSetting<Record<string, number>>("score_weights", {});
  const protectionWeights = await readSetting<Record<string, number>>("protection_weights", {});
  const protectionThresholds = await readSetting<{ min_protection_score: number; warn_protection_score: number; max_adverse_factors: number }>("protection_thresholds", { min_protection_score: 55, warn_protection_score: 65, max_adverse_factors: 3 });
  const riskLimits = await readSetting<{ min_risk_reward: number; max_atr_pct: number; min_confidence: number; min_liquidity_score: number }>("risk_limits", { min_risk_reward: 1.8, max_atr_pct: 6, min_confidence: 50, min_liquidity_score: 40 });
  const bands = await readSetting<{ exceptional: number; strong: number; moderate: number; undefined: number }>("score_bands", { exceptional: 85, strong: 75, moderate: 65, undefined: 55 });
  const engineCfg = await readSetting<{ min_candles: number; min_score_to_signal: number }>("engine", { min_candles: 120, min_score_to_signal: 55 });
  const tradeDefaults = await readSetting<{ stop_atr_mult: number; target_atr_mult: number }>("trade_defaults", { stop_atr_mult: 1.5, target_atr_mult: 3 });
  const confidenceRules = await readSetting<ConfidenceRules | null>("confidence_rules", null);
  const frozen = isUs ? await loadFrozenEngineConfig("1.0") : null;
  if (isUs && !frozen) throw new Error("Configuração congelada do Engine 1.0 indisponível.");
  const decisionConfig = isUs ? {
    weights: (frozen?.["score_weights"] as typeof weights) ?? weights,
    protectionWeights: (frozen?.["protection_weights"] as typeof protectionWeights) ?? protectionWeights,
    protectionThresholds: (frozen?.["protection_thresholds"] as typeof protectionThresholds) ?? protectionThresholds,
    riskLimits: (frozen?.["risk_limits"] as typeof riskLimits) ?? riskLimits,
    bands: (frozen?.["score_bands"] as typeof bands) ?? bands,
    engineCfg: (frozen?.["engine"] as typeof engineCfg) ?? engineCfg,
    tradeDefaults: (frozen?.["trade_defaults"] as typeof tradeDefaults) ?? tradeDefaults,
    confidenceRules: (frozen?.["confidence_rules"] as typeof confidenceRules) ?? confidenceRules,
  } : { weights, protectionWeights, protectionThresholds, riskLimits, bands, engineCfg, tradeDefaults, confidenceRules };

  const paramsSnapshot = {
    engine_version: ENGINE_VERSION,
    indicator_version: INDICATOR_CALC_VERSION,
    regime_version: REGIME_CALC_VERSION,
    setup_version: SETUP_CALC_VERSION,
    score_version: SCORE_CALC_VERSION,
    indicator_params: INDICATOR_PARAMS,
    score_weights: weights,
    protection_weights: protectionWeights,
    protection_thresholds: protectionThresholds,
    risk_limits: riskLimits,
    score_bands: bands,
    trade_defaults: tradeDefaults,
    engine: engineCfg,
  };

  // Congela a configuração completa desta versão na primeira execução.
  // Se a versão já existe, nada é sobrescrito (Engine 1.0 é imutável).
  await freezeEngineVersion(ENGINE_VERSION, {
    ...paramsSnapshot,
    setups: SETUPS.map((s) => ({ code: s.code, name: s.name })),
    confidence_rules: confidenceRules,
    timeframes,
    universe,
  });

  const { data: strategyVersion } = await supabaseAdmin
    .from("strategy_versions")
    .select("id")
    .eq("is_active", true)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data: run } = await supabaseAdmin
    .from("analysis_runs")
    .insert({ started_at: startedAt.toISOString(), engine_version: ENGINE_VERSION, trigger, status: "running" })
    .select("id")
    .single();
  const runId = run?.id ?? null;

  const assetQuery = supabaseAdmin
    .from("assets")
    .select("id, symbol, name, market")
    .eq("market", market)
    .in("symbol", universe);
  const { data: assets } = isUs ? await assetQuery : await assetQuery.eq("is_active", true);

  const { data: setupRows } = await supabaseAdmin.from("setups").select("id, code, allowed_regimes, is_active, status");
  const setupsByCode = new Map((setupRows ?? []).map((s) => [s.code, s]));

  const nowIso = new Date().toISOString();
  const in24h = new Date(Date.now() + 24 * 3600_000).toISOString();
  const { data: eventRows } = await supabaseAdmin
    .from("economic_events")
    .select("title, scheduled_at, importance")
    .gte("scheduled_at", nowIso)
    .lte("scheduled_at", in24h)
    .eq("importance", "high");
  const { count: eventTotal } = await supabaseAdmin.from("economic_events").select("id", { count: "exact", head: true });
  const hasEventCalendar = (eventTotal ?? 0) > 0;

  const funnel = {
    combinations_analyzed: 0,
    technical_signals: 0,
    valid_setups: 0,
    statistical_edge: 0,
    regime_compatible: 0,
    risk_accepted: 0,
    high_confidence: 0,
    approved: 0,
  };
  let indicatorsComputed = 0;
  let regimesComputed = 0;
  let insufficientData = 0;
  const candidates: AnalysisCandidateResult[] = [];
  const indicatorRows: Record<string, unknown>[] = [];
  const regimeRows: Record<string, unknown>[] = [];

  // INSTRUMENTAÇÃO (não é filtro): estado de frescor das séries no monitor,
  // lido uma vez por execução para ser gravado junto do snapshot da decisão.
  const { data: statusRows } = await supabaseAdmin
    .from("asset_data_status")
    .select("asset_id, timeframe, is_stale, last_candle_ts, staleness_minutes");
  const staleByKey = new Map<string, boolean>();
  for (const r of statusRows ?? []) staleByKey.set(`${r.asset_id}|${r.timeframe}`, !!r.is_stale);
  const decisionRunAt = new Date().toISOString();

  // Contexto do índice de referência (mercado geral).
  const benchmark = (assets ?? []).find((a) => a.symbol === (isUs ? US_BENCHMARK_SYMBOL : BENCHMARK_SYMBOL));
  let marketBias: { bias: TimeframeBias; detail: string } | null = null;
  if (benchmark) {
    const bcandles = await loadCandles(benchmark.id, "1d", isUs);
    const bsnap = bcandles.length >= MIN_CANDLES ? computeSnapshot(bcandles, BARS_PER_YEAR["1d"]!) : null;
    marketBias = timeframeBias(bsnap);
  }

  for (const asset of assets ?? []) {
    const series = new Map<string, SeriesContext>();

    for (const timeframe of timeframes) {
      const candles = await loadCandles(asset.id, timeframe, isUs);
      const barsPerYear = BARS_PER_YEAR[timeframe] ?? 252;
      const snapshots = candles.length >= MIN_CANDLES ? snapshotsTail(candles, INDICATOR_PERSIST_BARS, barsPerYear) : [];
      const snap = snapshots[snapshots.length - 1] ?? null;
      const prev = snapshots[snapshots.length - 2] ?? null;
      const regime = snap ? classifyRegime(snap) : null;

      for (const s of snapshots) {
        indicatorRows.push({
          asset_id: asset.id,
          timeframe,
          ts: s.ts,
          values: s as unknown as Json,
          params: { ...INDICATOR_PARAMS, bars_per_year: barsPerYear } as unknown as Json,
          calc_version: INDICATOR_CALC_VERSION,
          computed_at: new Date().toISOString(),
        });
      }
      if (snap && regime && !regime.insufficientData) {
        regimeRows.push({
          asset_id: asset.id,
          scope: "asset",
          timeframe,
          ts: snap.ts,
          regime: regime.regime,
          confidence: regime.confidence,
          details: { evidence: regime.evidence, calc_version: REGIME_CALC_VERSION, thresholds_source: "code" } as unknown as Json,
        });
      }

      series.set(timeframe, { timeframe, candles, snapshots, snap, prev, regime, bias: timeframeBias(snap) });
    }

    for (const timeframe of timeframes) {
      const ctx = series.get(timeframe)!;
      funnel.combinations_analyzed += 1;

      const minCandles = Math.max(MIN_CANDLES, Number(decisionConfig.engineCfg.min_candles ?? MIN_CANDLES) / 2);
      if (!ctx.snap || ctx.candles.length < minCandles) {
        insufficientData += 1;
        candidates.push({
          symbol: asset.symbol,
          timeframe,
          status: "DADOS INSUFICIENTES",
          setup: null,
          direction: "none",
          score: null,
          protection: null,
          confidence: null,
          sampleSize: 0,
          stage: "data",
          reasons: [`Apenas ${ctx.candles.length} candles fechados; mínimo de ${Math.round(minCandles)} para calcular todos os indicadores.`],
        });
        continue;
      }

      const snap = ctx.snap;
      const matches = detectSetups(snap, ctx.prev, (setupRows ?? []).filter((s) => s.is_active).map((s) => s.code));
      if (matches.length === 0) continue;
      funnel.technical_signals += 1;

      // Estatística histórica real do ativo/timeframe (sem usar o presente).
      const horizon = timeframe === "1d" ? 10 : 20;
      const history = evaluateSetupsHistory(ctx.candles, {
        stopAtrMult: Number(decisionConfig.tradeDefaults.stop_atr_mult ?? 1.5),
        targetAtrMult: Number(decisionConfig.tradeDefaults.target_atr_mult ?? 3),
        horizonBars: horizon,
        maxEntryIndex: ctx.candles.length - horizon - 1,
      });

      // Decisão do Engine 1.0 (núcleo compartilhado com o replay histórico).
      const decision = decideCandidate({
        snap,
        prev: ctx.prev,
        regime: ctx.regime!,
        activeSetupCodes: (setupRows ?? []).filter((s) => s.is_active).map((s) => s.code),
        allowedRegimes: (code) => ((setupsByCode.get(code)?.allowed_regimes ?? []) as string[]),
        setupStats: (code, dir) => history.find((h) => h.setupCode === code && h.direction === dir) ?? null,
        multiTimeframe: timeframes.filter((t) => t !== timeframe).map((t) => ({ timeframe: t, ...series.get(t)!.bias })),
        marketBias,
        upcomingEvents: eventRows ?? [],
        hasEventCalendar,
        config: decisionConfig,
      });
      if (!decision) continue;

      funnel.technical_signals += decision.funnel.technical_signals;
      funnel.valid_setups += decision.funnel.valid_setups;
      funnel.statistical_edge += decision.funnel.statistical_edge;
      funnel.regime_compatible += decision.funnel.regime_compatible;
      funnel.risk_accepted += decision.funnel.risk_accepted;
      funnel.high_confidence += decision.funnel.high_confidence;
      funnel.approved += decision.funnel.approved;

      const { match, stats, score, protection, verdict, gateDecision, riskDecision, riskReasons, gateReasons, reasons, stage, classification, stopPrice, targetPrice, stopDistance, targetDistance, riskReward, liquidityScore, direction } = decision;
      const conf = { grade: decision.confidence.grade, reasons: decision.confidence.reasons };
      const confidenceValue = decision.confidence.value;
      const setupRow = setupsByCode.get(match.code) ?? null;

      const indicatorsSnapshot = {
        ...snap,
        regime: ctx.regime ? { regime: ctx.regime.regime, confidence: ctx.regime.confidence, evidence: ctx.regime.evidence } : null,
        multi_timeframe: timeframes.map((t) => ({ timeframe: t, ...series.get(t)!.bias })),
        market_bias: marketBias,
        setup_history: stats,
        protection_notes: protection.notes,
        missing_components: [...snap.missing, ...score.missing],
        // Frescor do dado no instante EXATO da decisão. Instrumentação pura:
        // nenhum score, gate ou filtro consulta este campo.
        data_freshness: computeDecisionFreshness(timeframe, snap.ts, decisionRunAt, {
          seriesMarkedStale: staleByKey.get(`${asset.id}|${timeframe}`) ?? null,
          source: "live",
        }),
      };



      const explanation = {
        setup: { code: match.code, name: match.name, reason: match.reason },
        favorable: decision.explanationFavorable,
        adverse: protection.adverse.map((a) => ({ label: a.label, detail: a.detail })),
        confidence_reasons: conf.reasons,
        risk_engine: { decision: riskDecision, reasons: riskReasons },
        risk_gate: { decision: gateDecision, reasons: gateReasons },
        verdict,
        verdict_reason: reasons.join(" · ") || "Todos os filtros aprovados.",
      };

      // --- Registro imutável ---
      const generatedAt = snap.ts; // timestamp do candle fechado que gerou a decisão
      const commonRow = {
        asset_id: asset.id,
        setup_id: setupRow?.id ?? null,
        engine_version: ENGINE_VERSION,
        timeframe: timeframe as IngestTimeframe,
        generated_at: generatedAt,
        price: snap.close,
        direction,
        opportunity_score: score.score,
        protection_score: protection.score,
        confidence_grade: conf.grade,
        sample_size: stats?.trades ?? 0,
        regime: ctx.regime && !ctx.regime.insufficientData ? ctx.regime.regime : null,
        stop_price: stopPrice,
        target_price: targetPrice,
        risk_reward: riskReward,
        analysis_mode: isUs ? US_ANALYSIS_MODE : "forward_validation",
      };

      if (verdict === "REJEITADO" || verdict === "DADOS INSUFICIENTES") {
        await supabaseAdmin.from("rejected_candidates").upsert(
          {
            ...commonRow,
            analysis_run_id: runId,
            rejected_stage: stage ?? "risk_gate",
            rejection_reasons: reasons,
            indicators_snapshot: indicatorsSnapshot as unknown as NonNullable<Json>,
            params_snapshot: paramsSnapshot as unknown as NonNullable<Json>,
          },
          { onConflict: "asset_id,timeframe,generated_at,engine_version", ignoreDuplicates: true },
        );
      } else {
        const { data: signal } = await supabaseAdmin
          .from("signals")
          .upsert(
            {
              asset_id: asset.id,
              setup_id: setupRow?.id ?? null,
              engine_version: ENGINE_VERSION,
              strategy_version_id: strategyVersion?.id ?? null,
              analysis_run_id: runId,
              analysis_mode: isUs ? US_ANALYSIS_MODE : "forward_validation",
              timeframe: timeframe as IngestTimeframe,
              generated_at: generatedAt,
              price: snap.close,
              direction,
              score: score.score,
              confidence: confidenceValue,
              classification,
              regime: commonRow.regime,
              stop_price: stopPrice,
              target_price: targetPrice,
              risk_reward: riskReward,
              estimated_probability: stats?.winRate ?? null,
              expected_value: stats?.expectancyR ?? null,
              risk_engine_decision: riskDecision,
              risk_gate_decision: gateDecision,
              gate_reasons: [...gateReasons, ...reasons],
              explanation: explanation as unknown as NonNullable<Json>,
              indicators_snapshot: indicatorsSnapshot as unknown as NonNullable<Json>,
              params_snapshot: paramsSnapshot as unknown as NonNullable<Json>,
              protection_score: protection.score,
              confidence_grade: conf.grade,
              verdict,
              sample_size: stats?.trades ?? 0,
            },
            { onConflict: "asset_id,timeframe,generated_at,engine_version", ignoreDuplicates: true },
          )
          .select("id")
          .maybeSingle();

        if (signal?.id) {
          await supabaseAdmin.from("signal_scores").insert(
            score.subScores
              .filter((s) => s.score !== null)
              .map((s) => ({ signal_id: signal.id, factor: s.factor, score: s.score!, weight: s.weight })),
          );
          await supabaseAdmin.from("signal_factors").insert([
            ...explanation.favorable.map((f) => ({ signal_id: signal.id, kind: "positive", label: String(f.label), detail: f.detail })),
            ...explanation.adverse.map((f) => ({ signal_id: signal.id, kind: "negative", label: f.label, detail: f.detail })),
          ]);
          await supabaseAdmin.from("risk_analysis").insert({
            signal_id: signal.id,
            atr: snap.atr14,
            volatility: snap.volatility_annual_pct,
            stop_distance_pct: snap.close > 0 ? (stopDistance / snap.close) * 100 : null,
            target_distance_pct: snap.close > 0 ? (targetDistance / snap.close) * 100 : null,
            risk_reward: riskReward,
            liquidity_score: liquidityScore,
            decision: riskDecision,
            reasons: riskReasons,
            details: { protection: protection.adverse, notes: protection.notes } as unknown as NonNullable<Json>,
          });

        }

        // Paper trade automático: todo candidato aprovado pelo Risk Gate abre
        // uma simulação com as MESMAS condições registradas na decisão
        // (preço/stop/alvo do candle que gerou o sinal). Nenhuma informação
        // posterior à decisão é utilizada. Não altera regra alguma do Engine.
        //
        // O sinal pode já existir (upsert com ignoreDuplicates devolve null em
        // reprocessamentos). Nesse caso resolvemos o id existente para que uma
        // falha anterior de automação seja corrigida de forma idempotente,
        // sempre preservando timestamp e preços originais da decisão.
        // Paper trades legados pertencem só à B3; o US usa sua própria simulação.
        if (gateDecision === "approved" && !isUs) {
          let signalId = signal?.id ?? null;
          if (!signalId) {
            const { data: existing } = await supabaseAdmin
              .from("signals")
              .select("id")
              .eq("asset_id", asset.id)
              .eq("timeframe", timeframe as "5m" | "15m" | "1h" | "4h" | "1d")
              .eq("generated_at", generatedAt)
              .eq("engine_version", ENGINE_VERSION)
              .maybeSingle();
            signalId = existing?.id ?? null;
          }
          if (signalId) {
            const { count } = await supabaseAdmin
              .from("paper_trades")
              .select("id", { count: "exact", head: true })
              .eq("signal_id", signalId);
            // EPISÓDIO DE OPORTUNIDADE: enquanto houver paper trade aberto do
            // mesmo ativo + timeframe + direção + setup, o novo sinal é apenas
            // reforço da MESMA oportunidade — o sinal é registrado normalmente,
            // mas não abre uma segunda simulação. Nenhuma decisão do Engine
            // 1.0 é alterada por isso.
            const { count: openSameEpisode } = await supabaseAdmin
              .from("paper_trades")
              .select("id, signals!inner(timeframe, setup_id, direction)", {
                count: "exact",
                head: true,
              })
              .eq("status", "open")
              .eq("asset_id", asset.id)
              .eq("direction", direction)
              .eq("signals.timeframe", timeframe as "5m" | "15m" | "1h" | "4h" | "1d")
              .eq("signals.setup_id", setupRow?.id ?? "");

            if (!count && !openSameEpisode) {
              const late = !signal?.id;
              await supabaseAdmin.from("paper_trades").insert({
                signal_id: signalId,
                asset_id: asset.id,
                direction,
                status: "open",
                opened_at: generatedAt,
                entry_price: snap.close,
                stop_price: stopPrice,
                target_price: targetPrice,
                quantity: 1,
                risk_amount: stopDistance,
                notes: late
                  ? `Aberto por reprocessamento em ${new Date().toISOString()} após falha da automação. Condições originais da decisão preservadas (entrada/stop/alvo do candle ${generatedAt}). Engine ${ENGINE_VERSION} (${timeframe}).`
                  : `Aberto automaticamente pelo Engine ${ENGINE_VERSION} (${timeframe}).`,
              });
            }
          }
        }
      }

      candidates.push({
        symbol: asset.symbol,
        timeframe,
        status: verdict,
        setup: match.code,
        direction,
        score: score.score,
        protection: protection.score,
        confidence: conf.grade,
        sampleSize: stats?.trades ?? 0,
        stage,
        reasons,
      });
    }
  }

  // Persistência em lote (candles fechados nunca mudam → duplicatas ignoradas).
  for (let i = 0; i < indicatorRows.length; i += 500) {
    const chunk = indicatorRows.slice(i, i + 500);
    const { error } = await supabaseAdmin
      .from("indicators")
      .upsert(chunk as never, { onConflict: "asset_id,timeframe,ts,calc_version", ignoreDuplicates: true });
    if (!error) indicatorsComputed += chunk.length;
  }
  if (regimeRows.length > 0) {
    const { error } = await supabaseAdmin
      .from("market_regimes")
      .upsert(regimeRows as never, { onConflict: "asset_id,scope,timeframe,ts", ignoreDuplicates: true });
    if (!error) regimesComputed = regimeRows.length;
  }

  if (runId) {
    await supabaseAdmin
      .from("analysis_runs")
      .update({
        finished_at: new Date().toISOString(),
        status: "success",
        ...funnel,
        details: { candidates, insufficient_data: insufficientData, params: paramsSnapshot, market } as unknown as NonNullable<Json>,
      })
      .eq("id", runId);
  }

  await supabaseAdmin.from("system_logs").insert({
    level: "info",
    source: "analysis_engine",
    message: `Ciclo analítico ${ENGINE_VERSION} concluído: ${funnel.approved} aprovados de ${funnel.combinations_analyzed} combinações`,
    context: { funnel, insufficientData } as unknown as NonNullable<Json>,
    duration_ms: Date.now() - startedAt.getTime(),
  });

  return { runId, engineVersion: ENGINE_VERSION, indicatorsComputed, regimesComputed, funnel, insufficientData, candidates };
}
