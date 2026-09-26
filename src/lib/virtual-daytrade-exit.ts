// Política de saída exclusiva da simulação virtual B3. Não participa do Engine.
export type TradeBar = { ts: string; open: number; high: number; low: number; close: number };
export type TradeExit = { price: number; at: string; reason: string };

/** Preços de fechamento só ajustam o stop para o candle SEGUINTE. */
export function evaluateDayTradeExit(input: {
  bars: TradeBar[];
  direction: "long" | "short";
  entry: number;
  stop: number;
  target: number;
  closeAt: string;
  barMs: number;
}): TradeExit | null {
  const { bars, direction, entry, stop, target, closeAt, barMs } = input;
  const risk = Math.abs(entry - stop);
  if (!Number.isFinite(risk) || risk <= 0 || !Number.isFinite(entry) || entry <= 0) return null;
  const long = direction === "long";
  let activeStop = stop;
  let trailing = false;

  for (const bar of bars) {
    const barEnd = new Date(Date.parse(bar.ts) + barMs).toISOString();
    const stopHit = long ? bar.low <= activeStop : bar.high >= activeStop;
    const targetHit = long ? bar.high >= target : bar.low <= target;
    if (stopHit) {
      // Em um gap desfavorável, a abertura é o primeiro preço observável.
      const price = long ? Math.min(activeStop, bar.open) : Math.max(activeStop, bar.open);
      return { price, at: barEnd, reason: trailing ? "proteção progressiva" : "stop" };
    }
    if (targetHit) return { price: target, at: barEnd, reason: "alvo" };

    // Ativa a proteção ao FECHAMENTO de +1R; dali em diante deixa 1R
    // de distância do melhor fechamento observado. Nunca afrouxa o stop.
    const favorable = long ? bar.close - entry : entry - bar.close;
    if (favorable >= risk) {
      const nextStop = long ? bar.close - risk : bar.close + risk;
      activeStop = long ? Math.max(activeStop, nextStop) : Math.min(activeStop, nextStop);
      trailing = true;
    }
  }

  const final = bars[bars.length - 1];
  if (final && Date.parse(final.ts) + barMs === Date.parse(closeAt)) {
    return { price: final.close, at: closeAt, reason: "fim do pregão regular" };
  }
  return null;
}