import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Executa o ciclo analítico completo sobre os candles reais. Admin apenas. */
export const runAnalysisNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { symbols?: string[]; timeframes?: string[] } | undefined) => input ?? {})
  .handler(async ({ data, context }) => {
    const { data: isAdmin } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (!isAdmin) throw new Error("Apenas administradores podem executar a análise.");

    const { runAnalysis } = await import("@/lib/analysis/engine.server");
    const result = await runAnalysis({
      trigger: "manual",
      symbols: data.symbols ?? [],
      timeframes: data.timeframes ?? [],
    });
    return {
      runId: result.runId,
      engineVersion: result.engineVersion,
      indicatorsComputed: result.indicatorsComputed,
      regimesComputed: result.regimesComputed,
      funnel: result.funnel,
      insufficientData: result.insufficientData,
      candidates: result.candidates,
    };
  });
