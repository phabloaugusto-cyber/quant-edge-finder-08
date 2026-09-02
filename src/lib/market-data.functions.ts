import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { IngestTimeframe } from "@/lib/market-data/types";

/** Executa a ingestão manualmente. Somente administradores. */
export const ingestCandlesNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { symbols?: string[]; timeframes?: IngestTimeframe[] } | undefined) => input ?? {})
  .handler(async ({ data, context }) => {
    const { data: isAdmin } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (!isAdmin) throw new Error("Apenas administradores podem executar a ingestão.");

    const { runIngestion } = await import("@/lib/market-data/ingest.server");
    return runIngestion({
      trigger: "manual",
      symbols: data.symbols ?? [],
      timeframes: data.timeframes ?? [],
    });
  });

/** Reavalia o atraso das séries sem chamar o provedor. */
export const refreshDataStaleness = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { refreshStaleness } = await import("@/lib/market-data/ingest.server");
    await refreshStaleness();
    return { ok: true };
  });
