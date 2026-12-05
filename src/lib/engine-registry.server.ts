// Registro imutável das versões do motor.
// A configuração completa de uma versão é gravada UMA única vez (no primeiro
// ciclo executado com aquela versão) e nunca mais é sobrescrita.

import type { Json } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export interface FrozenEngine {
  version: string;
  label: string;
  frozen_at: string;
  validation_started_at: string;
  is_active: boolean;
  config: Record<string, unknown>;
  notes: string | null;
}

/** Congela a configuração da versão informada, se ainda não existir. */
export async function freezeEngineVersion(
  version: string,
  config: Record<string, unknown>,
  notes?: string,
): Promise<void> {
  const { data: existing } = await supabaseAdmin
    .from("engine_versions")
    .select("version")
    .eq("version", version)
    .maybeSingle();
  if (existing) return; // já congelada: jamais sobrescrever

  await supabaseAdmin.from("engine_versions").insert({
    version,
    label: `Engine ${version}`,
    status: "frozen",
    is_active: true,
    config: config as unknown as NonNullable<Json>,
    notes: notes ?? "Configuração congelada para Forward Validation.",
  });
}

/**
 * Configuração CONGELADA da versão informada. O backtest lê daqui (e nunca de
 * `system_settings`) para testar o motor exatamente como ele foi congelado,
 * mesmo que parâmetros atuais tenham sido alterados depois.
 */
export async function loadFrozenEngineConfig(version: string): Promise<Record<string, unknown> | null> {
  const { data } = await supabaseAdmin
    .from("engine_versions")
    .select("config")
    .eq("version", version)
    .maybeSingle();
  return (data?.config as Record<string, unknown> | undefined) ?? null;
}
