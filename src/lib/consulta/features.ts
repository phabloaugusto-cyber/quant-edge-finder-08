// Consulta de operação: features de similaridade PRÉ-DECLARADAS (DESIGN.md §2, sha256 b2c66ca2…). Puro, sem banco.
// Espelha /workspace/quant-maturity/consulta-20261205/features.py (paridade testada em tests/consulta/features.test.ts).
export const CONSULTA_DESIGN_SHA256 = "b2c66ca2af59f8d634c94dc98b1a52c673d4299481801b6a9f3d3f8674a6d3a7";
export const CONSULTA_WARM = 776; // índice mínimo: SMA200 + percentil de vol20 em 756 pregões
export const CONSULTA_HORIZONS = [5, 10, 20] as const;
export const CONSULTA_ATR_K = 2;
export const FINAL_MIN_AGE_MS = 18 * 3600_000; // barra diária final = fechamento + 18h (regra do NS3/diário EUA)
export const CONSULTA_SYMBOLS = {
  B3: ["BBAS3", "BBDC4", "BOVA11", "ELET3", "ITUB4", "PETR4", "PRIO3", "RENT3", "SBSP3", "SUZB3", "VALE3", "WEGE3"],
  US: ["SPY", "QQQ"],
} as const;
// Barras suspeitas (DESIGN.md §1): datas locais do mercado.
export const SUSPECT_DATES: Record<string, string[]> = {
  BBAS3: ["2026-10-26"], BBDC4: ["2009-05-29", "2026-10-26"], BOVA11: ["2026-10-26"], ELET3: ["2026-10-26"], ITUB4: ["2026-10-26"],
  PETR4: ["2026-10-26"], PRIO3: ["2026-10-26"], RENT3: ["2026-10-26"], SBSP3: ["2026-10-26"], SUZB3: ["2026-10-26"], VALE3: ["2026-10-26"], WEGE3: ["2026-10-26"],
};

export type Bar = { ts: string; open: number; high: number; low: number; close: number; volume: number };
export type RsiBucket = "sobrevendido" | "neutro" | "sobrecomprado";
export type VolBucket = "baixa" | "media" | "alta";
export type Regime = "alta" | "baixa";
export type FeatureState = {
  regime: Regime; rsi: number; rsiBucket: RsiBucket; volPct: number; volBucket: VolBucket; cell: string;
  sma200: number; sma50: number; atr: number; ret20: number; vol20: number;
};

export const isFillerBar = (b: Bar) => !(b.volume > 0) && b.open === b.high && b.high === b.low && b.low === b.close;

export function localDate(ts: string, market: "B3" | "US"): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: market === "US" ? "America/New_York" : "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ts));
}

/** Barras diárias finais, sem preenchimento (volume 0 e O=H=L=C), em ordem crescente. */
export function finalBars(rows: readonly { ts: string; open: unknown; high: unknown; low: unknown; close: unknown; volume: unknown }[], nowMs: number): Bar[] {
  return rows
    .map((r) => ({ ts: new Date(r.ts).toISOString(), open: Number(r.open), high: Number(r.high), low: Number(r.low), close: Number(r.close), volume: Number(r.volume ?? 0) }))
    .filter((b) => [b.open, b.high, b.low, b.close].every(Number.isFinite) && nowMs - Date.parse(b.ts) >= FINAL_MIN_AGE_MS && !isFillerBar(b))
    .sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
}

/** RSI(14) de Wilder; 1ª média = média simples das 14 primeiras variações (valor a partir do índice 14). */
export function rsi14(c: readonly number[]): (number | null)[] {
  const n = c.length, out: (number | null)[] = new Array(n).fill(null);
  if (n < 15) return out;
  let ag = 0, al = 0;
  for (let i = 1; i <= 14; i++) { const ch = c[i]! - c[i - 1]!; ag += Math.max(ch, 0); al += Math.max(-ch, 0); }
  ag /= 14; al /= 14;
  out[14] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
  for (let i = 15; i < n; i++) {
    const ch = c[i]! - c[i - 1]!;
    ag = (ag * 13 + Math.max(ch, 0)) / 14; al = (al * 13 + Math.max(-ch, 0)) / 14;
    out[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
  }
  return out;
}

/** ATR(14) de Wilder; 1º valor = média simples dos TR 1..14 (índice 14). */
export function atr14(h: readonly number[], l: readonly number[], c: readonly number[]): (number | null)[] {
  const n = c.length, out: (number | null)[] = new Array(n).fill(null);
  if (n < 15) return out;
  const tr = (i: number) => (i === 0 ? h[0]! - l[0]! : Math.max(h[i]! - l[i]!, Math.abs(h[i]! - c[i - 1]!), Math.abs(l[i]! - c[i - 1]!)));
  let a = 0;
  for (let i = 1; i <= 14; i++) a += tr(i);
  a /= 14; out[14] = a;
  for (let i = 15; i < n; i++) { a = (a * 13 + tr(i)) / 14; out[i] = a; }
  return out;
}

export const rsiBucket = (r: number): RsiBucket => (r < 30 ? "sobrevendido" : r > 70 ? "sobrecomprado" : "neutro");
export const volBucket = (p: number): VolBucket => (p < 1 / 3 ? "baixa" : p <= 2 / 3 ? "media" : "alta");

/** Features em cada índice ≥ CONSULTA_WARM (null antes). */
export function featureSeries(bars: readonly Bar[]): (FeatureState | null)[] {
  const n = bars.length;
  const c = bars.map((b) => b.close), h = bars.map((b) => b.high), l = bars.map((b) => b.low);
  const r = rsi14(c), a = atr14(h, l, c);
  const lr: number[] = new Array(n).fill(NaN);
  for (let i = 1; i < n; i++) lr[i] = Math.log(c[i]! / c[i - 1]!);
  const vol: number[] = new Array(n).fill(NaN);
  for (let i = 20; i < n; i++) {
    let m = 0; for (let k = i - 19; k <= i; k++) m += lr[k]!; m /= 20;
    let s = 0; for (let k = i - 19; k <= i; k++) s += (lr[k]! - m) ** 2;
    vol[i] = Math.sqrt(s / 19);
  }
  const cs: number[] = [0]; for (let i = 0; i < n; i++) cs.push(cs[i]! + c[i]!);
  const out: (FeatureState | null)[] = new Array(n).fill(null);
  for (let i = CONSULTA_WARM; i < n; i++) {
    let le = 0; for (let k = i - 755; k <= i; k++) if (vol[k]! <= vol[i]!) le++;
    const volPct = le / 756;
    const sma200 = (cs[i + 1]! - cs[i - 199]!) / 200, sma50 = (cs[i + 1]! - cs[i - 49]!) / 50;
    const regime: Regime = c[i]! > sma200 ? "alta" : "baixa";
    const rsi = r[i]!, rb = rsiBucket(rsi), vb = volBucket(volPct);
    out[i] = { regime, rsi, rsiBucket: rb, volPct, volBucket: vb, cell: `${regime}|${rb}|${vb}`, sma200, sma50, atr: a[i]!, ret20: c[i]! / c[i - 20]! - 1, vol20: vol[i]! };
  }
  return out;
}

export function currentState(bars: readonly Bar[]): FeatureState | null {
  if (bars.length <= CONSULTA_WARM) return null;
  return featureSeries(bars).at(-1) ?? null;
}

/** Barras suspeitas dentro da janela usada no cálculo (últimas CONSULTA_WARM+1 barras). */
export function suspectInWindow(symbol: string, market: "B3" | "US", bars: readonly Bar[]): { date: string; barsAgo: number }[] {
  const s = new Set(SUSPECT_DATES[symbol] ?? []);
  const out: { date: string; barsAgo: number }[] = [];
  const start = Math.max(0, bars.length - (CONSULTA_WARM + 1));
  for (let i = start; i < bars.length; i++) { const d = localDate(bars[i]!.ts, market); if (s.has(d)) out.push({ date: d, barsAgo: bars.length - 1 - i }); }
  return out;
}
