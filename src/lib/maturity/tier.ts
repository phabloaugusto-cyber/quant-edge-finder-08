// Faixas de uso (fast-track) — função pura, sem acesso a banco. Não altera o Engine 1.0 nem bloqueia sinais:
// só classifica cada célula setup × engine × mercado × timeframe para orientar o uso.
//   pesquisa    — não operar;
//   pre_piloto  — passou no hold-out; aguardando N forward mínimo;
//   piloto      — hold-out + forward consistente (bayesiano) + qualidade de dado ok: operar com tamanho reduzido;
//   pleno       — regra de maturidade vigente ("maduro").
export const TIER_RULES_VERSION = "tier-1.0";
export const TIER_HOLM_ALPHA = 0.05;
export const TIER_FWD_MIN = 10;
export const TIER_PRIOR_VAR_INFLATION = 4;
export const TIER_Z = 1.96;

export type UsageTier = "pesquisa" | "pre_piloto" | "piloto" | "pleno";

export const TIER_META: Record<UsageTier, { label: string; order: number }> = {
  pleno: { label: "Pleno", order: 0 },
  piloto: { label: "Piloto (tamanho reduzido)", order: 1 },
  pre_piloto: { label: "Pré-piloto", order: 2 },
  pesquisa: { label: "Pesquisa (não operar)", order: 3 },
};

export interface HoldoutCell {
  n: number;
  baseMeanPct: number;
  baseSdPct: number;
  holmPBase: number;
  stressCiLoPct: number;
  firstHalfMeanPct: number | null;
  secondHalfMeanPct: number | null;
  cutoffDate: string;
}

export interface TierInput {
  stage: string;
  nFwd: number;
  fwdMeanPct: number | null;
  fwdCiLoPct: number | null;
  dqBlocked: boolean;
  /** existe registro forward (candidate_outcomes) para este mercado/timeframe? */
  forwardTracked: boolean;
  holdout: HoldoutCell | null;
}

export interface TierResult {
  tier: UsageTier;
  reason: string;
  fwdProgress: number;
  fwdRequired: number;
  holdoutPass: boolean;
  posteriorMeanPct: number | null;
  posteriorLoPct: number | null;
}

const r2 = (x: number) => (Math.round(x * 100) / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const r3 = (x: number) => (Math.round(x * 1000) / 1000).toLocaleString("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 });

/** Falhas do critério histórico (hold-out). Lista vazia = passou. */
export function holdoutFailures(h: HoldoutCell): string[] {
  const f: string[] = [];
  if (!(h.holmPBase < TIER_HOLM_ALPHA)) f.push(`p ajustado (Holm) ${r3(h.holmPBase)} ≥ 0,05`);
  if (!(h.stressCiLoPct > 0)) f.push(`IC95 inferior sob custo de estresse ${r2(h.stressCiLoPct)}% ≤ 0`);
  if (h.firstHalfMeanPct == null || !(h.firstHalfMeanPct > 0)) f.push(`1ª metade com média ${h.firstHalfMeanPct == null ? "n/d" : r2(h.firstHalfMeanPct) + "%"} ≤ 0`);
  if (h.secondHalfMeanPct == null || !(h.secondHalfMeanPct > 0)) f.push(`2ª metade com média ${h.secondHalfMeanPct == null ? "n/d" : r2(h.secondHalfMeanPct) + "%"} ≤ 0`);
  return f;
}

/**
 * Normal-normal: prior = média do hold-out com variância (dp²/n) inflada ×4 (desconta o histórico);
 * verossimilhança = média forward com variância dp_fwd²/n_fwd (dp_fwd derivado do IC95 forward).
 */
export function posteriorForward(h: HoldoutCell, nFwd: number, fwdMeanPct: number, fwdCiLoPct: number) {
  if (!(h.n > 1) || !(h.baseSdPct > 0) || !(nFwd > 1)) return null;
  const priorVar = (TIER_PRIOR_VAR_INFLATION * h.baseSdPct ** 2) / h.n;
  const fwdSe = (fwdMeanPct - fwdCiLoPct) / TIER_Z;
  if (!Number.isFinite(fwdSe) || fwdSe <= 0) return null;
  const likVar = fwdSe ** 2;
  const postVar = 1 / (1 / priorVar + 1 / likVar);
  const postMean = postVar * (h.baseMeanPct / priorVar + fwdMeanPct / likVar);
  return { meanPct: postMean, loPct: postMean - TIER_Z * Math.sqrt(postVar) };
}

export function computeUsageTier(x: TierInput): TierResult {
  const base = { fwdProgress: Math.max(0, Math.min(x.nFwd, TIER_FWD_MIN)), fwdRequired: TIER_FWD_MIN, posteriorMeanPct: null, posteriorLoPct: null };
  if (x.stage === "maduro" && !x.dqBlocked) {
    return { ...base, tier: "pleno", holdoutPass: x.holdout ? holdoutFailures(x.holdout).length === 0 : false, reason: "Maduro pela regra vigente (histórico candidato + forward N ≥ 30 com IC95 inferior > 0)." };
  }
  if (!x.holdout) {
    return { ...base, tier: "pesquisa", holdoutPass: false, reason: "Sem avaliação hold-out para esta célula (o hold-out existe só para Engine 1.0 diário; não há intradiário anterior ao período já visto no sistema). Não operar." };
  }
  const fails = holdoutFailures(x.holdout);
  if (fails.length) {
    return { ...base, tier: "pesquisa", holdoutPass: false, reason: `Hold-out (antes de ${x.holdout.cutoffDate}) não passa: ${fails.join("; ")}. Não operar.` };
  }
  if (x.dqBlocked) {
    return { ...base, tier: "pesquisa", holdoutPass: true, reason: "Hold-out aprovado, mas bloqueado pela qualidade de dado. Não operar até o alerta crítico ser resolvido." };
  }
  if (x.nFwd < TIER_FWD_MIN) {
    const track = x.forwardTracked ? "" : " Atenção: hoje não há registro forward para este mercado/timeframe, então o progresso não avança até isso existir.";
    return { ...base, tier: "pre_piloto", holdoutPass: true, reason: `Hold-out aprovado (Holm p ${r3(x.holdout.holmPBase)}; IC95 inferior sob estresse ${r2(x.holdout.stressCiLoPct)}%). Aguardando N forward: ${x.nFwd}/${TIER_FWD_MIN}.${track}` };
  }
  const post = x.fwdMeanPct == null || x.fwdCiLoPct == null ? null : posteriorForward(x.holdout, x.nFwd, x.fwdMeanPct, x.fwdCiLoPct);
  if (!post) {
    return { ...base, tier: "pesquisa", holdoutPass: true, reason: `Hold-out aprovado e N forward ${x.nFwd}, mas sem dispersão forward para o teste bayesiano. Não operar.` };
  }
  if (post.loPct > 0) {
    return { ...base, tier: "piloto", holdoutPass: true, posteriorMeanPct: post.meanPct, posteriorLoPct: post.loPct, reason: `Piloto (tamanho reduzido): hold-out aprovado e forward N ${x.nFwd} consistente (posterior ${r2(post.meanPct)}%, IC95 inferior ${r2(post.loPct)}% > 0).` };
  }
  return { ...base, tier: "pesquisa", holdoutPass: true, posteriorMeanPct: post.meanPct, posteriorLoPct: post.loPct, reason: `Hold-out aprovado, mas o forward (N ${x.nFwd}, média ${r2(x.fwdMeanPct ?? 0)}%) não confirma: posterior IC95 inferior ${r2(post.loPct)}% ≤ 0. Não operar.` };
}

export const tierKey = (setupId: string | null, engine: string | null, market: string | null, timeframe: string | null) => `${setupId ?? ""}|${engine ?? ""}|${market ?? ""}|${timeframe ?? ""}`;
