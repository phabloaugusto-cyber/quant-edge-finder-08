// Market Regime Engine — classificação auditável do ambiente de mercado.
// Cada classificação carrega as evidências numéricas que a produziram.

import type { IndicatorSnapshot } from "./indicators";

export const REGIME_CALC_VERSION = "regime-1.0";

export type RegimeType =
  | "strong_uptrend"
  | "moderate_uptrend"
  | "strong_downtrend"
  | "moderate_downtrend"
  | "sideways"
  | "low_volatility"
  | "high_volatility"
  | "extreme_volatility"
  | "possible_reversal"
  | "undefined";

export interface RegimeEvidence {
  label: string;
  value: string;
  supports: string;
}

export interface RegimeResult {
  regime: RegimeType;
  confidence: number;
  evidence: RegimeEvidence[];
  /** true quando faltou histórico para classificar com honestidade. */
  insufficientData: boolean;
  missing: string[];
}

export const REGIME_THRESHOLDS = {
  adx_strong: 30,
  adx_moderate: 20,
  atr_pct_high: 3,
  atr_pct_extreme: 5,
  atr_pct_low: 0.8,
  bb_width_low: 3,
  rsi_overbought: 70,
  rsi_oversold: 30,
} as const;

/** Classifica o regime a partir de um snapshot já calculado (sem look-ahead). */
export function classifyRegime(
  snap: IndicatorSnapshot,
  thresholds = REGIME_THRESHOLDS,
): RegimeResult {
  const required: (keyof IndicatorSnapshot)[] = ["adx14", "plus_di", "minus_di", "atr_pct", "ema21", "rsi14"];
  const missing = required.filter((k) => snap[k] === null).map(String);
  if (missing.length > 0) {
    return { regime: "undefined", confidence: 0, evidence: [], insufficientData: true, missing };
  }

  const adxV = snap.adx14!;
  const plus = snap.plus_di!;
  const minus = snap.minus_di!;
  const atrPct = snap.atr_pct!;
  const rsiV = snap.rsi14!;
  const evidence: RegimeEvidence[] = [];
  const add = (label: string, value: string, supports: string) => evidence.push({ label, value, supports });

  add("ADX(14)", adxV.toFixed(1), adxV >= thresholds.adx_strong ? "tendência forte" : adxV >= thresholds.adx_moderate ? "tendência moderada" : "ausência de tendência");
  add("+DI / -DI", `${plus.toFixed(1)} / ${minus.toFixed(1)}`, plus > minus ? "viés comprador" : "viés vendedor");
  add("ATR %", `${atrPct.toFixed(2)}%`, atrPct >= thresholds.atr_pct_extreme ? "volatilidade extrema" : atrPct >= thresholds.atr_pct_high ? "volatilidade alta" : atrPct <= thresholds.atr_pct_low ? "volatilidade baixa" : "volatilidade normal");
  if (snap.bb_width !== null) add("Largura de Bollinger", `${snap.bb_width.toFixed(2)}%`, snap.bb_width <= thresholds.bb_width_low ? "compressão de faixa" : "faixa normal");
  add("RSI(14)", rsiV.toFixed(1), rsiV >= thresholds.rsi_overbought ? "sobrecompra" : rsiV <= thresholds.rsi_oversold ? "sobrevenda" : "neutro");
  if (snap.ema21 !== null) add("Preço vs EMA21", `${(((snap.close - snap.ema21) / snap.ema21) * 100).toFixed(2)}%`, snap.close > snap.ema21 ? "acima da média" : "abaixo da média");
  if (snap.higher_highs !== null) {
    add(
      "Estrutura",
      snap.higher_highs && snap.higher_lows ? "topos e fundos ascendentes" : snap.lower_highs && snap.lower_lows ? "topos e fundos descendentes" : "sem estrutura definida",
      "estrutura de preço",
    );
  }

  let regime: RegimeType;
  let confidence: number;

  const trending = adxV >= thresholds.adx_moderate;
  const up = plus > minus;

  if (atrPct >= thresholds.atr_pct_extreme) {
    regime = "extreme_volatility";
    confidence = Math.min(95, 50 + (atrPct - thresholds.atr_pct_extreme) * 8);
  } else if (trending && adxV >= thresholds.adx_strong) {
    regime = up ? "strong_uptrend" : "strong_downtrend";
    confidence = Math.min(95, 55 + (adxV - thresholds.adx_strong) * 1.5 + Math.abs(plus - minus) * 0.5);
  } else if (trending) {
    regime = up ? "moderate_uptrend" : "moderate_downtrend";
    confidence = Math.min(85, 45 + (adxV - thresholds.adx_moderate) * 2);
  } else if (atrPct >= thresholds.atr_pct_high) {
    regime = "high_volatility";
    confidence = Math.min(85, 45 + (atrPct - thresholds.atr_pct_high) * 10);
  } else if (
    (rsiV >= thresholds.rsi_overbought && snap.lower_highs === true) ||
    (rsiV <= thresholds.rsi_oversold && snap.higher_lows === true)
  ) {
    regime = "possible_reversal";
    confidence = 50;
  } else if (atrPct <= thresholds.atr_pct_low || (snap.bb_width !== null && snap.bb_width <= thresholds.bb_width_low)) {
    regime = "low_volatility";
    confidence = 60;
  } else {
    regime = "sideways";
    confidence = Math.max(40, 70 - adxV);
  }

  return { regime, confidence: Number(confidence.toFixed(2)), evidence, insufficientData: false, missing: [] };
}

/** Leitura direcional simples de um timeframe, usada na análise multi-timeframe. */
export type TimeframeBias = "alta" | "baixa" | "correção em tendência de alta" | "correção em tendência de baixa" | "lateral" | "dados insuficientes";

export function timeframeBias(snap: IndicatorSnapshot | null): { bias: TimeframeBias; detail: string } {
  if (!snap || snap.ema21 === null || snap.sma50 === null || snap.adx14 === null || snap.rsi14 === null) {
    return { bias: "dados insuficientes", detail: "Histórico insuficiente para este timeframe." };
  }
  const aboveTrend = snap.close > snap.sma50;
  const aboveFast = snap.ema21 !== null && snap.close > snap.ema21;
  const trending = snap.adx14 >= REGIME_THRESHOLDS.adx_moderate;
  const detail = `ADX ${snap.adx14.toFixed(1)} · RSI ${snap.rsi14.toFixed(1)} · preço ${aboveTrend ? "acima" : "abaixo"} da SMA50`;

  if (!trending) return { bias: "lateral", detail };
  if (aboveTrend && aboveFast) return { bias: "alta", detail };
  if (aboveTrend && !aboveFast) return { bias: "correção em tendência de alta", detail };
  if (!aboveTrend && !aboveFast) return { bias: "baixa", detail };
  return { bias: "correção em tendência de baixa", detail };
}
