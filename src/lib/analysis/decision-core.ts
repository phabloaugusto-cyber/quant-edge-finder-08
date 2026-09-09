// NÚCLEO DE DECISÃO DO ENGINE 1.0 (puro, sem banco e sem relógio).
//
// Este arquivo é uma EXTRAÇÃO literal da lógica que já rodava em
// `engine.server.ts`: mesmas regras, mesmos limiares, mesma ordem de filtros.
// Nada foi adicionado, removido ou reponderado. O objetivo da extração é
// permitir que o mesmo código decida tanto ao vivo quanto no replay histórico,
// garantindo que o Backtest teste EXATAMENTE o Engine 1.0 congelado.

import type { IndicatorSnapshot } from "./indicators";
import type { RegimeResult, TimeframeBias } from "./regime";
import { detectSetups, type SetupMatch, type SetupStats, type Direction } from "./setups";
import { computeOpportunityScore, computeProtectionScore, type ProtectionResult, type ScoreResult } from "./scoring";
import { gradeConfidence, type ConfidenceGrade, type ConfidenceRules } from "@/lib/decision";

export type CandidateStatus =
  | "APROVADO"
  | "APROVADO COM RESSALVAS"
  | "OBSERVAR"
  | "REJEITADO"
  | "DADOS INSUFICIENTES";

export const CONFIDENCE_VALUE: Record<ConfidenceGrade, number> = {
  "A+": 95,
  A: 88,
  "B+": 78,
  B: 68,
  C: 52,
  D: 35,
};

export interface DecisionConfig {
  weights: Record<string, number>;
  protectionWeights: Record<string, number>;
  protectionThresholds: { min_protection_score: number; warn_protection_score: number; max_adverse_factors: number };
  riskLimits: { min_risk_reward: number; max_atr_pct: number; min_confidence: number; min_liquidity_score: number };
  bands: { exceptional: number; strong: number; moderate: number; undefined: number };
  engineCfg: { min_candles: number; min_score_to_signal: number };
  tradeDefaults: { stop_atr_mult: number; target_atr_mult: number };
  confidenceRules: ConfidenceRules | null;
}

export interface DecisionInput {
  snap: IndicatorSnapshot;
  prev: IndicatorSnapshot | null;
  regime: RegimeResult;
  activeSetupCodes: string[];
  allowedRegimes: (code: string) => string[];
  /** Estatística histórica CAUSAL do setup neste ativo/timeframe. */
  setupStats: (code: string, direction: Direction) => SetupStats | null;
  multiTimeframe: { timeframe: string; bias: TimeframeBias; detail: string }[];
  marketBias: { bias: TimeframeBias; detail: string } | null;
  upcomingEvents: { title: string; scheduled_at: string; importance: string }[];
  hasEventCalendar: boolean;
  config: DecisionConfig;
}

export interface DecisionOutput {
  match: SetupMatch;
  direction: Direction;
  stats: SetupStats | null;
  score: ScoreResult;
  protection: ProtectionResult;
  confidence: { grade: ConfidenceGrade; value: number; reasons: string[] };
  verdict: CandidateStatus;
  gateDecision: "approved" | "blocked" | "review";
  riskDecision: "approved" | "blocked" | "review";
  riskReasons: string[];
  gateReasons: string[];
  reasons: string[];
  stage: string | null;
  classification: string;
  stopPrice: number;
  targetPrice: number;
  stopDistance: number;
  targetDistance: number;
  riskReward: number | null;
  liquidityScore: number | null;
  funnel: {
    technical_signals: number;
    valid_setups: number;
    statistical_edge: number;
    regime_compatible: number;
    risk_accepted: number;
    high_confidence: number;
    approved: number;
  };
  explanationFavorable: { label: string; detail: string }[];
}

/** Retorna null quando nenhum setup foi detectado no candle (nada a decidir). */
export function decideCandidate(input: DecisionInput): DecisionOutput | null {
  const { snap, prev, regime, config } = input;
  const { weights, protectionWeights, protectionThresholds, riskLimits, bands, engineCfg, tradeDefaults, confidenceRules } = config;

  const funnel = {
    technical_signals: 0,
    valid_setups: 0,
    statistical_edge: 0,
    regime_compatible: 0,
    risk_accepted: 0,
    high_confidence: 0,
    approved: 0,
  };

  const matches = detectSetups(snap, prev, input.activeSetupCodes);
  if (matches.length === 0) return null;
  funnel.technical_signals = 1;

  let best: { match: SetupMatch; stats: SetupStats | null; score: ScoreResult } | null = null;
  for (const match of matches) {
    const stats = input.setupStats(match.code, match.direction);
    const score = computeOpportunityScore({
      snap,
      direction: match.direction,
      regime,
      setupStats: stats,
      multiTimeframe: input.multiTimeframe,
      marketBias: input.marketBias,
      weights,
    });
    if (!best || score.score > best.score.score) best = { match, stats, score };
  }
  if (!best) return null;
  funnel.valid_setups = 1;

  const { match, stats, score } = best;
  const direction = match.direction;
  const reasons: string[] = [];
  let stage: string | null = null;

  // --- Camada estatística ---
  const hasEdge = stats !== null && stats.trades >= 10 && (stats.expectancyR ?? -1) > 0;
  if (hasEdge) funnel.statistical_edge = 1;
  else {
    stage = stats && stats.trades > 0 ? "statistical" : "data";
    reasons.push(
      stats
        ? `Histórico do setup neste ativo: N=${stats.trades}, expectancy ${stats.expectancyR?.toFixed(2) ?? "—"}R.`
        : "Sem ocorrências históricas comparáveis deste setup neste ativo/timeframe.",
    );
  }

  // --- Compatibilidade de regime ---
  const allowed = input.allowedRegimes(match.code);
  const regimeOk = !regime.insufficientData && (allowed.length === 0 || allowed.includes(regime.regime));
  if (stage === null) {
    if (regimeOk) funnel.regime_compatible = 1;
    else {
      stage = "regime";
      reasons.push(`Regime atual (${regime.regime ?? "indefinido"}) fora dos regimes permitidos para o setup ${match.code}.`);
    }
  }

  // --- Protection Engine ---
  const protection = computeProtectionScore({
    snap,
    direction,
    regime,
    divergence: score.divergence,
    marketBias: input.marketBias,
    setupStats: stats,
    weights: protectionWeights,
    upcomingEvents: input.upcomingEvents,
    hasEventCalendar: input.hasEventCalendar,
  });

  // --- Risk Engine ---
  const atrValue = snap.atr14 ?? 0;
  const stopDistance = atrValue * Number(tradeDefaults.stop_atr_mult ?? 1.5);
  const targetDistance = atrValue * Number(tradeDefaults.target_atr_mult ?? 3);
  const stopPrice = direction === "long" ? snap.close - stopDistance : snap.close + stopDistance;
  const targetPrice = direction === "long" ? snap.close + targetDistance : snap.close - targetDistance;
  const riskReward = stopDistance > 0 ? targetDistance / stopDistance : null;
  const liquidityScore =
    snap.volume_avg20 !== null ? Math.min(100, Math.log10(Math.max(1, snap.volume_avg20 * snap.close)) * 12) : null;

  const riskReasons: string[] = [];
  if (riskReward === null || riskReward < Number(riskLimits.min_risk_reward ?? 1.8))
    riskReasons.push(`Relação risco/retorno de ${riskReward?.toFixed(2) ?? "—"} abaixo do mínimo (${riskLimits.min_risk_reward}).`);
  if (snap.atr_pct !== null && snap.atr_pct > Number(riskLimits.max_atr_pct ?? 6))
    riskReasons.push(`Volatilidade (ATR ${snap.atr_pct.toFixed(2)}%) acima do limite de ${riskLimits.max_atr_pct}%.`);
  if (liquidityScore !== null && liquidityScore < Number(riskLimits.min_liquidity_score ?? 40))
    riskReasons.push(`Liquidez estimada (${liquidityScore.toFixed(0)}) abaixo do mínimo.`);
  if (liquidityScore === null) riskReasons.push("Liquidez não avaliada: média de volume indisponível.");
  const riskDecision: "approved" | "blocked" | "review" = riskReasons.length === 0 ? "approved" : "blocked";
  if (stage === null) {
    if (riskDecision === "approved") funnel.risk_accepted = 1;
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
  const confidenceValue = CONFIDENCE_VALUE[conf.grade];
  if (stage === null) {
    if (confidenceValue >= Number(riskLimits.min_confidence ?? 50)) funnel.high_confidence = 1;
    else {
      stage = "confidence";
      reasons.push(...conf.reasons);
    }
  }

  // --- Risk Gate (barreira final) ---
  const gateReasons: string[] = [];
  if (score.score < Number(engineCfg.min_score_to_signal ?? 55))
    gateReasons.push(`Opportunity Score ${score.score.toFixed(0)} abaixo do mínimo (${engineCfg.min_score_to_signal}).`);
  if (protection.score < Number(protectionThresholds.min_protection_score ?? 55))
    gateReasons.push(`Protection Score ${protection.score.toFixed(0)} abaixo do mínimo (${protectionThresholds.min_protection_score}).`);
  if (protection.adverse.length > Number(protectionThresholds.max_adverse_factors ?? 3))
    gateReasons.push(`${protection.adverse.length} fatores contrários identificados.`);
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
  } else if (
    score.score >= Number(bands.strong ?? 75) &&
    protection.score >= Number(protectionThresholds.warn_protection_score ?? 65)
  ) {
    verdict = "APROVADO";
    gateDecision = "approved";
    funnel.approved = 1;
  } else {
    verdict = "APROVADO COM RESSALVAS";
    gateDecision = "approved";
    funnel.approved = 1;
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

  return {
    match,
    direction,
    stats,
    score,
    protection,
    confidence: { grade: conf.grade, value: confidenceValue, reasons: conf.reasons },
    verdict,
    gateDecision,
    riskDecision,
    riskReasons,
    gateReasons,
    reasons,
    stage,
    classification,
    stopPrice,
    targetPrice,
    stopDistance,
    targetDistance,
    riskReward,
    liquidityScore,
    funnel,
    explanationFavorable: [
      ...score.subScores.filter((s) => (s.score ?? 0) >= 65).map((s) => ({ label: String(s.factor), detail: s.detail })),
      ...protection.favorable,
    ],
  };
}
