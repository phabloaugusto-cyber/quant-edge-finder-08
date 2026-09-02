// Opportunity Engine + Protection Engine.
// Todos os subscores derivam de indicadores reais calculados a partir dos
// candles armazenados. Quando um insumo não existe, o subscore é null e o
// componente entra em `missing` — nada é preenchido com valor artificial.

import type { IndicatorSnapshot } from "./indicators";
import type { Direction, SetupStats } from "./setups";
import type { RegimeResult } from "./regime";
import type { TimeframeBias } from "./regime";

/**
 * ENGINE 1.0 — CONGELADO.
 * Indicadores, pesos, regras, setups, thresholds, Opportunity Score,
 * Protection Score, Confidence, Regime, Risk Engine, Risk Gate e Decision
 * Engine desta versão não devem ser alterados. Qualquer mudança de lógica
 * exige criar ENGINE 1.1 (nova constante + novo registro em engine_versions),
 * preservando integralmente o histórico do 1.0.
 */
export const ENGINE_VERSION = "1.0";
export const SCORE_CALC_VERSION = "score-1.0";

export type ScoreFactor =
  | "trend"
  | "momentum"
  | "volume"
  | "volatility"
  | "structure"
  | "context"
  | "setup_history";

export interface SubScore {
  factor: ScoreFactor;
  score: number | null;
  weight: number;
  detail: string;
}

const clamp = (v: number, min = 0, max = 100) => Math.max(min, Math.min(max, v));
const r2 = (v: number) => Number(v.toFixed(2));

export interface ScoreInput {
  snap: IndicatorSnapshot;
  direction: Direction;
  regime: RegimeResult;
  setupStats: SetupStats | null;
  /** Viés dos demais timeframes do mesmo ativo. */
  multiTimeframe: { timeframe: string; bias: TimeframeBias; detail: string }[];
  /** Viés do índice de referência (BOVA11), quando disponível. */
  marketBias: { bias: TimeframeBias; detail: string } | null;
  weights: Record<string, number>;
}

export interface ScoreResult {
  score: number;
  subScores: SubScore[];
  missing: string[];
  divergence: number;
}

/** Score 0–100 combinando fatores independentes, com pesos configuráveis. */
export function computeOpportunityScore(input: ScoreInput): ScoreResult {
  const { snap, direction, weights } = input;
  const long = direction === "long";
  const subs: SubScore[] = [];
  const missing: string[] = [];

  const push = (factor: ScoreFactor, score: number | null, detail: string) => {
    if (score === null) missing.push(factor);
    subs.push({ factor, score: score === null ? null : r2(clamp(score)), weight: weights[factor] ?? 0, detail });
  };

  // Tendência: força (ADX) + direção (DI) + posição frente às médias.
  if (snap.adx14 === null || snap.plus_di === null || snap.minus_di === null || snap.sma50 === null) {
    push("trend", null, "ADX/DI ou SMA50 indisponível (histórico insuficiente).");
  } else {
    const diEdge = long ? snap.plus_di - snap.minus_di : snap.minus_di - snap.plus_di;
    const strength = clamp((snap.adx14 / 40) * 100);
    const dirScore = clamp(50 + diEdge * 2.5);
    const align = (long ? snap.close > snap.sma50 : snap.close < snap.sma50) ? 100 : 20;
    push("trend", strength * 0.35 + dirScore * 0.4 + align * 0.25, `ADX ${snap.adx14.toFixed(1)}, ${long ? "+DI" : "-DI"} dominante em ${diEdge.toFixed(1)} pts, preço ${long ? "acima" : "abaixo"} da SMA50.`);
  }

  // Momentum: RSI na faixa favorável + MACD + variação de 10 períodos.
  if (snap.rsi14 === null || snap.macd_hist === null || snap.momentum10_pct === null) {
    push("momentum", null, "RSI, MACD ou momentum indisponível.");
  } else {
    const rsiScore = long ? clamp((snap.rsi14 - 30) * (100 / 45)) : clamp((70 - snap.rsi14) * (100 / 45));
    const macdScore = clamp(50 + (long ? snap.macd_hist : -snap.macd_hist) * (snap.close > 0 ? 4000 / snap.close : 0));
    const momScore = clamp(50 + (long ? snap.momentum10_pct : -snap.momentum10_pct) * 6);
    push("momentum", rsiScore * 0.35 + macdScore * 0.3 + momScore * 0.35, `RSI ${snap.rsi14.toFixed(1)}, histograma MACD ${snap.macd_hist.toFixed(4)}, variação de 10 períodos ${snap.momentum10_pct.toFixed(2)}%.`);
  }

  // Volume: volume relativo à média de 20.
  if (snap.relative_volume === null) {
    push("volume", null, "Média de volume de 20 períodos indisponível.");
  } else {
    const rv = snap.relative_volume;
    const score = rv >= 2.5 ? 90 : rv >= 1 ? 50 + (rv - 1) * 26 : clamp(rv * 50);
    push("volume", score, `Volume ${rv.toFixed(2)}x a média de 20 períodos.`);
  }

  // Volatilidade: penaliza extremos nos dois sentidos.
  if (snap.atr_pct === null) {
    push("volatility", null, "ATR indisponível.");
  } else {
    const a = snap.atr_pct;
    const score = a < 0.4 ? 45 : a <= 1.5 ? 85 : a <= 3 ? 85 - (a - 1.5) * 20 : clamp(55 - (a - 3) * 15);
    push("volatility", score, `ATR de ${a.toFixed(2)}% do preço.`);
  }

  // Estrutura: topos/fundos + posição na faixa de 20 períodos.
  if (snap.higher_highs === null || snap.high20 === null || snap.low20 === null) {
    push("structure", null, "Histórico insuficiente para estrutura de preço.");
  } else {
    const favorable = long ? snap.higher_highs && snap.higher_lows : snap.lower_highs && snap.lower_lows;
    const range = snap.high20 - snap.low20;
    const pos = range > 0 ? ((snap.close - snap.low20) / range) * 100 : 50;
    const posScore = long ? pos : 100 - pos;
    push("structure", (favorable ? 80 : 40) * 0.5 + posScore * 0.5, `${favorable ? "Topos e fundos a favor" : "Estrutura não confirma"}; preço a ${pos.toFixed(0)}% da faixa de 20 períodos.`);
  }

  // Contexto: concordância entre timeframes + índice de referência.
  const mtf = input.multiTimeframe.filter((m) => m.bias !== "dados insuficientes");
  if (mtf.length === 0) {
    push("context", null, "Sem leitura de outros timeframes.");
  } else {
    const agree = mtf.filter((m) => (long ? m.bias.includes("alta") : m.bias.includes("baixa"))).length;
    const contra = mtf.filter((m) => (long ? m.bias === "baixa" : m.bias === "alta")).length;
    let score = 50 + (agree / mtf.length) * 40 - (contra / mtf.length) * 40;
    let detail = mtf.map((m) => `${m.timeframe}: ${m.bias}`).join(" · ");
    if (input.marketBias && input.marketBias.bias !== "dados insuficientes") {
      const marketOk = long ? input.marketBias.bias.includes("alta") : input.marketBias.bias.includes("baixa");
      score += marketOk ? 10 : -10;
      detail += ` · índice: ${input.marketBias.bias}`;
    }
    push("context", score, detail);
  }

  // Histórico do setup: expectancy e taxa de acerto reais medidas no ativo.
  const st = input.setupStats;
  if (!st || st.trades < 10 || st.expectancyR === null || st.winRate === null) {
    push("setup_history", null, st ? `Apenas ${st.trades} ocorrências históricas — amostra insuficiente.` : "Sem ocorrências históricas deste setup neste ativo/timeframe.");
  } else {
    const expScore = clamp(50 + st.expectancyR * 55);
    const wrScore = clamp(st.winRate * 1.4);
    push("setup_history", expScore * 0.6 + wrScore * 0.4, `N=${st.trades}, acerto ${st.winRate.toFixed(1)}%, expectancy ${st.expectancyR.toFixed(2)}R.`);
  }

  const usable = subs.filter((s) => s.score !== null && s.weight > 0);
  const totalWeight = usable.reduce((a, s) => a + s.weight, 0);
  const score = totalWeight === 0 ? 0 : usable.reduce((a, s) => a + s.score! * s.weight, 0) / totalWeight;
  const values = usable.map((s) => s.score!);
  const mean = values.reduce((a, b) => a + b, 0) / (values.length || 1);
  const divergence = values.length ? Math.sqrt(values.reduce((a, v) => a + (v - mean) ** 2, 0) / values.length) : 0;

  return { score: r2(score), subScores: subs, missing, divergence: r2(divergence) };
}

export interface AdverseFactor {
  key: string;
  label: string;
  detail: string;
  penalty: number;
}

export interface ProtectionResult {
  score: number;
  adverse: AdverseFactor[];
  favorable: { label: string; detail: string }[];
  notes: string[];
}

/**
 * Protection Engine: procura deliberadamente o que pode dar errado.
 * Score alto = poucos fatores contrários identificados. Não é garantia de nada.
 */
export function computeProtectionScore(input: {
  snap: IndicatorSnapshot;
  direction: Direction;
  regime: RegimeResult;
  divergence: number;
  marketBias: { bias: TimeframeBias; detail: string } | null;
  setupStats: SetupStats | null;
  weights: Record<string, number>;
  upcomingEvents: { title: string; scheduled_at: string; importance: string }[];
  hasEventCalendar: boolean;
}): ProtectionResult {
  const { snap, direction, weights } = input;
  const long = direction === "long";
  const adverse: AdverseFactor[] = [];
  const favorable: { label: string; detail: string }[] = [];
  const notes: string[] = [];
  const w = (k: string, fallback: number) => Number(weights[k] ?? fallback);

  // 1. Proximidade de resistência/suporte relevante.
  if (snap.high20 !== null && snap.low20 !== null && snap.atr14) {
    const barrier = long ? snap.high20 : snap.low20;
    const distAtr = Math.abs(barrier - snap.close) / snap.atr14;
    if (distAtr < 1) {
      adverse.push({
        key: "proximity_resistance",
        label: long ? "Resistência próxima" : "Suporte próximo",
        detail: `${long ? "Máxima" : "Mínima"} de 20 períodos a ${distAtr.toFixed(2)} ATR do preço.`,
        penalty: w("proximity_resistance", 20) * (1 - distAtr),
      });
    } else {
      favorable.push({ label: "Espaço até a barreira", detail: `${distAtr.toFixed(2)} ATR até a ${long ? "máxima" : "mínima"} de 20 períodos.` });
    }
  } else {
    notes.push("Faixa de 20 períodos indisponível: proximidade de barreira não avaliada.");
  }

  // 2. Volatilidade.
  if (snap.atr_pct !== null) {
    if (snap.atr_pct >= 3) {
      adverse.push({ key: "volatility", label: "Volatilidade elevada", detail: `ATR de ${snap.atr_pct.toFixed(2)}% do preço.`, penalty: w("volatility", 20) * Math.min(1, (snap.atr_pct - 3) / 3 + 0.5) });
    } else {
      favorable.push({ label: "Volatilidade sob controle", detail: `ATR de ${snap.atr_pct.toFixed(2)}% do preço.` });
    }
  } else {
    notes.push("ATR indisponível: volatilidade não avaliada.");
  }

  // 3. Contexto de mercado contrário.
  if (input.marketBias && input.marketBias.bias !== "dados insuficientes") {
    const against = long ? input.marketBias.bias.includes("baixa") : input.marketBias.bias.includes("alta");
    if (against) adverse.push({ key: "market_context", label: "Mercado geral contrário", detail: `Índice de referência em ${input.marketBias.bias} (${input.marketBias.detail}).`, penalty: w("market_context", 20) });
    else favorable.push({ label: "Mercado geral não contraria", detail: `Índice de referência: ${input.marketBias.bias}.` });
  } else {
    notes.push("Índice de referência sem leitura: contexto de mercado não avaliado.");
  }

  // 4. Divergência entre modelos (dispersão dos subscores).
  if (input.divergence > 20) {
    adverse.push({ key: "model_divergence", label: "Divergência entre modelos", detail: `Dispersão de ${input.divergence.toFixed(1)} pontos entre os subscores.`, penalty: w("model_divergence", 20) * Math.min(1, (input.divergence - 20) / 20 + 0.4) });
  } else {
    favorable.push({ label: "Modelos concordantes", detail: `Dispersão de ${input.divergence.toFixed(1)} pontos entre os subscores.` });
  }

  // 5. Risco de evento — só avalia se houver calendário carregado.
  if (!input.hasEventCalendar) {
    notes.push("Calendário econômico ainda não integrado: risco de evento não avaliado (nenhum valor foi presumido).");
  } else if (input.upcomingEvents.length > 0) {
    adverse.push({ key: "event_risk", label: "Evento relevante próximo", detail: input.upcomingEvents.map((e) => e.title).join(", "), penalty: w("event_risk", 20) });
  } else {
    favorable.push({ label: "Sem evento relevante à vista", detail: "Nenhum evento de alta importância nas próximas horas." });
  }

  // 6. Regime desfavorável a qualquer operação direcional.
  if (input.regime.regime === "extreme_volatility") {
    adverse.push({ key: "regime", label: "Regime de volatilidade extrema", detail: `Confiança da leitura: ${input.regime.confidence.toFixed(0)}%.`, penalty: 25 });
  }

  // 7. Histórico do setup fraco.
  if (input.setupStats && input.setupStats.expectancyR !== null && input.setupStats.expectancyR < 0) {
    adverse.push({ key: "setup_history", label: "Setup com histórico negativo", detail: `Expectancy de ${input.setupStats.expectancyR.toFixed(2)}R em ${input.setupStats.trades} ocorrências.`, penalty: 20 });
  }

  const penalty = adverse.reduce((a, f) => a + f.penalty, 0);
  return { score: r2(clamp(100 - penalty)), adverse, favorable, notes };
}
