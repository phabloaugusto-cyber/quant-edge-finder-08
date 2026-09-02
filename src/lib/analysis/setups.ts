// Detecção de setups e avaliação estatística histórica.
// Toda detecção no índice i usa somente candles 0..i.
// A avaliação histórica olha para frente APENAS depois do ponto de entrada,
// que é exatamente o que um trade faria — nunca para calcular o sinal.

import { computeSnapshot, MIN_CANDLES, type Candle, type IndicatorSnapshot } from "./indicators";

export const SETUP_CALC_VERSION = "setup-1.0";

export type Direction = "long" | "short";

export interface SetupMatch {
  code: string;
  name: string;
  direction: Direction;
  reason: string;
}

export interface SetupDefinition {
  code: string;
  name: string;
  detect: (snap: IndicatorSnapshot, prev: IndicatorSnapshot | null) => SetupMatch | null;
}

const mk = (code: string, name: string, direction: Direction, reason: string): SetupMatch => ({
  code,
  name,
  direction,
  reason,
});

export const SETUPS: SetupDefinition[] = [
  {
    code: "SETUP01",
    name: "Continuação de tendência",
    detect: (s) => {
      if (s.adx14 === null || s.plus_di === null || s.minus_di === null || s.sma21 === null || s.sma50 === null || s.macd_hist === null) return null;
      if (s.adx14 < 25) return null;
      if (s.plus_di > s.minus_di && s.close > s.sma21 && s.sma21 > s.sma50 && s.macd_hist > 0)
        return mk("SETUP01", "Continuação de tendência", "long", `ADX ${s.adx14.toFixed(1)}, médias alinhadas para cima e MACD positivo`);
      if (s.minus_di > s.plus_di && s.close < s.sma21 && s.sma21 < s.sma50 && s.macd_hist < 0)
        return mk("SETUP01", "Continuação de tendência", "short", `ADX ${s.adx14.toFixed(1)}, médias alinhadas para baixo e MACD negativo`);
      return null;
    },
  },
  {
    code: "SETUP02",
    name: "Pullback",
    detect: (s) => {
      if (s.adx14 === null || s.sma50 === null || s.ema9 === null || s.rsi14 === null) return null;
      if (s.adx14 < 20) return null;
      if (s.close > s.sma50 && s.close < s.ema9 && s.rsi14 >= 35 && s.rsi14 <= 55 && s.higher_lows === true)
        return mk("SETUP02", "Pullback", "long", `Correção (RSI ${s.rsi14.toFixed(1)}) dentro de tendência de alta`);
      if (s.close < s.sma50 && s.close > s.ema9 && s.rsi14 >= 45 && s.rsi14 <= 65 && s.lower_highs === true)
        return mk("SETUP02", "Pullback", "short", `Repique (RSI ${s.rsi14.toFixed(1)}) dentro de tendência de baixa`);
      return null;
    },
  },
  {
    code: "SETUP03",
    name: "Rompimento",
    detect: (s, prev) => {
      if (!prev || prev.high20 === null || prev.low20 === null || s.relative_volume === null) return null;
      if (s.relative_volume < 1.3) return null;
      if (s.close > prev.high20)
        return mk("SETUP03", "Rompimento", "long", `Fechou acima da máxima de 20 períodos com volume ${s.relative_volume.toFixed(2)}x`);
      if (s.close < prev.low20)
        return mk("SETUP03", "Rompimento", "short", `Fechou abaixo da mínima de 20 períodos com volume ${s.relative_volume.toFixed(2)}x`);
      return null;
    },
  },
  {
    code: "SETUP04",
    name: "Reversão",
    detect: (s, prev) => {
      if (s.rsi14 === null || !prev || prev.rsi14 === null || s.bb_percent_b === null) return null;
      if (prev.rsi14 <= 30 && s.rsi14 > prev.rsi14 && s.close > s.open && s.bb_percent_b < 25)
        return mk("SETUP04", "Reversão", "long", `RSI saindo de sobrevenda (${prev.rsi14.toFixed(1)} → ${s.rsi14.toFixed(1)}) na borda inferior de Bollinger`);
      if (prev.rsi14 >= 70 && s.rsi14 < prev.rsi14 && s.close < s.open && s.bb_percent_b > 75)
        return mk("SETUP04", "Reversão", "short", `RSI saindo de sobrecompra (${prev.rsi14.toFixed(1)} → ${s.rsi14.toFixed(1)}) na borda superior de Bollinger`);
      return null;
    },
  },
  {
    code: "SETUP05",
    name: "Momentum",
    detect: (s) => {
      if (s.momentum10_pct === null || s.rsi14 === null || s.relative_volume === null || s.macd_hist === null) return null;
      if (s.relative_volume < 1.2) return null;
      if (s.momentum10_pct > 3 && s.rsi14 >= 55 && s.rsi14 <= 72 && s.macd_hist > 0)
        return mk("SETUP05", "Momentum", "long", `Momentum de ${s.momentum10_pct.toFixed(2)}% em 10 períodos com volume acima da média`);
      if (s.momentum10_pct < -3 && s.rsi14 <= 45 && s.rsi14 >= 28 && s.macd_hist < 0)
        return mk("SETUP05", "Momentum", "short", `Momentum de ${s.momentum10_pct.toFixed(2)}% em 10 períodos com volume acima da média`);
      return null;
    },
  },
  {
    code: "SETUP06",
    name: "Mean Reversion",
    detect: (s) => {
      if (s.adx14 === null || s.bb_percent_b === null || s.rsi14 === null) return null;
      if (s.adx14 >= 20) return null;
      if (s.bb_percent_b <= 5 && s.rsi14 < 40)
        return mk("SETUP06", "Mean Reversion", "long", `Preço na borda inferior de Bollinger em mercado sem tendência (ADX ${s.adx14.toFixed(1)})`);
      if (s.bb_percent_b >= 95 && s.rsi14 > 60)
        return mk("SETUP06", "Mean Reversion", "short", `Preço na borda superior de Bollinger em mercado sem tendência (ADX ${s.adx14.toFixed(1)})`);
      return null;
    },
  },
];

export function detectSetups(snap: IndicatorSnapshot, prev: IndicatorSnapshot | null, activeCodes?: string[]): SetupMatch[] {
  return SETUPS.filter((d) => !activeCodes || activeCodes.includes(d.code))
    .map((d) => d.detect(snap, prev))
    .filter((m): m is SetupMatch => m !== null);
}

export interface SetupStats {
  setupCode: string;
  direction: Direction;
  occurrences: number;
  trades: number;
  wins: number;
  winRate: number | null;
  expectancyR: number | null;
  profitFactor: number | null;
  avgWinR: number | null;
  avgLossR: number | null;
  horizonBars: number;
  params: Record<string, number>;
}

export interface HistoricalEvalOptions {
  stopAtrMult: number;
  targetAtrMult: number;
  horizonBars: number;
  /** Índice máximo (exclusivo) considerado como entrada — protege contra usar o presente. */
  maxEntryIndex: number;
}

/**
 * Roda cada setup sobre o histórico real do ativo/timeframe e mede o resultado
 * em R. O resultado alimenta o subscore "qualidade histórica do setup" e o
 * tamanho de amostra (N) usado na confiança. Nada é simulado ou estimado.
 */
export function evaluateSetupsHistory(candles: Candle[], opts: HistoricalEvalOptions): SetupStats[] {
  const stats = new Map<string, { occ: number; rs: number[] }>();
  if (candles.length < MIN_CANDLES + opts.horizonBars + 2) return [];

  let prevSnap: IndicatorSnapshot | null = null;
  for (let i = MIN_CANDLES; i < Math.min(opts.maxEntryIndex, candles.length - opts.horizonBars - 1); i++) {
    const window = candles.slice(0, i + 1);
    const snap = computeSnapshot(window);
    if (!snap) continue;
    const matches = detectSetups(snap, prevSnap);
    prevSnap = snap;
    if (matches.length === 0 || snap.atr14 === null || snap.atr14 <= 0) continue;

    for (const m of matches) {
      const key = `${m.code}|${m.direction}`;
      const entry = candles[i + 1]?.open ?? snap.close; // entra na abertura seguinte
      const risk = snap.atr14 * opts.stopAtrMult;
      const reward = snap.atr14 * opts.targetAtrMult;
      const stop = m.direction === "long" ? entry - risk : entry + risk;
      const target = m.direction === "long" ? entry + reward : entry - reward;

      let resultR: number | null = null;
      for (let j = i + 1; j <= Math.min(i + opts.horizonBars, candles.length - 1); j++) {
        const c = candles[j]!;
        const hitStop = m.direction === "long" ? c.low <= stop : c.high >= stop;
        const hitTarget = m.direction === "long" ? c.high >= target : c.low <= target;
        // Conservador: se o candle tocou os dois, considera o stop primeiro.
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
      const bucket = stats.get(key) ?? { occ: 0, rs: [] };
      bucket.occ += 1;
      bucket.rs.push(resultR);
      stats.set(key, bucket);
    }
  }

  return [...stats.entries()].map(([key, v]) => {
    const [code, direction] = key.split("|") as [string, Direction];
    const wins = v.rs.filter((r) => r > 0);
    const losses = v.rs.filter((r) => r <= 0);
    const grossWin = wins.reduce((a, b) => a + b, 0);
    const grossLoss = Math.abs(losses.reduce((a, b) => a + b, 0));
    return {
      setupCode: code,
      direction,
      occurrences: v.occ,
      trades: v.rs.length,
      wins: wins.length,
      winRate: v.rs.length ? (wins.length / v.rs.length) * 100 : null,
      expectancyR: v.rs.length ? v.rs.reduce((a, b) => a + b, 0) / v.rs.length : null,
      profitFactor: grossLoss === 0 ? (grossWin > 0 ? Infinity : null) : grossWin / grossLoss,
      avgWinR: wins.length ? grossWin / wins.length : null,
      avgLossR: losses.length ? -grossLoss / losses.length : null,
      horizonBars: opts.horizonBars,
      params: { stop_atr_mult: opts.stopAtrMult, target_atr_mult: opts.targetAtrMult, horizon_bars: opts.horizonBars },
    };
  });
}
