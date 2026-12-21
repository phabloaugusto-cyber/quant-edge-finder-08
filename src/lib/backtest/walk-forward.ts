// WALK-FORWARD (S5) — funções puras: janelas, população, purga/embargo, custos e estatística.
//
// Engine 1.0 é congelado e não tem parâmetros ajustáveis: NÃO há etapa de ajuste.
// Uma única passada causal do replay-v2 (replay_outcomes) é particionada em janelas
// consecutivas para medir ESTABILIDADE no tempo. Nada aqui importa o núcleo do motor.
//
// Convenções:
//  - janela = [start, end) em UTC; a operação pertence à janela da ENTRADA (generated_at);
//  - purga: operação cuja saída (exit_ts) ocorre em/após `end` é descartada — assim nenhuma
//    janela contém resultado realizado na janela seguinte. O horizonte máximo da operação
//    (max_bars) é o embargo efetivo; `embargoBars` é registrado para auditoria;
//  - só episódios PRIMÁRIOS contam (continuação nunca), deduplicados por
//    (ativo, setup, direção, generated_at);
//  - custos round-trip em FRAÇÃO: base = política + spread base; estresse = 2x política + spread de estresse.

export const WF_VERSION = "wf-s5-1";

export interface WfOutcomeRow {
  id?: string;
  asset_id: string;
  setup_id: string | null;
  direction: string;
  generated_at: string;
  exit_ts: string | null;
  status: string;
  episode_role: string | null;
  entry_price: number | null;
  exit_price: number | null;
  result_r: number | null;
  decision_status: string | null;
  source: string;
  candles_available: number | null;
}

export interface WfAssetCost {
  /** custo da política, fração round-trip (ex.: 0.0005) */
  policyRt: number;
  /** spread base, fração round-trip */
  spreadBaseRt: number;
  /** spread de estresse, fração round-trip */
  spreadStressRt: number;
}

export interface WfExclusion { assetId: string; before: string; flag: string }
export interface WfFlagRange { assetId: string; from: string; to: string; flag: string }

export interface WfParams {
  testLenMonths: number;
  stepMonths: number;
  rangeStart: string; // ISO (UTC)
  rangeEnd: string;   // ISO (UTC), instante final dos dados
  warmupBars: number;
  embargoBars: number;
  nMinWindow: number;
  exclusions: WfExclusion[];
  flagRanges: WfFlagRange[];
}

export interface WfWindow { idx: number; start: string; end: string; partial: boolean }

const APPROVED = new Set(["APROVADO", "APROVADO COM RESSALVAS"]);

function addMonthsUtc(ms: number, months: number): number {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds());
}

/** Blocos consecutivos [start, end) de `testLenMonths`, avançando `stepMonths`, até cobrir `rangeEnd`. */
export function buildWindows(rangeStart: string, rangeEnd: string, testLenMonths: number, stepMonths: number): WfWindow[] {
  if (testLenMonths <= 0 || stepMonths <= 0) throw new Error("testLenMonths e stepMonths devem ser > 0");
  const s0 = Date.parse(rangeStart);
  const e0 = Date.parse(rangeEnd);
  if (!(e0 > s0)) throw new Error("rangeEnd deve ser posterior a rangeStart");
  const out: WfWindow[] = [];
  for (let k = 0, s = s0; s <= e0; k++, s = addMonthsUtc(s0, k * stepMonths)) {
    const e = addMonthsUtc(s, testLenMonths);
    out.push({ idx: k + 1, start: new Date(s).toISOString(), end: new Date(e).toISOString(), partial: e > e0 + 1 });
  }
  return out;
}

export function windowIndexOf(windows: WfWindow[], tsIso: string): number {
  const t = Date.parse(tsIso);
  for (let i = 0; i < windows.length; i++) {
    if (t >= Date.parse(windows[i]!.start) && t < Date.parse(windows[i]!.end)) return i;
  }
  return -1;
}

export function grossReturn(r: Pick<WfOutcomeRow, "direction" | "entry_price" | "exit_price">): number | null {
  const e = Number(r.entry_price);
  const x = Number(r.exit_price);
  if (!Number.isFinite(e) || !Number.isFinite(x) || e <= 0 || r.exit_price == null) return null;
  return r.direction === "short" ? (e - x) / e : (x - e) / e;
}

export function walkForwardSpreads(market: string, policyRt: number, spreadBaseRt: number, spreadStressRt: number) {
  const policyIncludesSpread = market === "B3" && policyRt >= 0.002;
  return {
    spreadBaseRt: policyIncludesSpread ? 0 : spreadBaseRt,
    spreadStressRt: policyIncludesSpread ? 0 : spreadStressRt,
  };
}

export function netReturns(gross: number, c: WfAssetCost): { base: number; stress: number } {
  return { base: gross - (c.policyRt + c.spreadBaseRt), stress: gross - (2 * c.policyRt + c.spreadStressRt) };
}

export function meanCi(xs: number[], z = 1.96): { n: number; mean: number | null; sd: number | null; lo: number | null; hi: number | null } {
  const n = xs.length;
  if (!n) return { n, mean: null, sd: null, lo: null, hi: null };
  const mean = xs.reduce((a, b) => a + b, 0) / n;
  if (n < 2) return { n, mean, sd: null, lo: null, hi: null };
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
  const h = (z * sd) / Math.sqrt(n);
  return { n, mean, sd, lo: mean - h, hi: mean + h };
}

/** Combina (n, média, dp amostral) de grupos sem perder exatidão. */
export function poolStats(groups: { n: number; mean: number | null; sd: number | null }[], z = 1.96) {
  const g = groups.filter((x) => x.n > 0 && x.mean != null);
  const N = g.reduce((a, x) => a + x.n, 0);
  if (!N) return { n: 0, mean: null as number | null, sd: null as number | null, lo: null as number | null, hi: null as number | null };
  const M = g.reduce((a, x) => a + x.n * (x.mean as number), 0) / N;
  if (N < 2) return { n: N, mean: M, sd: null, lo: null, hi: null };
  const ss = g.reduce((a, x) => a + (x.n - 1) * (x.sd ?? 0) ** 2 + x.n * ((x.mean as number) - M) ** 2, 0);
  const sd = Math.sqrt(ss / (N - 1));
  const h = (z * sd) / Math.sqrt(N);
  return { n: N, mean: M, sd, lo: M - h, hi: M + h };
}

function maxDrawdown(seq: number[]): number {
  let peak = 0, cum = 0, dd = 0;
  for (const x of seq) { cum += x; peak = Math.max(peak, cum); dd = Math.max(dd, peak - cum); }
  return dd;
}

export interface WfWindowResult {
  setup_id: string;
  window_idx: number;
  window_start: string;
  window_end: string;
  n_raw: number;
  n_independent: number;
  n_closed: number;
  n_crosses_boundary: number;
  n_embargo_dropped: number;
  n_excluded: number;
  n_approved: number;
  n_assets: number;
  gross_mean_pct: number | null;
  gross_sd_pct: number | null;
  net_policy_mean_pct: number | null;
  net_policy_sd_pct: number | null;
  net_policy_ci_lo_pct: number | null;
  net_policy_ci_hi_pct: number | null;
  net_stress_mean_pct: number | null;
  net_stress_sd_pct: number | null;
  net_stress_ci_lo_pct: number | null;
  net_stress_ci_hi_pct: number | null;
  hit_rate_net_pct: number | null;
  avg_r: number | null;
  max_dd_pts: number | null;
  profit_factor_net: number | null;
  window_valid: boolean;
  data_flags: string[];
}

const pct = (x: number | null) => (x == null ? null : Number((x * 100).toFixed(6)));

/**
 * Particiona as linhas do replay em janelas por setup, aplicando aquecimento, exclusões,
 * episódio primário, deduplicação, purga e custos. Devolve uma linha por (setup, janela)
 * com pelo menos um sinal bruto.
 */
export function computeWindows(rows: WfOutcomeRow[], costs: Record<string, WfAssetCost>, p: WfParams): WfWindowResult[] {
  const windows = buildWindows(p.rangeStart, p.rangeEnd, p.testLenMonths, p.stepMonths);
  type Acc = { raw: number; excluded: number; primaries: WfOutcomeRow[]; flags: Set<string> };
  const acc = new Map<string, Acc>();
  const keyOf = (setup: string, w: number) => `${setup}|${w}`;
  for (const r of rows) {
    if (r.source !== "signal" || !r.setup_id) continue;
    if ((r.candles_available ?? 0) < p.warmupBars) continue;
    const w = windowIndexOf(windows, r.generated_at);
    if (w < 0) continue;
    const k = keyOf(r.setup_id, w);
    const a = acc.get(k) ?? { raw: 0, excluded: 0, primaries: [], flags: new Set<string>() };
    acc.set(k, a);
    const ex = p.exclusions.find((e) => e.assetId === r.asset_id && Date.parse(r.generated_at) < Date.parse(e.before));
    if (ex) { if (r.episode_role === "primary") a.excluded += 1; a.flags.add(ex.flag); continue; }
    a.raw += 1;
    if (r.episode_role === "primary") a.primaries.push(r);
  }
  const out: WfWindowResult[] = [];
  for (const [k, a] of acc) {
    const [setupId, wStr] = k.split("|");
    const win = windows[Number(wStr)]!;
    const endMs = Date.parse(win.end);
    const seen = new Set<string>();
    const indep: WfOutcomeRow[] = [];
    for (const r of a.primaries.sort((x, y) => x.generated_at.localeCompare(y.generated_at))) {
      const dk = `${r.asset_id}|${r.direction}|${Date.parse(r.generated_at)}`;
      if (seen.has(dk)) continue;
      seen.add(dk);
      indep.push(r);
    }
    let crosses = 0, dropped = 0;
    const gross: number[] = [], base: number[] = [], stress: number[] = [], rs: number[] = [];
    const assets = new Set<string>();
    let approved = 0;
    for (const r of indep) {
      for (const f of p.flagRanges) {
        const t = Date.parse(r.generated_at);
        if (f.assetId === r.asset_id && t >= Date.parse(f.from) && t <= Date.parse(f.to)) a.flags.add(f.flag);
      }
      const exitMs = r.exit_ts ? Date.parse(r.exit_ts) : Number.POSITIVE_INFINITY;
      if (exitMs >= endMs) { crosses += 1; dropped += 1; continue; }
      if (r.status !== "closed") continue;
      const g = grossReturn(r);
      const c = costs[r.asset_id];
      if (g == null || !c) continue;
      const n = netReturns(g, c);
      gross.push(g); base.push(n.base); stress.push(n.stress);
      if (r.result_r != null && Number.isFinite(Number(r.result_r))) rs.push(Number(r.result_r));
      assets.add(r.asset_id);
      if (r.decision_status && APPROVED.has(r.decision_status)) approved += 1;
    }
    const G = meanCi(gross), B = meanCi(base), S = meanCi(stress);
    const wins = base.filter((x) => x > 0).reduce((s, x) => s + x, 0);
    const losses = -base.filter((x) => x < 0).reduce((s, x) => s + x, 0);
    const valid = base.length >= p.nMinWindow;
    const flags = new Set(a.flags);
    if (win.partial) flags.add("PARTIAL_WINDOW");
    if (!valid) flags.add("LOW_N");
    out.push({
      setup_id: setupId!,
      window_idx: win.idx,
      window_start: win.start,
      window_end: win.end,
      n_raw: a.raw,
      n_independent: indep.length,
      n_closed: base.length,
      n_crosses_boundary: crosses,
      n_embargo_dropped: dropped,
      n_excluded: a.excluded,
      n_approved: approved,
      n_assets: assets.size,
      gross_mean_pct: pct(G.mean), gross_sd_pct: pct(G.sd),
      net_policy_mean_pct: pct(B.mean), net_policy_sd_pct: pct(B.sd), net_policy_ci_lo_pct: pct(B.lo), net_policy_ci_hi_pct: pct(B.hi),
      net_stress_mean_pct: pct(S.mean), net_stress_sd_pct: pct(S.sd), net_stress_ci_lo_pct: pct(S.lo), net_stress_ci_hi_pct: pct(S.hi),
      hit_rate_net_pct: base.length ? Number(((base.filter((x) => x > 0).length / base.length) * 100).toFixed(4)) : null,
      avg_r: rs.length ? Number((rs.reduce((s, x) => s + x, 0) / rs.length).toFixed(6)) : null,
      max_dd_pts: base.length ? Number((maxDrawdown(base) * 100).toFixed(6)) : null,
      profit_factor_net: losses > 0 ? Number((wins / losses).toFixed(6)) : null,
      window_valid: valid,
      data_flags: [...flags].sort(),
    });
  }
  return out.sort((x, y) => x.setup_id.localeCompare(y.setup_id) || x.window_idx - y.window_idx);
}

/** Resumo por setup a partir das janelas (exato: combina n/média/dp). */
export function summarizeCell(ws: WfWindowResult[]) {
  const valid = ws.filter((w) => w.window_valid);
  const base = poolStats(ws.map((w) => ({ n: w.n_closed, mean: w.net_policy_mean_pct, sd: w.net_policy_sd_pct })));
  const stress = poolStats(ws.map((w) => ({ n: w.n_closed, mean: w.net_stress_mean_pct, sd: w.net_stress_sd_pct })));
  return {
    n_closed: base.n,
    n_windows: ws.length,
    n_windows_valid: valid.length,
    n_windows_pos: valid.filter((w) => (w.net_policy_mean_pct ?? 0) > 0).length,
    n_windows_pos_stress: valid.filter((w) => (w.net_stress_mean_pct ?? 0) > 0).length,
    base,
    stress,
  };
}
