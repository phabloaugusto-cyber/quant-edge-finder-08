// NS3 — reversão RSI(2) em tendência de alta, só compra, SPY/QQQ diário. Pesquisa forward PRÉ-REGISTRADA.
// Regra exatamente como em new-setups-20261205/PREREG.md (sha256 4711c146518896c54f95c156425365ba099d1bcbf0f364b23f24c8fd30242b6f):
//  entrada: close > SMA200 E RSI(2) (Wilder) < 10 no fechamento do dia t → compra na ABERTURA de t+1;
//  saída: 1º fechamento u ≥ entrada com close > SMA5, ou 10º pregão na posição → vende na ABERTURA de u+1;
//  1 posição por ativo (episódio primário); sinal com posição aberta é ignorado; nova entrada pode sinalizar no próprio dia da saída.
//  Barras de preenchimento (volume 0 e O=H=L=C) são removidas antes de qualquer cálculo; aquecimento mínimo de 260 barras.
// Módulo isolado: não lê nem altera o Engine 1.0/2.0, setups, sinais ou carteiras.

export const NS3_CODE = "NS3";
export const NS3_PREREG_SHA256 = "4711c146518896c54f95c156425365ba099d1bcbf0f364b23f24c8fd30242b6f";
export const NS3_SYMBOLS = ["SPY", "QQQ", "IWM", "DIA", "GLD", "TLT"] as const;
export const NS3_RULES = { smaTrend: 200, rsiLen: 2, rsiEntryBelow: 10, smaExit: 5, maxBarsInPosition: 10, warmupBars: 260 } as const;
/** Sinais só a partir desta data (barra de sinal posterior ao pré-registro de 05/12/2026). */
export const NS3_FORWARD_FROM = "2026-12-05T00:00:00Z";
/** Custos de ida e volta (bps): EUA política 1 bp + spread base; estresse 2 bps + spread de estresse (s5 cost_model.json). */
export const NS3_COSTS_BPS: Record<string, { base: number; stress: number }> = {
  SPY: { base: 1 + 0.948, stress: 2 + 8.454 },
  QQQ: { base: 1 + 1.363, stress: 2 + 11.449 },
  IWM: { base: 3.0, stress: 15.0 },
  DIA: { base: 3.0, stress: 15.0 },
  GLD: { base: 3.0, stress: 15.0 },
  TLT: { base: 3.0, stress: 15.0 },
};
/** Hold-out pré-registrado (EUA 1996-01-01 → 2022-09-30), resultado de new-setups-20261205/out/results.json. */
export const NS3_HOLDOUT = {
  method: "prereg-ns-1", n: 377, ratePerYear: 14.1, baseMeanPct: 0.4494, baseSdPct: 1.8362, baseCiLoPct: 0.2001, baseCiHiPct: 0.7047,
  stressMeanPct: 0.3526, stressCiLoPct: 0.1025, firstHalfMeanPct: 0.6054, secondHalfMeanPct: 0.344, wfPositive: 9, wfValid: 9,
  holm18: 0.0034, holm39: 0.0078, excessMeanPct: 0.3334, excessCiLoPct: 0.0792, excessCiHiPct: 0.5915, avgBarsHeld: 3.6,
} as const;
export const NS3_FWD_REQUIRED = 10;

export type Ns3Bar = { ts: string; open: number; high: number; low: number; close: number; volume: number };
export type Ns3Episode = {
  signalIdx: number; signalTs: string; signalClose: number; sma200: number; rsi2: number;
  entryTs: string | null; entryPrice: number | null;
  exitSignalTs: string | null; exitReason: "sma5" | "max_bars" | null; exitTs: string | null; exitPrice: number | null; barsHeld: number | null;
  status: "signal" | "open" | "closed";
};

export function isFillerBar(b: Ns3Bar): boolean {
  return !(b.volume > 0) && b.open === b.high && b.high === b.low && b.low === b.close;
}

/** RSI de Wilder com período 2: médias semeadas pela média simples das 2 primeiras variações. */
export function rsi2Series(closes: readonly number[]): (number | null)[] {
  const out: (number | null)[] = closes.map(() => null);
  let ag = 0, al = 0, g1 = 0, l1 = 0;
  for (let i = 1; i < closes.length; i++) {
    const ch = closes[i]! - closes[i - 1]!;
    const g = Math.max(ch, 0), l = Math.max(-ch, 0);
    if (i === 1) { g1 = g; l1 = l; continue; }
    if (i === 2) { ag = (g1 + g) / 2; al = (l1 + l) / 2; } else { ag = (ag + g) / 2; al = (al + l) / 2; }
    out[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
  }
  return out;
}

function smaAt(closes: readonly number[], n: number, i: number): number {
  let s = 0;
  for (let k = i - n + 1; k <= i; k++) s += closes[k]!;
  return s / n;
}

/** Episódios NS3 sobre uma série diária ordenada (já sem barras de preenchimento). Determinístico.
 *  fromTs: só considera barras de sinal com ts >= fromTs. A última barra pode deixar sinal pendente ("signal") ou posição aberta ("open"). */
export function ns3Episodes(bars: readonly Ns3Bar[], opts: { fromTs?: string } = {}): Ns3Episode[] {
  const R = NS3_RULES;
  const c = bars.map((b) => b.close);
  const r = rsi2Series(c);
  const n = bars.length;
  const from = opts.fromTs ? Date.parse(opts.fromTs) : -Infinity;
  const eps: Ns3Episode[] = [];
  let t = R.warmupBars;
  while (t < n) {
    const rsi = r[t];
    const sma = smaAt(c, R.smaTrend, t);
    if (Date.parse(bars[t]!.ts) >= from && c[t]! > sma && rsi != null && rsi < R.rsiEntryBelow) {
      const ep: Ns3Episode = { signalIdx: t, signalTs: bars[t]!.ts, signalClose: c[t]!, sma200: sma, rsi2: rsi, entryTs: null, entryPrice: null,
        exitSignalTs: null, exitReason: null, exitTs: null, exitPrice: null, barsHeld: null, status: "signal" };
      eps.push(ep);
      const e = t + 1;
      if (e >= n) break;
      ep.entryTs = bars[e]!.ts; ep.entryPrice = bars[e]!.open; ep.status = "open";
      let u = e;
      while (u < n) {
        const above = c[u]! > smaAt(c, R.smaExit, u);
        const timeUp = u - e + 1 >= R.maxBarsInPosition;
        if (above || timeUp) { ep.exitSignalTs = bars[u]!.ts; ep.exitReason = above ? "sma5" : "max_bars"; break; }
        u++;
      }
      if (u >= n - 1) return eps; // saída ainda não sinalizada, ou sinalizada na última barra (execução na abertura seguinte)
      ep.exitTs = bars[u + 1]!.ts; ep.exitPrice = bars[u + 1]!.open; ep.barsHeld = u + 1 - e; ep.status = "closed";
      t = u + 1;
      continue;
    }
    t++;
  }
  return eps;
}

export function ns3Returns(symbol: string, entryPrice: number, exitPrice: number) {
  const cost = NS3_COSTS_BPS[symbol];
  if (!cost) throw new Error(`NS3 sem custo para ${symbol}`);
  const gross = exitPrice / entryPrice - 1;
  return { grossPct: gross * 100, netBasePct: (gross - cost.base / 1e4) * 100, netStressPct: (gross - cost.stress / 1e4) * 100, costBaseBps: cost.base, costStressBps: cost.stress };
}

/** Agrupa episódios que se sobrepõem no tempo (SPY e QQQ costumam sinalizar juntos). N efetivo = nº de grupos. */
export function ns3Clusters<T extends { entryTs: string; exitTs: string | null }>(eps: readonly T[]): { clusters: T[][]; overlapping: Set<T> } {
  const sorted = [...eps].sort((a, b) => Date.parse(a.entryTs) - Date.parse(b.entryTs));
  const clusters: T[][] = [];
  let end = -Infinity;
  for (const e of sorted) {
    const s = Date.parse(e.entryTs), x = e.exitTs ? Date.parse(e.exitTs) : Infinity;
    if (clusters.length && s <= end) { clusters[clusters.length - 1]!.push(e); end = Math.max(end, x); }
    else { clusters.push([e]); end = x; }
  }
  const overlapping = new Set<T>();
  for (const g of clusters) if (g.length > 1) for (const e of g) overlapping.add(e);
  return { clusters, overlapping };
}

export type Ns3ForwardStatus = { tier: "pre_piloto" | "pesquisa" | "avaliar_piloto"; nClosed: number; required: number; meanNetBasePct: number | null; killed: boolean; reason: string };

/** Regra de parada pré-registrada (PREREG §6), sobre episódios forward FECHADOS, retorno líquido com custo base. */
export function ns3ForwardStatus(closedNetBasePct: readonly number[], nowMs: number, forwardFromMs = Date.parse(NS3_FORWARD_FROM)): Ns3ForwardStatus {
  const n = closedNetBasePct.length;
  const mean = n ? closedNetBasePct.reduce((a, b) => a + b, 0) / n : null;
  const H = NS3_HOLDOUT;
  const base = { nClosed: n, required: NS3_FWD_REQUIRED, meanNetBasePct: mean };
  if (n >= 5 && mean! < H.baseMeanPct - (2 * H.baseSdPct) / Math.sqrt(n))
    return { ...base, tier: "pesquisa", killed: true, reason: `parada (b): média forward ${mean!.toFixed(3)}% < ${(H.baseMeanPct - (2 * H.baseSdPct) / Math.sqrt(n)).toFixed(3)}% (hold-out − 2·DP/√${n})` };
  if (n >= NS3_FWD_REQUIRED && mean! <= 0) return { ...base, tier: "pesquisa", killed: true, reason: `parada (a): ${n} episódios forward com média ${mean!.toFixed(3)}% ≤ 0` };
  const months24 = 24 * 30.4375 * 86_400_000;
  if (nowMs - forwardFromMs >= months24 && n < NS3_FWD_REQUIRED && (mean ?? 0) <= 0)
    return { ...base, tier: "pesquisa", killed: true, reason: `parada (c): 24 meses sem 10 episódios e média ≤ 0` };
  if (n >= NS3_FWD_REQUIRED) return { ...base, tier: "avaliar_piloto", killed: false, reason: `${n} episódios forward, média ${mean!.toFixed(3)}% > 0: avaliar piloto pelo critério bayesiano` };
  return { ...base, tier: "pre_piloto", killed: false, reason: `pré-piloto: ${n}/${NS3_FWD_REQUIRED} episódios forward fechados` };
}
