// L2_03_BB2 — reversão à média abaixo da banda inferior de Bollinger em tendência de alta, só compra.
// Pesquisa forward PRÉ-REGISTRADA nos seis ETFs dos EUA; módulo puro, sem banco e isolado do Motor 1.0/2.0.
//  entrada: close > SMA200 E close < SMA20 − 2·DP20 no fechamento do dia t → compra na ABERTURA de t+1;
//  saída: 1º fechamento u ≥ entrada com close > SMA20, ou 20º pregão na posição → vende na ABERTURA de u+1;
//  1 posição por ativo; nova entrada pode sinalizar no próprio dia da saída. Aquecimento mínimo de 260 barras.

import { isFillerBar, type Ns3Bar, type Ns3ForwardStatus } from "./ns3";

export const L2_BB2_CODE = "L2_03_BB2";
export const L2_BB2_PREREG_SHA256 = "3e86355d0cefa95f7f54b36c8607b1150593de134782e64323e414676198353c";
export const L2_BB2_SYMBOLS = ["SPY", "QQQ", "IWM", "DIA", "GLD", "TLT"] as const;
export const L2_BB2_RULES = { smaTrend: 200, bbLen: 20, bbStdMult: 2, maxBarsInPosition: 20, warmupBars: 260 } as const;
export const L2_BB2_FORWARD_FROM = "2026-12-19T00:00:00Z";
export const L2_BB2_FWD_REQUIRED = 10;
export const L2_BB2_COSTS_BPS: Record<string, { base: number; stress: number }> = {
  SPY: { base: 1.948, stress: 10.454 },
  QQQ: { base: 2.363, stress: 13.449 },
  IWM: { base: 3.0, stress: 15.0 },
  DIA: { base: 3.0, stress: 15.0 },
  GLD: { base: 3.0, stress: 15.0 },
  TLT: { base: 3.0, stress: 15.0 },
};
export const L2_BB2_HOLDOUT = { method: "prereg-lote2-6etf", n: 335, ratePerYear: 12.53, baseMeanPct: 0.9179, baseSdPct: 3.6934, stressMeanPct: 0.8074, stressCiLoPct: 0.318, holm8: 0.00074, excessMeanPct: 0.616, avgBarsHeld: 10.4 } as const;

export type ResearchBar = Ns3Bar;
export type L2Bb2Episode = {
  signalIdx: number; signalTs: string; signalClose: number; sma200: number; sma20: number; sd20: number; lowerBand: number;
  entryTs: string | null; entryPrice: number | null;
  exitSignalTs: string | null; exitReason: "sma20" | "max_bars" | null; exitTs: string | null; exitPrice: number | null; barsHeld: number | null;
  status: "signal" | "open" | "closed";
};

function smaAt(closes: readonly number[], n: number, i: number): number {
  let s = 0;
  for (let k = i - n + 1; k <= i; k++) s += closes[k]!;
  return s / n;
}

function populationSdAt(closes: readonly number[], n: number, i: number, mean: number): number {
  let s = 0;
  for (let k = i - n + 1; k <= i; k++) s += (closes[k]! - mean) ** 2;
  return Math.sqrt(s / n);
}

/** Episódios L2_03_BB2 sobre uma série diária ordenada. Barras de preenchimento são removidas antes dos cálculos.
 *  fromTs: só considera barras de sinal com ts >= fromTs. A última barra pode deixar sinal pendente ou posição aberta. */
export function l2Bb2Episodes(rawBars: readonly Ns3Bar[], opts?: { fromTs?: string }): L2Bb2Episode[] {
  const R = L2_BB2_RULES;
  const bars = rawBars.filter((b) => !isFillerBar(b));
  const c = bars.map((b) => b.close);
  const n = bars.length;
  const from = opts?.fromTs ? Date.parse(opts.fromTs) : -Infinity;
  const eps: L2Bb2Episode[] = [];
  let t = R.warmupBars;
  while (t < n) {
    const sma200 = smaAt(c, R.smaTrend, t);
    const sma20 = smaAt(c, R.bbLen, t);
    const sd20 = populationSdAt(c, R.bbLen, t, sma20);
    const lowerBand = sma20 - R.bbStdMult * sd20;
    if (Date.parse(bars[t]!.ts) >= from && c[t]! > sma200 && c[t]! < lowerBand) {
      const ep: L2Bb2Episode = { signalIdx: t, signalTs: bars[t]!.ts, signalClose: c[t]!, sma200, sma20, sd20, lowerBand,
        entryTs: null, entryPrice: null, exitSignalTs: null, exitReason: null, exitTs: null, exitPrice: null, barsHeld: null, status: "signal" };
      eps.push(ep);
      const e = t + 1;
      if (e >= n) break;
      ep.entryTs = bars[e]!.ts; ep.entryPrice = bars[e]!.open; ep.status = "open";
      let u = e;
      while (u < n) {
        const above = c[u]! > smaAt(c, R.bbLen, u);
        const timeUp = u - e + 1 >= R.maxBarsInPosition;
        if (above || timeUp) { ep.exitSignalTs = bars[u]!.ts; ep.exitReason = above ? "sma20" : "max_bars"; break; }
        u++;
      }
      if (u >= n - 1) return eps;
      ep.exitTs = bars[u + 1]!.ts; ep.exitPrice = bars[u + 1]!.open; ep.barsHeld = u + 1 - e; ep.status = "closed";
      t = u + 1;
      continue;
    }
    t++;
  }
  return eps;
}

export function l2Bb2Returns(symbol: string, entryPrice: number, exitPrice: number) {
  const cost = L2_BB2_COSTS_BPS[symbol];
  if (!cost) throw new Error(`L2_03_BB2 sem custo para ${symbol}`);
  const gross = exitPrice / entryPrice - 1;
  return { grossPct: gross * 100, netBasePct: (gross - cost.base / 1e4) * 100, netStressPct: (gross - cost.stress / 1e4) * 100, costBaseBps: cost.base, costStressBps: cost.stress };
}

/** Regra de parada pré-registrada, idêntica à do NS3, sobre episódios forward fechados com custo base. */
export function l2Bb2ForwardStatus(closedNetBasePct: readonly number[], nowMs: number, forwardFromMs = Date.parse(L2_BB2_FORWARD_FROM)): Ns3ForwardStatus {
  const n = closedNetBasePct.length;
  const mean = n ? closedNetBasePct.reduce((a, b) => a + b, 0) / n : null;
  const H = L2_BB2_HOLDOUT;
  const base = { nClosed: n, required: L2_BB2_FWD_REQUIRED, meanNetBasePct: mean };
  if (n >= 5 && mean! < H.baseMeanPct - (2 * H.baseSdPct) / Math.sqrt(n))
    return { ...base, tier: "pesquisa", killed: true, reason: `parada (b): média forward ${mean!.toFixed(3)}% < ${(H.baseMeanPct - (2 * H.baseSdPct) / Math.sqrt(n)).toFixed(3)}% (hold-out − 2·DP/√${n})` };
  if (n >= L2_BB2_FWD_REQUIRED && mean! <= 0) return { ...base, tier: "pesquisa", killed: true, reason: `parada (a): ${n} episódios forward com média ${mean!.toFixed(3)}% ≤ 0` };
  const months24 = 24 * 30.4375 * 86_400_000;
  if (nowMs - forwardFromMs >= months24 && n < L2_BB2_FWD_REQUIRED && (mean ?? 0) <= 0)
    return { ...base, tier: "pesquisa", killed: true, reason: `parada (c): 24 meses sem 10 episódios e média ≤ 0` };
  if (n >= L2_BB2_FWD_REQUIRED) return { ...base, tier: "avaliar_piloto", killed: false, reason: `${n} episódios forward, média ${mean!.toFixed(3)}% > 0: avaliar piloto pelo critério bayesiano` };
  return { ...base, tier: "pre_piloto", killed: false, reason: `pré-piloto: ${n}/${L2_BB2_FWD_REQUIRED} episódios forward fechados` };
}
