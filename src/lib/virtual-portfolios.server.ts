import type { Json } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { isB3DayTradeEntryTime } from "@/lib/virtual-daytrade.server";
import { B3_COST_RATE, approvedC } from "@/lib/simulation-policy";

const CAPITAL = 100;
const COST_RATE = B3_COST_RATE;
const BAR_MS = 15 * 60_000;
const MAX_QUOTE_AGE_MS = 30 * 60_000;
const TIMEFRAME_MS: Record<Candidate["timeframe"], number> = {
  "1m": 60_000, "5m": 5 * 60_000, "15m": BAR_MS,
  "1h": 60 * 60_000, "4h": 4 * 60 * 60_000, "1d": 24 * 60 * 60_000,
};
const CONFIDENCE: Record<string, number> = { "A+": 95, A: 88, "B+": 78, B: 68, C: 52, D: 35 };

type Candidate = {
  id: string;
  sourceType: "signal" | "rejected";
  analysisRunId: string | null;
  assetId: string;
  setupId: string | null;
  engineVersion: string;
  timeframe: "1m" | "5m" | "15m" | "1h" | "4h" | "1d";
  direction: "long" | "short" | "none";
  decisionStatus: string;
  generatedAt: string;
  entryPrice: number;
  stopPrice: number | null;
  targetPrice: number | null;
  opportunityScore: number | null;
  protectionScore: number | null;
  confidenceGrade: string | null;
  sampleSize: number;
  riskReward: number | null;
};

function finite(value: unknown): number | null {
  const parsed = Number(value);
  return value === null || value === undefined || !Number.isFinite(parsed) ? null : parsed;
}

function transparentScore(candidate: Candidate) {
  const opportunity = candidate.opportunityScore ?? 0;
  const protection = candidate.protectionScore ?? 0;
  const confidence = candidate.confidenceGrade ? (CONFIDENCE[candidate.confidenceGrade] ?? 0) : 0;
  const sample = Math.min(100, Math.max(0, candidate.sampleSize / 150 * 100));
  const confidenceAndSample = (confidence + sample) / 2;
  const riskReward = Math.min(100, Math.max(0, (candidate.riskReward ?? 0) / 3 * 100));
  const total = opportunity * 0.4 + protection * 0.25 + confidenceAndSample * 0.2 + riskReward * 0.15;
  return {
    total: Number(total.toFixed(4)),
    details: {
      version: "transparent-ranking-v1",
      weights: { opportunity: 0.4, protection: 0.25, confidence_and_sample: 0.2, risk_reward: 0.15 },
      normalized: { opportunity, protection, confidence, sample, confidence_and_sample: confidenceAndSample, risk_reward: riskReward },
      missing_values_score_zero: true,
      uses_future_outcomes: false,
    },
  };
}

function candidateOrder(score: (candidate: Candidate) => number) {
  return (a: Candidate, b: Candidate) =>
    score(b) - score(a)
    || b.generatedAt.localeCompare(a.generatedAt)
    || b.id.localeCompare(a.id);
}

async function candidatesFromRun(runId: string): Promise<Candidate[]> {
  const [{ data: signals, error: signalsError }, { data: rejected, error: rejectedError }] = await Promise.all([
    supabaseAdmin
      .from("signals")
      .select("id, analysis_run_id, asset_id, setup_id, engine_version, timeframe, direction, verdict, generated_at, price, stop_price, target_price, score, protection_score, confidence_grade, sample_size, risk_reward")
      .eq("analysis_run_id", runId),
    supabaseAdmin
      .from("rejected_candidates")
      .select("id, analysis_run_id, asset_id, setup_id, engine_version, timeframe, direction, rejected_stage, generated_at, price, stop_price, target_price, opportunity_score, protection_score, confidence_grade, sample_size, risk_reward")
      .eq("analysis_run_id", runId),
  ]);
  if (signalsError) throw new Error(signalsError.message);
  if (rejectedError) throw new Error(rejectedError.message);

  const direct = [
    ...(signals ?? []).map((row) => ({
      id: row.id,
      sourceType: "signal" as const,
      analysisRunId: row.analysis_run_id,
      assetId: row.asset_id,
      setupId: row.setup_id,
      engineVersion: row.engine_version,
      timeframe: row.timeframe,
      direction: row.direction,
      decisionStatus: row.verdict ?? "SINAL",
      generatedAt: row.generated_at,
      entryPrice: Number(row.price),
      stopPrice: finite(row.stop_price),
      targetPrice: finite(row.target_price),
      opportunityScore: finite(row.score),
      protectionScore: finite(row.protection_score),
      confidenceGrade: row.confidence_grade,
      sampleSize: row.sample_size ?? 0,
      riskReward: finite(row.risk_reward),
    })),
    ...(rejected ?? []).map((row) => ({
      id: row.id,
      sourceType: "rejected" as const,
      analysisRunId: row.analysis_run_id,
      assetId: row.asset_id,
      setupId: row.setup_id,
      engineVersion: row.engine_version,
      timeframe: row.timeframe,
      direction: row.direction,
      decisionStatus: row.rejected_stage === "data" ? "DADOS INSUFICIENTES" : "REJEITADO",
      generatedAt: row.generated_at,
      entryPrice: Number(row.price),
      stopPrice: finite(row.stop_price),
      targetPrice: finite(row.target_price),
      opportunityScore: finite(row.opportunity_score),
      protectionScore: finite(row.protection_score),
      confidenceGrade: row.confidence_grade,
      sampleSize: row.sample_size ?? 0,
      riskReward: finite(row.risk_reward),
    })),
  ].filter((candidate) =>
    (candidate.direction === "long" || candidate.direction === "short")
    && candidate.entryPrice > 0
    && candidate.stopPrice !== null
    && candidate.targetPrice !== null,
  );
  if (direct.length > 0) return direct;

  // O Engine preserva decisões imutáveis e ignora duplicatas do mesmo candle.
  // Quando um novo ciclo reencontra exatamente a mesma decisão, ela continua
  // elegível prospectivamente, mas mantém o analysis_run_id original. Usamos o
  // resumo causal do ciclo atual para resolver esse registro sem regravá-lo.
  const { data: run, error: runError } = await supabaseAdmin
    .from("analysis_runs")
    .select("details")
    .eq("id", runId)
    .maybeSingle();
  if (runError) throw new Error(runError.message);
  const details = run?.details && typeof run.details === "object" && !Array.isArray(run.details)
    ? run.details as Record<string, Json | undefined>
    : {};
  const summaries = Array.isArray(details["candidates"])
    ? details["candidates"].filter((item): item is Record<string, Json | undefined> => Boolean(item && typeof item === "object" && !Array.isArray(item)))
    : [];
  if (summaries.length === 0) return [];

  const symbols = [...new Set(summaries.map((item) => String(item["symbol"] ?? "")).filter(Boolean))];
  const { data: assets, error: assetsError } = await supabaseAdmin.from("assets").select("id, symbol").in("symbol", symbols);
  if (assetsError) throw new Error(assetsError.message);
  const assetBySymbol = new Map((assets ?? []).map((asset) => [asset.symbol, asset.id]));
  const resolved: Candidate[] = [];

  for (const summary of summaries) {
    const assetId = assetBySymbol.get(String(summary["symbol"] ?? ""));
    const timeframe = String(summary["timeframe"] ?? "") as Candidate["timeframe"];
    const status = String(summary["status"] ?? "");
    if (!assetId || !["5m", "15m", "1h", "4h", "1d"].includes(timeframe)) continue;
    const rejectedSource = status === "REJEITADO" || status === "DADOS INSUFICIENTES";
    if (rejectedSource) {
      const { data: row, error: rowError } = await supabaseAdmin
        .from("rejected_candidates")
        .select("id, analysis_run_id, asset_id, setup_id, engine_version, timeframe, direction, rejected_stage, generated_at, price, stop_price, target_price, opportunity_score, protection_score, confidence_grade, sample_size, risk_reward")
        .eq("asset_id", assetId)
        .eq("timeframe", timeframe)
        .eq("engine_version", "1.0")
        .eq("opportunity_score", Number(summary["score"] ?? 0))
        .order("generated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (rowError) throw new Error(rowError.message);
      if (row) resolved.push({
        id: row.id, sourceType: "rejected", analysisRunId: runId, assetId: row.asset_id,
        setupId: row.setup_id, engineVersion: row.engine_version, timeframe: row.timeframe,
        direction: row.direction, decisionStatus: status, generatedAt: row.generated_at,
        entryPrice: Number(row.price), stopPrice: finite(row.stop_price), targetPrice: finite(row.target_price),
        opportunityScore: finite(row.opportunity_score), protectionScore: finite(row.protection_score),
        confidenceGrade: row.confidence_grade, sampleSize: row.sample_size ?? 0, riskReward: finite(row.risk_reward),
      });
    } else {
      const { data: row, error: rowError } = await supabaseAdmin
        .from("signals")
        .select("id, analysis_run_id, asset_id, setup_id, engine_version, timeframe, direction, verdict, generated_at, price, stop_price, target_price, score, protection_score, confidence_grade, sample_size, risk_reward")
        .eq("asset_id", assetId)
        .eq("timeframe", timeframe)
        .eq("engine_version", "1.0")
        .eq("score", Number(summary["score"] ?? 0))
        .order("generated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (rowError) throw new Error(rowError.message);
      if (row) resolved.push({
        id: row.id, sourceType: "signal", analysisRunId: runId, assetId: row.asset_id,
        setupId: row.setup_id, engineVersion: row.engine_version, timeframe: row.timeframe,
        direction: row.direction, decisionStatus: status, generatedAt: row.generated_at,
        entryPrice: Number(row.price), stopPrice: finite(row.stop_price), targetPrice: finite(row.target_price),
        opportunityScore: finite(row.score), protectionScore: finite(row.protection_score),
        confidenceGrade: row.confidence_grade, sampleSize: row.sample_size ?? 0, riskReward: finite(row.risk_reward),
      });
    }
  }

  return resolved.filter((candidate) =>
    (candidate.direction === "long" || candidate.direction === "short")
    && candidate.entryPrice > 0 && candidate.stopPrice !== null && candidate.targetPrice !== null,
  );
}

export async function selectVirtualPortfolioTrades(runId: string | null) {
  const now = new Date();
  if (!runId || !isB3DayTradeEntryTime(now)) return { considered: 0, selected: 0 };
  const today = new Date(now.getTime() - 3 * 60 * 60_000).toISOString().slice(0, 10);
  const candidates = (await candidatesFromRun(runId)).filter((candidate) =>
    new Date(Date.parse(candidate.generatedAt) - 3 * 60 * 60_000).toISOString().slice(0, 10) === today,
  );
  if (candidates.length === 0) return { considered: 0, selected: 0 };

  // O preço da decisão congelada é histórico. A simulação só pode usar um
  // fechamento de 15m já recebido, posterior ao candle que gerou a decisão.
  const assetIds = [...new Set(candidates.map((candidate) => candidate.assetId))];
  const { data: prices, error: pricesError } = await supabaseAdmin
    .from("candles")
    .select("asset_id, ts, close, ingested_at")
    .in("asset_id", assetIds)
    .eq("timeframe", "15m")
    .lte("ts", new Date(now.getTime() - BAR_MS).toISOString())
    .gte("ts", new Date(now.getTime() - MAX_QUOTE_AGE_MS - BAR_MS).toISOString())
    .order("ts", { ascending: false })
    .limit(100);
  if (pricesError) throw new Error(pricesError.message);
  const latestPrice = new Map<string, { close: number; ts: string; ingested_at: string }>();
  for (const price of prices ?? []) {
    if (!latestPrice.has(price.asset_id)) latestPrice.set(price.asset_id, price);
  }
  const actionable = candidates.filter((candidate) => {
    const price = latestPrice.get(candidate.assetId);
    if (!price || !Number.isFinite(Number(price.close)) || Number(price.close) <= 0) return false;
    const barClose = Date.parse(price.ts) + BAR_MS;
    const decisionClose = Date.parse(candidate.generatedAt) + TIMEFRAME_MS[candidate.timeframe];
    if (barClose < decisionClose || now.getTime() - barClose > MAX_QUOTE_AGE_MS) return false;
    if (decisionClose > now.getTime() || now.getTime() - decisionClose > MAX_QUOTE_AGE_MS) return false;
    if (Date.parse(price.ingested_at) > now.getTime()) return false;
    // Stops/alvos são os originais do Engine, jamais reajustados a posteriori.
    const entry = Number(price.close);
    return candidate.direction === "long"
      ? Number(candidate.stopPrice) < entry && entry < Number(candidate.targetPrice)
      : Number(candidate.targetPrice) < entry && entry < Number(candidate.stopPrice);
  });
  if (actionable.length === 0) return { considered: candidates.length, selected: 0 };

  const { data: existing, error: openError } = await supabaseAdmin
    .from("virtual_portfolio_trades")
    .select("portfolio_key, asset_id, selected_at")
    .gte("selected_at", new Date(Date.parse(`${today}T00:00:00Z`) + 3 * 60 * 60_000).toISOString());
  if (openError) throw new Error(openError.message);
  // Uma operação por ativo e carteira no pregão, inclusive se já encerrada.
  const occupied = new Set((existing ?? []).map((row) => `${row.portfolio_key}|${row.asset_id}`));

  const portfolios = [
    {
      key: "opportunity_score",
      eligible: (_candidate: Candidate) => true,
      score: (candidate: Candidate) => candidate.opportunityScore ?? 0,
      details: (candidate: Candidate) => ({
        version: "opportunity-score-v1",
        opportunity_score: candidate.opportunityScore,
        uses_future_outcomes: false,
      }),
    },
    {
      key: "transparent_ranking",
      eligible: (_candidate: Candidate) => true,
      score: (candidate: Candidate) => transparentScore(candidate).total,
      details: (candidate: Candidate) => transparentScore(candidate).details,
    },
    {
      key: "engine_approved",
      eligible: (candidate: Candidate) => candidate.sourceType === "signal" && candidate.engineVersion === "1.0" && approvedC(candidate.decisionStatus),
      score: (candidate: Candidate) => candidate.opportunityScore ?? 0,
      details: (candidate: Candidate) => ({
        version: "engine-approved-full-v2",
        engine_version: candidate.engineVersion,
        approved_signal_only: true,
        opportunity_score: candidate.opportunityScore,
        uses_future_outcomes: false,
      }),
    },
  ] as const;

  let selected = 0;
  for (const portfolio of portfolios) {
    const ranked = actionable.filter(portfolio.eligible).sort(candidateOrder(portfolio.score));
    const byAsset = new Map<string, Candidate>();
    for (const candidate of ranked) {
      if (!byAsset.has(candidate.assetId)) byAsset.set(candidate.assetId, candidate);
    }

    for (const [assetId, candidate] of byAsset) {
      if (occupied.has(`${portfolio.key}|${assetId}`)) continue;
      const quote = latestPrice.get(assetId);
      if (!quote) continue;
      const rankInCycle = ranked.findIndex((row) => row.id === candidate.id && row.sourceType === candidate.sourceType) + 1;
      const entryPrice = Number(quote.close);
      const quantity = CAPITAL / entryPrice;
      const { error } = await supabaseAdmin.from("virtual_portfolio_trades").insert({
        portfolio_key: portfolio.key,
        source_type: candidate.sourceType,
        signal_id: candidate.sourceType === "signal" ? candidate.id : null,
        rejected_candidate_id: candidate.sourceType === "rejected" ? candidate.id : null,
        analysis_run_id: candidate.analysisRunId,
        asset_id: candidate.assetId,
        setup_id: candidate.setupId,
        engine_version: candidate.engineVersion,
        timeframe: candidate.timeframe,
        direction: candidate.direction,
        decision_status: candidate.decisionStatus,
        generated_at: candidate.generatedAt,
        entry_price: entryPrice,
        stop_price: candidate.stopPrice,
        target_price: candidate.targetPrice,
        capital: CAPITAL,
        quantity,
        opportunity_score: candidate.opportunityScore,
        protection_score: candidate.protectionScore,
        confidence_grade: candidate.confidenceGrade,
        sample_size: candidate.sampleSize,
        risk_reward: candidate.riskReward,
        ranking_score: portfolio.score(candidate),
        rank_in_asset: 1,
        rank_in_cycle: rankInCycle,
        ranking_details: {
          ...portfolio.details(candidate),
          entry_price_source: "último fechamento B3 15m recebido; preço indicativo, não cotação executável",
          entry_quote_ts: quote.ts,
          entry_quote_ingested_at: quote.ingested_at,
          decision_price: candidate.entryPrice,
          entry_policy_version: "2",
          cost_rate_round_trip: COST_RATE,
        } as NonNullable<Json>,
      });
      if (!error) {
        selected += 1;
        occupied.add(`${portfolio.key}|${assetId}`);
      } else if (error.code !== "23505") {
        throw new Error(error.message);
      }
    }
  }

  return { considered: candidates.length, selected };
}

export async function syncVirtualPortfolioTrades() {
  const { data: open, error } = await supabaseAdmin
    .from("virtual_portfolio_trades")
    .select("id, source_type, signal_id, rejected_candidate_id, direction, entry_price, quantity, capital")
    .eq("status", "open")
    .limit(1000);
  if (error) throw new Error(error.message);

  let closed = 0;
  for (const trade of open ?? []) {
    let query = supabaseAdmin
      .from("candidate_outcomes")
      .select("id, status, exit_price, exit_ts, result_r, outcome")
      .eq("status", "closed")
      .is("backtest_run_id", null)
      .order("evaluated_at", { ascending: false })
      .limit(1);
    query = trade.source_type === "signal"
      ? query.eq("signal_id", trade.signal_id ?? "")
      : query.eq("rejected_candidate_id", trade.rejected_candidate_id ?? "");
    const { data: outcome, error: outcomeError } = await query.maybeSingle();
    if (outcomeError) throw new Error(outcomeError.message);
    if (!outcome || outcome.exit_price === null || outcome.exit_ts === null) continue;

    const entry = Number(trade.entry_price);
    const exit = Number(outcome.exit_price);
    const quantity = Number(trade.quantity);
    const capital = Number(trade.capital);
    const gross = quantity * (trade.direction === "short" ? entry - exit : exit - entry);
    const estimatedCosts = capital * COST_RATE;
    const net = gross - estimatedCosts;
    const { data: updated, error: updateError } = await supabaseAdmin
      .from("virtual_portfolio_trades")
      .update({
        status: "closed",
        closed_at: outcome.exit_ts,
        exit_price: exit,
        gross_result: Number(gross.toFixed(6)),
        estimated_costs: Number(estimatedCosts.toFixed(6)),
        net_result: Number(net.toFixed(6)),
        final_value: Number((capital + net).toFixed(6)),
        result_r: finite(outcome.result_r),
        outcome: outcome.outcome,
        outcome_id: outcome.id,
      })
      .eq("id", trade.id)
      .eq("status", "open")
      .select("id");
    if (updateError) throw new Error(updateError.message);
    if (updated && updated.length > 0) closed += 1;
  }
  return { checked: open?.length ?? 0, closed };
}