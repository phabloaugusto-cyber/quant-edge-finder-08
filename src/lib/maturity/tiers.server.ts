// Grava a faixa de uso (tier-1.0) de cada célula de um recálculo de maturidade. Só INSERT em setup_usage_tiers;
// idempotente por maturity_run_id. Não lê nem altera o Engine 1.0, sinais ou carteiras.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { computeUsageTier, tierKey, TIER_RULES_VERSION, type HoldoutCell } from "./tier";

export const HOLDOUT_METHOD_VERSION = "holdout-2";
// Células com registro forward ativo mesmo antes do 1º desfecho fechado (diário dos EUA: job us_daily_final).
export const FORWARD_RECORDED_CELLS: readonly string[] = ["US|1d"];
const num = (v: unknown): number | null => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));

export async function applyUsageTiers(maturityRunId: string) {
  const { data: existing, error: eErr } = await supabaseAdmin.from("setup_usage_tiers").select("id").eq("maturity_run_id", maturityRunId).limit(1);
  if (eErr) throw new Error(eErr.message);
  if ((existing ?? []).length) return { ok: true, skipped: "already_applied", maturityRunId };

  const { data: rows, error: mErr } = await supabaseAdmin.from("setup_maturity")
    .select("id, run_id, as_of_date, setup_id, setup_code, engine_version, market, timeframe, stage, n_fwd, fwd_net_mean_pct, fwd_net_ci_lo_pct, dq_blocked")
    .eq("run_id", maturityRunId);
  if (mErr) throw new Error(mErr.message);
  const { data: hold, error: hErr } = await supabaseAdmin.from("setup_holdout_results").select("*").eq("method_version", HOLDOUT_METHOD_VERSION);
  if (hErr) throw new Error(hErr.message);

  const holdout = new Map<string, HoldoutCell>();
  for (const h of hold ?? []) {
    const n = num(h.n), mean = num(h.base_mean_pct), sd = num(h.base_sd_pct), holm = num(h.holm_p_base), slo = num(h.stress_ci_lo_pct);
    if (n == null || mean == null || sd == null || holm == null || slo == null) continue;
    holdout.set(tierKey(h.setup_id, h.engine_version, h.market, h.timeframe), {
      n, baseMeanPct: mean, baseSdPct: sd, holmPBase: holm, stressCiLoPct: slo,
      firstHalfMeanPct: num(h.h1_mean_pct), secondHalfMeanPct: num(h.h2_mean_pct), cutoffDate: String(h.cutoff_date),
    });
  }
  // "registro forward existe" = alguma célula do mesmo mercado/timeframe já tem N forward > 0
  const tracked = new Set([...FORWARD_RECORDED_CELLS, ...(rows ?? []).filter((r) => (num(r.n_fwd) ?? 0) > 0).map((r) => `${r.market}|${r.timeframe}`)]);

  const inserts = (rows ?? []).map((r) => {
    const h = holdout.get(tierKey(r.setup_id, r.engine_version, r.market, r.timeframe)) ?? null;
    const t = computeUsageTier({
      stage: String(r.stage), nFwd: num(r.n_fwd) ?? 0, fwdMeanPct: num(r.fwd_net_mean_pct), fwdCiLoPct: num(r.fwd_net_ci_lo_pct),
      dqBlocked: r.dq_blocked === true, forwardTracked: tracked.has(`${r.market}|${r.timeframe}`), holdout: h,
    });
    return {
      maturity_run_id: maturityRunId, maturity_id: r.id, as_of_date: r.as_of_date, rules_version: TIER_RULES_VERSION,
      holdout_method_version: h ? HOLDOUT_METHOD_VERSION : null,
      setup_id: r.setup_id, setup_code: r.setup_code, engine_version: r.engine_version, market: r.market, timeframe: r.timeframe,
      usage_tier: t.tier, reason: t.reason, holdout_pass: t.holdoutPass, fwd_progress: t.fwdProgress, fwd_required: t.fwdRequired,
      posterior_mean_pct: t.posteriorMeanPct, posterior_lo_pct: t.posteriorLoPct,
    };
  });
  if (inserts.length) {
    const { error } = await supabaseAdmin.from("setup_usage_tiers").insert(inserts);
    if (error) throw new Error(error.message);
  }
  const count = (tier: string) => inserts.filter((i) => i.usage_tier === tier).length;
  return { ok: true, maturityRunId, rows: inserts.length, pesquisa: count("pesquisa"), pre_piloto: count("pre_piloto"), piloto: count("piloto"), pleno: count("pleno") };
}
