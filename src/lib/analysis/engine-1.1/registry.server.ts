import type { Json } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { loadFrozenEngineConfig } from "@/lib/engine-registry.server";
import { ENGINE_1_1_VERSION, SCORE_1_1_CALC_VERSION } from "./scoring";

export async function ensureEngine11Frozen(): Promise<void> {
  const { data: existing } = await supabaseAdmin
    .from("engine_versions")
    .select("version")
    .eq("version", ENGINE_1_1_VERSION)
    .maybeSingle();
  if (existing) return;

  const baseline = await loadFrozenEngineConfig("1.0");
  if (!baseline) throw new Error("A configuração congelada do Engine 1.0 não foi encontrada.");
  const { data: setups } = await supabaseAdmin
    .from("setups")
    .select("code, name, timeframes, allowed_regimes, is_active")
    .order("code");

  const config = {
    ...baseline,
    engine_version: ENGINE_1_1_VERSION,
    score_version: SCORE_1_1_CALC_VERSION,
    base_engine_version: "1.0",
    experimental: true,
    forward_validation_enabled: false,
    methodology: {
      history_min_sample: 10,
      insufficient_history: "SEM EVIDÊNCIA SUFICIENTE",
      negative_history: "EVIDÊNCIA NEGATIVA",
      setup_timeframe_source: "setups.timeframes",
      regime_direction_rule: "SEM EVIDÊNCIA SUFICIENTE",
      contextual_barrier_rule: "SEM EVIDÊNCIA SUFICIENTE",
      generic_barrier_penalty_applied: false,
    },
    setups_snapshot: setups ?? [],
  };

  const { error } = await supabaseAdmin.from("engine_versions").insert({
    version: ENGINE_1_1_VERSION,
    label: "Engine 1.1 Experimental",
    status: "frozen",
    is_active: false,
    config: config as unknown as NonNullable<Json>,
    notes: "Versão experimental isolada para replay comparativo. Não participa da Forward Validation.",
  });
  if (error) throw new Error(error.message);
}