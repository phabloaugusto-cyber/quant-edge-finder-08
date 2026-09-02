// Indicadores técnicos — funções puras, sem acesso a banco e sem look-ahead.
// REGRA: todo indicador de índice i usa apenas candles 0..i. Nenhuma função
// olha para frente. Candles não fechados são removidos ANTES de chamar daqui
// (ver closedCandles em engine.server.ts).

export const INDICATOR_CALC_VERSION = "ind-1.0";

export interface Candle {
  ts: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export const INDICATOR_PARAMS = {
  sma_fast: 9,
  sma_slow: 21,
  sma_long: 50,
  sma_trend: 200,
  ema_fast: 9,
  ema_slow: 21,
  rsi: 14,
  macd_fast: 12,
  macd_slow: 26,
  macd_signal: 9,
  atr: 14,
  adx: 14,
  bollinger: 20,
  bollinger_std: 2,
  momentum: 10,
  volume_avg: 20,
  volatility: 20,
  range_lookback: 20,
  structure_lookback: 40,
} as const;

/** Mínimo de candles para que TODOS os indicadores acima sejam calculáveis. */
export const MIN_CANDLES = 60;

const round = (v: number, d = 6) => Number(v.toFixed(d));

export function sma(values: number[], period: number, at = values.length - 1): number | null {
  if (at < period - 1 || period <= 0) return null;
  let sum = 0;
  for (let i = at - period + 1; i <= at; i++) sum += values[i]!;
  return sum / period;
}

/** EMA em série completa; índices anteriores ao período retornam null. */
export function emaSeries(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  if (values.length < period) return out;
  const k = 2 / (period + 1);
  let prev = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  out[period - 1] = prev;
  for (let i = period; i < values.length; i++) {
    prev = values[i]! * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

export function ema(values: number[], period: number): number | null {
  const s = emaSeries(values, period);
  return s[s.length - 1] ?? null;
}

/** RSI de Wilder. */
export function rsi(closes: number[], period = 14): number | null {
  if (closes.length < period + 1) return null;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i]! - closes[i - 1]!;
    if (d >= 0) gain += d;
    else loss -= d;
  }
  let avgGain = gain / period;
  let avgLoss = loss / period;
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i]! - closes[i - 1]!;
    avgGain = (avgGain * (period - 1) + Math.max(0, d)) / period;
    avgLoss = (avgLoss * (period - 1) + Math.max(0, -d)) / period;
  }
  if (avgLoss === 0) return avgGain === 0 ? 50 : 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

export function macd(
  closes: number[],
  fast = 12,
  slow = 26,
  signalPeriod = 9,
): { macd: number; signal: number; histogram: number } | null {
  if (closes.length < slow + signalPeriod) return null;
  const fastS = emaSeries(closes, fast);
  const slowS = emaSeries(closes, slow);
  const line: number[] = [];
  for (let i = 0; i < closes.length; i++) {
    const f = fastS[i];
    const s = slowS[i];
    if (f === null || f === undefined || s === null || s === undefined) continue;
    line.push(f - s);
  }
  if (line.length < signalPeriod) return null;
  const sig = ema(line, signalPeriod);
  const last = line[line.length - 1]!;
  if (sig === null) return null;
  return { macd: last, signal: sig, histogram: last - sig };
}

function trueRanges(candles: Candle[]): number[] {
  const tr: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i]!;
    const p = candles[i - 1]!;
    tr.push(Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close)));
  }
  return tr;
}

/** ATR de Wilder. */
export function atr(candles: Candle[], period = 14): number | null {
  const tr = trueRanges(candles);
  if (tr.length < period) return null;
  let value = tr.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < tr.length; i++) value = (value * (period - 1) + tr[i]!) / period;
  return value;
}

/** ADX/DMI de Wilder. */
export function adx(
  candles: Candle[],
  period = 14,
): { adx: number; plusDi: number; minusDi: number } | null {
  if (candles.length < period * 2 + 1) return null;
  const plusDM: number[] = [];
  const minusDM: number[] = [];
  const tr = trueRanges(candles);
  for (let i = 1; i < candles.length; i++) {
    const up = candles[i]!.high - candles[i - 1]!.high;
    const down = candles[i - 1]!.low - candles[i]!.low;
    plusDM.push(up > down && up > 0 ? up : 0);
    minusDM.push(down > up && down > 0 ? down : 0);
  }
  const smooth = (arr: number[]) => {
    let v = arr.slice(0, period).reduce((a, b) => a + b, 0);
    const out: number[] = [v];
    for (let i = period; i < arr.length; i++) {
      v = v - v / period + arr[i]!;
      out.push(v);
    }
    return out;
  };
  const trS = smooth(tr);
  const pS = smooth(plusDM);
  const mS = smooth(minusDM);
  const dx: number[] = [];
  for (let i = 0; i < trS.length; i++) {
    const t = trS[i]!;
    if (t === 0) continue;
    const pdi = (pS[i]! / t) * 100;
    const mdi = (mS[i]! / t) * 100;
    const sum = pdi + mdi;
    dx.push(sum === 0 ? 0 : (Math.abs(pdi - mdi) / sum) * 100);
  }
  if (dx.length < period) return null;
  let adxValue = dx.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < dx.length; i++) adxValue = (adxValue * (period - 1) + dx[i]!) / period;
  const lastTr = trS[trS.length - 1]!;
  return {
    adx: adxValue,
    plusDi: lastTr === 0 ? 0 : (pS[pS.length - 1]! / lastTr) * 100,
    minusDi: lastTr === 0 ? 0 : (mS[mS.length - 1]! / lastTr) * 100,
  };
}

export function bollinger(
  closes: number[],
  period = 20,
  mult = 2,
): { middle: number; upper: number; lower: number; width: number; percentB: number } | null {
  const mid = sma(closes, period);
  if (mid === null) return null;
  const slice = closes.slice(-period);
  const variance = slice.reduce((a, v) => a + (v - mid) ** 2, 0) / period;
  const sd = Math.sqrt(variance);
  const upper = mid + mult * sd;
  const lower = mid - mult * sd;
  const last = closes[closes.length - 1]!;
  return {
    middle: mid,
    upper,
    lower,
    width: mid === 0 ? 0 : ((upper - lower) / mid) * 100,
    percentB: upper === lower ? 50 : ((last - lower) / (upper - lower)) * 100,
  };
}

/** Volatilidade realizada anualizada (%) a partir de retornos logarítmicos. */
export function realizedVolatility(closes: number[], period = 20, barsPerYear = 252): number | null {
  if (closes.length < period + 1) return null;
  const rets: number[] = [];
  for (let i = closes.length - period; i < closes.length; i++) {
    const prev = closes[i - 1]!;
    if (prev <= 0) return null;
    rets.push(Math.log(closes[i]! / prev));
  }
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const variance = rets.reduce((a, r) => a + (r - mean) ** 2, 0) / (rets.length - 1);
  return Math.sqrt(variance) * Math.sqrt(barsPerYear) * 100;
}

/** Estrutura de preço: topos/fundos ascendentes ou descendentes. */
export function priceStructure(
  candles: Candle[],
  lookback = 40,
): { higherHighs: boolean; higherLows: boolean; lowerHighs: boolean; lowerLows: boolean } | null {
  if (candles.length < lookback) return null;
  const half = Math.floor(lookback / 2);
  const recent = candles.slice(-half);
  const prior = candles.slice(-lookback, -half);
  const maxOf = (c: Candle[]) => Math.max(...c.map((x) => x.high));
  const minOf = (c: Candle[]) => Math.min(...c.map((x) => x.low));
  return {
    higherHighs: maxOf(recent) > maxOf(prior),
    higherLows: minOf(recent) > minOf(prior),
    lowerHighs: maxOf(recent) < maxOf(prior),
    lowerLows: minOf(recent) < minOf(prior),
  };
}

export interface IndicatorSnapshot {
  ts: string;
  close: number;
  open: number;
  high: number;
  low: number;
  volume: number;
  sma9: number | null;
  sma21: number | null;
  sma50: number | null;
  sma200: number | null;
  ema9: number | null;
  ema21: number | null;
  rsi14: number | null;
  macd: number | null;
  macd_signal: number | null;
  macd_hist: number | null;
  atr14: number | null;
  atr_pct: number | null;
  adx14: number | null;
  plus_di: number | null;
  minus_di: number | null;
  bb_upper: number | null;
  bb_lower: number | null;
  bb_middle: number | null;
  bb_width: number | null;
  bb_percent_b: number | null;
  momentum10_pct: number | null;
  volume_avg20: number | null;
  relative_volume: number | null;
  volatility_annual_pct: number | null;
  high20: number | null;
  low20: number | null;
  dist_sma21_pct: number | null;
  dist_sma50_pct: number | null;
  higher_highs: boolean | null;
  higher_lows: boolean | null;
  lower_highs: boolean | null;
  lower_lows: boolean | null;
  /** Componentes que não puderam ser calculados por falta de histórico. */
  missing: string[];
}

/**
 * Calcula o snapshot completo de indicadores para o ÚLTIMO candle de `candles`.
 * Passe apenas candles fechados e apenas até o instante desejado.
 */
export function computeSnapshot(candles: Candle[], barsPerYear = 252): IndicatorSnapshot | null {
  const n = candles.length;
  if (n === 0) return null;
  const last = candles[n - 1]!;
  const closes = candles.map((c) => c.close);
  const volumes = candles.map((c) => c.volume);
  const p = INDICATOR_PARAMS;

  const macdV = macd(closes, p.macd_fast, p.macd_slow, p.macd_signal);
  const adxV = adx(candles, p.adx);
  const bb = bollinger(closes, p.bollinger, p.bollinger_std);
  const atrV = atr(candles, p.atr);
  const struct = priceStructure(candles, p.structure_lookback);
  const volAvg = sma(volumes, p.volume_avg);
  const sma21 = sma(closes, p.sma_slow);
  const sma50 = sma(closes, p.sma_long);
  const momentumBase = n > p.momentum ? closes[n - 1 - p.momentum]! : null;
  const rangeSlice = candles.slice(-p.range_lookback);

  const snap: IndicatorSnapshot = {
    ts: last.ts,
    close: last.close,
    open: last.open,
    high: last.high,
    low: last.low,
    volume: last.volume,
    sma9: sma(closes, p.sma_fast),
    sma21,
    sma50,
    sma200: sma(closes, p.sma_trend),
    ema9: ema(closes, p.ema_fast),
    ema21: ema(closes, p.ema_slow),
    rsi14: rsi(closes, p.rsi),
    macd: macdV?.macd ?? null,
    macd_signal: macdV?.signal ?? null,
    macd_hist: macdV?.histogram ?? null,
    atr14: atrV,
    atr_pct: atrV !== null && last.close > 0 ? (atrV / last.close) * 100 : null,
    adx14: adxV?.adx ?? null,
    plus_di: adxV?.plusDi ?? null,
    minus_di: adxV?.minusDi ?? null,
    bb_upper: bb?.upper ?? null,
    bb_lower: bb?.lower ?? null,
    bb_middle: bb?.middle ?? null,
    bb_width: bb?.width ?? null,
    bb_percent_b: bb?.percentB ?? null,
    momentum10_pct:
      momentumBase !== null && momentumBase > 0 ? ((last.close - momentumBase) / momentumBase) * 100 : null,
    volume_avg20: volAvg,
    relative_volume: volAvg && volAvg > 0 ? last.volume / volAvg : null,
    volatility_annual_pct: realizedVolatility(closes, p.volatility, barsPerYear),
    high20: rangeSlice.length === p.range_lookback ? Math.max(...rangeSlice.map((c) => c.high)) : null,
    low20: rangeSlice.length === p.range_lookback ? Math.min(...rangeSlice.map((c) => c.low)) : null,
    dist_sma21_pct: sma21 && sma21 > 0 ? ((last.close - sma21) / sma21) * 100 : null,
    dist_sma50_pct: sma50 && sma50 > 0 ? ((last.close - sma50) / sma50) * 100 : null,
    higher_highs: struct?.higherHighs ?? null,
    higher_lows: struct?.higherLows ?? null,
    lower_highs: struct?.lowerHighs ?? null,
    lower_lows: struct?.lowerLows ?? null,
    missing: [],
  };

  // Nada é substituído por valor artificial: o que não deu para calcular fica
  // null e aparece em `missing`.
  for (const [key, value] of Object.entries(snap)) {
    if (value === null) snap.missing.push(key);
  }
  for (const key of Object.keys(snap) as (keyof IndicatorSnapshot)[]) {
    const v = snap[key];
    if (typeof v === "number") (snap[key] as number) = round(v);
  }
  return snap;
}
