// Maturidade de setup (setup_maturity / v_setup_maturity_latest): rótulos, tons e agregações puras
// usados pela tela Maturidade e pelos badges em sinais e carteiras virtuais. Somente leitura.
export type MaturityStage = "embrionario" | "em_observacao" | "inconclusivo" | "candidato" | "maduro" | "degradado";
export type MaturityTone = "muted" | "info" | "neutral" | "good" | "strong" | "bad";

export const STAGE_META: Record<MaturityStage, { label: string; tone: MaturityTone; rank: number }> = {
  maduro: { label: "Maduro", tone: "strong", rank: 0 },
  candidato: { label: "Candidato", tone: "good", rank: 1 },
  inconclusivo: { label: "Inconclusivo", tone: "neutral", rank: 2 },
  em_observacao: { label: "Em observação", tone: "info", rank: 3 },
  embrionario: { label: "Embrionário", tone: "muted", rank: 4 },
  degradado: { label: "Degradado", tone: "bad", rank: 5 },
};

export function isStage(x: unknown): x is MaturityStage {
  return typeof x === "string" && Object.prototype.hasOwnProperty.call(STAGE_META, x);
}

/** Candidato ou maduro aparecem em destaque; o resto é marcado "pesquisa". */
export function isProminent(stage: string | null | undefined) {
  return stage === "candidato" || stage === "maduro";
}

export function maturityTag(stage: string | null | undefined) {
  if (!isStage(stage)) return { label: "Sem maturidade", tone: "muted" as MaturityTone, research: true, stage: null };
  const m = STAGE_META[stage];
  return { label: m.label, tone: m.tone, research: !isProminent(stage), stage };
}

export function maturityKey(setupId: string | null | undefined, engineVersion: string | null | undefined, market: string | null | undefined, timeframe: string | null | undefined) {
  return [setupId ?? "", engineVersion ?? "", market ?? "", timeframe ?? ""].join("|");
}

export type MaturityRow = { setup_id: string; engine_version: string; market: string; timeframe: string; stage: string; setup_code?: string | null; reason?: string | null };
export function indexMaturity<T extends MaturityRow>(rows: T[]) {
  return new Map(rows.map((r) => [maturityKey(r.setup_id, r.engine_version, r.market, r.timeframe), r]));
}

/** Ordem padrão: destaque primeiro (maduro, candidato), depois os demais por estágio e N. */
export function sortMaturity<T extends { stage: string; n_hist?: number | null; market: string; timeframe: string; setup_code?: string | null }>(rows: T[]) {
  const rank = (s: string) => (isStage(s) ? STAGE_META[s].rank : 9);
  return [...rows].sort((a, b) => rank(a.stage) - rank(b.stage) || (b.n_hist ?? 0) - (a.n_hist ?? 0) || a.market.localeCompare(b.market) || a.timeframe.localeCompare(b.timeframe) || (a.setup_code ?? "").localeCompare(b.setup_code ?? ""));
}

export type Engine2ResultRow = {
  market: string; mode: string; e2_allowed: boolean; e2_block_reason: string | null; status: string;
  net_ret1: number | string | null; net_ret2: number | string | null;
};
type Agg = { n: number; sum: number; wins: number };
const add = (a: Agg, v: number | string | null) => { if (v === null || v === undefined) return; const x = Number(v); if (!Number.isFinite(x)) return; a.n++; a.sum += x; if (x > 0) a.wins++; };
const fin = (a: Agg) => ({ n: a.n, meanPct: a.n ? (a.sum / a.n) * 100 : null, winRatePct: a.n ? (a.wins / a.n) * 100 : null });

/** Comparação 1.0 vs 2.0 por mercado × modo. "Concordância" = % das decisões do 1.0 que o 2.0 também aceita. */
export function summarizeEngine2(rows: Engine2ResultRow[]) {
  const groups = new Map<string, Engine2ResultRow[]>();
  for (const r of rows) { const k = `${r.market}|${r.mode}`; groups.set(k, [...(groups.get(k) ?? []), r]); }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, rs]) => {
    const [market = "", mode = ""] = k.split("|");
    const e1: Agg = { n: 0, sum: 0, wins: 0 }, e2: Agg = { n: 0, sum: 0, wins: 0 }, avoided: Agg = { n: 0, sum: 0, wins: 0 };
    const blockedBy: Record<string, number> = {};
    let allowed = 0, open = 0, excluded = 0;
    for (const r of rs) {
      if (r.e2_allowed) allowed++;
      if (r.e2_block_reason) blockedBy[r.e2_block_reason] = (blockedBy[r.e2_block_reason] ?? 0) + 1;
      if (r.status === "open") open++;
      if (r.status === "excluded") excluded++;
      if (r.status === "excluded") continue;
      add(e1, r.net_ret1);
      if (r.e2_allowed) add(e2, r.net_ret2); else add(avoided, r.net_ret1);
    }
    return { market, mode, decisions: rs.length, allowed, blocked: rs.length - allowed, agreementPct: rs.length ? (allowed / rs.length) * 100 : null, blockedBy, open, excluded, e1: fin(e1), e2: fin(e2), avoidedByE2: fin(avoided) };
  });
}
