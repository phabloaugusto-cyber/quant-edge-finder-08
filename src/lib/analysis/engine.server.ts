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
import { ENGINE_VERSION, SCORE_CALC_VERSION, computeOpportunityScore, computeProtectionScore } from "./scoring";
import { gradeConfidence, type ConfidenceGrade, type ConfidenceRules } from "@/lib/decision";
import { freezeEngineVersion } from "@/lib/engine-registry.server";

const DEFAULT_TIMEFRAMES: IngestTimeframe[] = ["15m", "1h", "1d"];
const BARS_PER_YEAR: Record<string, number> = { "5m": 252 * 80, "15m": 252 * 27, "1h": 252 * 7, "1d": 252 };
const HISTORY_LIMIT = 900;
const INDICATOR_PERSIST_BARS = 120;
const BENCHMARK_SYMBOL = "BOVA11";

export type CandidateStatus = "APROVADO" | "APROVADO COM RESSALVAS" | "OBSERVAR" | "REJEITADO" | "DADOS INSUFICIENTES";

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

async function loadCandles(assetId: string, timeframe: string): Promise<Candle[]> {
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
  return closedCandles(rows, timeframe);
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

export async function runAnalysis(options: { trigger?: string; symbols?: string[]; timeframes?: string[] } = {}): Promise<AnalysisRunResult> {
  const trigger = options.trigger ?? "manual";
  const startedAt = new Date();

  const universe = options.symbols?.length ? options.symbols : await readSetting<string[]>("data.ingestion_universe", []);
  const timeframes = (options.timeframes?.length ? options.timeframes : await readSetting<string[]>("data.timeframes", DEFAULT_TIMEFRAMES)) as string[];
  const weights = await readSetting<Record<string, number>>("score_weights", {});
  const protectionWeights = await readSetting<Record<string, number>>("protection_weights", {});
  const protectionThresholds = await readSetting<{ min_protection_score: number; warn_protection_score: number; max_adverse_factors: number }>("protection_thresholds", { min_protection_score: 55, warn_protection_score: 65, max_adverse_factors: 3 });
  const riskLimits = await readSetting<{ min_risk_reward: number; max_atr_pct: number; min_confidence: number; min_liquidity_score: number }>("risk_limits", { min_risk_reward: 1.8, max_atr_pct: 6, min_confidence: 50, min_liquidity_score: 40 });
  const bands = await readSetting<{ exceptional: number; strong: number; moderate: number; undefined: number }>("score_bands", { exceptional: 85, strong: 75, moderate: 65, undefined: 55 });
  const engineCfg = await readSetting<{ min_candles: number; min_score_to_signal: number }>("engine", { min_candles: 120, min_score_to_signal: 55 });
  const tradeDefaults = await readSetting<{ stop_atr_mult: number; target_atr_mult: number }>("trade_defaults", { stop_atr_mult: 1.5, target_atr_mult: 3 });
  const confidenceRules = await readSetting<ConfidenceRules | null>("confidence_rules", null);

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

  const { data: assets } = await supabaseAdmin
    .from("assets")
    .select("id, symbol, name, market")
    .eq("is_active", true)
    .in("symbol", universe);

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
  const benchmark = (assets ?? []).find((a) => a.symbol === BENCHMARK_SYMBOL);
  let marketBias: { bias: TimeframeBias; detail: string } | null = null;
  if (benchmark) {
    const bcandles = await loadCandles(benchmark.id, "1d");
    const bsnap = bcandles.length >= MIN_CANDLES ? computeSnapshot(bcandles, BARS_PER_YEAR["1d"]!) : null;
    marketBias = timeframeBias(bsnap);
  }

  for (const asset of assets ?? []) {
    const series = new Map<string, SeriesContext>();

    for (const timeframe of timeframes) {
      const candles = await loadCandles(asset.id, timeframe);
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

      const minCandles = Math.max(MIN_CANDLES, Number(engineCfg.min_candles ?? MIN_CANDLES) / 2);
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
        stopAtrMult: Number(tradeDefaults.stop_atr_mult ?? 1.5),
        targetAtrMult: Number(tradeDefaults.target_atr_mult ?? 3),
        horizonBars: horizon,
        maxEntryIndex: ctx.candles.length - horizon - 1,
      });

      // Melhor candidato do timeframe: maior score.
      let best: {
        match: (typeof matches)[number];
        stats: SetupStats | null;
        score: ReturnType<typeof computeOpportunityScore>;
      } | null = null;

      for (const match of matches) {
        const stats = history.find((h) => h.setupCode === match.code && h.direction === match.direction) ?? null;
        const mtf = timeframes
          .filter((t) => t !== timeframe)
          .map((t) => ({ timeframe: t, ...series.get(t)!.bias }));
        const score = computeOpportunityScore({
          snap,
          direction: match.direction,
          regime: ctx.regime!,
          setupStats: stats,
          multiTimeframe: mtf,
          marketBias,
          weights,
        });
        if (!best || score.score > best.score.score) best = { match, stats, score };
      }
      if (!best) continue;
      funnel.valid_setups += 1;

      const { match, stats, score } = best;
      const direction = match.direction;
      const setupRow = setupsByCode.get(match.code) ?? null;
      const reasons: string[] = [];
      let stage: string | null = null;

      // --- Camada estatística ---
      const hasEdge = stats !== null && stats.trades >= 10 && (stats.expectancyR ?? -1) > 0;
      if (hasEdge) funnel.statistical_edge += 1;
      else {
        stage = stats && stats.trades > 0 ? "statistical" : "data";
        reasons.push(stats ? `Histórico do setup neste ativo: N=${stats.trades}, expectancy ${stats.expectancyR?.toFixed(2) ?? "—"}R.` : "Sem ocorrências históricas comparáveis deste setup neste ativo/timeframe.");
      }

      // --- Compatibilidade de regime ---
      const allowed = (setupRow?.allowed_regimes ?? []) as string[];
      const regimeOk = ctx.regime !== null && !ctx.regime.insufficientData && (allowed.length === 0 || allowed.includes(ctx.regime.regime));
      if (stage === null) {
        if (regimeOk) funnel.regime_compatible += 1;
        else {
          stage = "regime";
          reasons.push(`Regime atual (${ctx.regime?.regime ?? "indefinido"}) fora dos regimes permitidos para o setup ${match.code}.`);
        }
      }

      // --- Protection Engine ---
      const protection = computeProtectionScore({
        snap,
        direction,
        regime: ctx.regime!,
        divergence: score.divergence,
        marketBias,
        setupStats: stats,
        weights: protectionWeights,
        upcomingEvents: eventRows ?? [],
        hasEventCalendar,
      });

      // --- Risk Engine ---
      const atrValue = snap.atr14 ?? 0;
      const stopDistance = atrValue * Number(tradeDefaults.stop_atr_mult ?? 1.5);
      const targetDistance = atrValue * Number(tradeDefaults.target_atr_mult ?? 3);
      const stopPrice = direction === "long" ? snap.close - stopDistance : snap.close + stopDistance;
      const targetPrice = direction === "long" ? snap.close + targetDistance : snap.close - targetDistance;
      const riskReward = stopDistance > 0 ? targetDistance / stopDistance : null;
      const liquidityScore = snap.volume_avg20 !== null ? Math.min(100, Math.log10(Math.max(1, snap.volume_avg20 * snap.close)) * 12) : null;

      const riskReasons: string[] = [];
      if (riskReward === null || riskReward < Number(riskLimits.min_risk_reward ?? 1.8)) riskReasons.push(`Relação risco/retorno de ${riskReward?.toFixed(2) ?? "—"} abaixo do mínimo (${riskLimits.min_risk_reward}).`);
      if (snap.atr_pct !== null && snap.atr_pct > Number(riskLimits.max_atr_pct ?? 6)) riskReasons.push(`Volatilidade (ATR ${snap.atr_pct.toFixed(2)}%) acima do limite de ${riskLimits.max_atr_pct}%.`);
      if (liquidityScore !== null && liquidityScore < Number(riskLimits.min_liquidity_score ?? 40)) riskReasons.push(`Liquidez estimada (${liquidityScore.toFixed(0)}) abaixo do mínimo.`);
      if (liquidityScore === null) riskReasons.push("Liquidez não avaliada: média de volume indisponível.");
      const riskDecision: "approved" | "blocked" | "review" = riskReasons.length === 0 ? "approved" : "blocked";
      if (stage === null) {
        if (riskDecision === "approved") funnel.risk_accepted += 1;
        else {
          stage = "risk_engine";
          reasons.push(...riskReasons);
        }
      }

      // --- Confiança ---
      const conf = gradeConfidence({
        sampleSize: stats?.trades ?? 0,
        modelDivergence: score.divergence,
        oosRatio: null,
        ...(confidenceRules ? { rules: confidenceRules } : {}),
      });
      const confidenceValue = { "A+": 95, A: 88, "B+": 78, B: 68, C: 52, D: 35 }[conf.grade];
      if (stage === null) {
        if (confidenceValue >= Number(riskLimits.min_confidence ?? 50)) funnel.high_confidence += 1;
        else {
          stage = "confidence";
          reasons.push(...conf.reasons);
        }
      }

      // --- Risk Gate (barreira final) ---
      const gateReasons: string[] = [];
      if (score.score < Number(engineCfg.min_score_to_signal ?? 55)) gateReasons.push(`Opportunity Score ${score.score.toFixed(0)} abaixo do mínimo (${engineCfg.min_score_to_signal}).`);
      if (protection.score < Number(protectionThresholds.min_protection_score ?? 55)) gateReasons.push(`Protection Score ${protection.score.toFixed(0)} abaixo do mínimo (${protectionThresholds.min_protection_score}).`);
      if (protection.adverse.length > Number(protectionThresholds.max_adverse_factors ?? 3)) gateReasons.push(`${protection.adverse.length} fatores contrários identificados.`);
      if (score.missing.length > 0) gateReasons.push(`Componentes sem dados: ${score.missing.join(", ")}.`);

      let verdict: CandidateStatus;
      let gateDecision: "approved" | "blocked" | "review";
      if (stage !== null) {
        verdict = stage === "data" ? "DADOS INSUFICIENTES" : "REJEITADO";
        gateDecision = "blocked";
      } else if (gateReasons.length > 0) {
        const onlySoft = gateReasons.every((r) => r.startsWith("Protection Score") || r.startsWith("Componentes"));
        verdict = onlySoft ? "OBSERVAR" : "REJEITADO";
        gateDecision = onlySoft ? "review" : "blocked";
        stage = "risk_gate";
        reasons.push(...gateReasons);
      } else if (score.score >= Number(bands.strong ?? 75) && protection.score >= Number(protectionThresholds.warn_protection_score ?? 65)) {
        verdict = "APROVADO";
        gateDecision = "approved";
        funnel.approved += 1;
      } else {
        verdict = "APROVADO COM RESSALVAS";
        gateDecision = "approved";
        funnel.approved += 1;
        reasons.push(...protection.adverse.map((a) => `${a.label}: ${a.detail}`));
      }

      const classification =
        score.score >= Number(bands.exceptional ?? 85)
          ? "OPORTUNIDADE EXCEPCIONAL"
          : score.score >= Number(bands.strong ?? 75)
            ? "OPORTUNIDADE FORTE"
            : score.score >= Number(bands.moderate ?? 65)
              ? "OPORTUNIDADE MODERADA / OBSERVAR"
              : score.score >= Number(bands.undefined ?? 55)
                ? "INDEFINIDO"
                : "NÃO OPERAR";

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
        favorable: [
          ...score.subScores.filter((s) => (s.score ?? 0) >= 65).map((s) => ({ label: s.factor, detail: s.detail })),
          ...protection.favorable,
        ],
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
        analysis_mode: "forward_validation" as const,
      };

      if (verdict === "REJEITADO" || verdict === "DADOS INSUFICIENTES") {
        await supabaseAdmin.from("rejected_candidates").upsert(
          {
            ...commonRow,
            analysis_run_id: runId,
            rejected_stage: stage ?? "risk_gate",
            rejection_reasons: reasons,
            indicators_snapshot: indicatorsSnapshot as unknown as Json,
            params_snapshot: paramsSnapshot as unknown as Json,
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
              analysis_mode: "forward_validation",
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
              explanation: explanation as unknown as Json,
              indicators_snapshot: indicatorsSnapshot as unknown as Json,
              params_snapshot: paramsSnapshot as unknown as Json,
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
            details: { protection: protection.adverse, notes: protection.notes } as unknown as Json,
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
        if (gateDecision === "approved") {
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
        details: { candidates, insufficient_data: insufficientData, params: paramsSnapshot } as unknown as Json,
      })
      .eq("id", runId);
  }

  await supabaseAdmin.from("system_logs").insert({
    level: "info",
    source: "analysis_engine",
    message: `Ciclo analítico ${ENGINE_VERSION} concluído: ${funnel.approved} aprovados de ${funnel.combinations_analyzed} combinações`,
    context: { funnel, insufficientData } as unknown as Json,
    duration_ms: Date.now() - startedAt.getTime(),
  });

  return { runId, engineVersion: ENGINE_VERSION, indicatorsComputed, regimesComputed, funnel, insufficientData, candidates };
}
