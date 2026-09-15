// Operação do Teste Histórico pela interface — nenhum comando técnico exigido.
// Toda a execução acontece no servidor; o Engine 1.0 permanece congelado.

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export interface BacktestPlanInput {
  symbols: string[];
  timeframes: string[];
  periodStart: string;
  periodEnd: string;
}

export const estimateBacktestFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: BacktestPlanInput) => d)
  .handler(async ({ data }) => {
    const { estimateBacktest } = await import("@/lib/backtest/replay.server");
    return estimateBacktest(data);
  });

export const createBacktestRunFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: BacktestPlanInput & { label: string; qualityMode: "all" | "good_only"; oosStart: string | null }) => d,
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { ENGINE_VERSION } = await import("@/lib/analysis/scoring");
    const { data: row, error } = await supabaseAdmin
      .from("backtest_runs")
      .insert({
        label: data.label,
        engine_version: ENGINE_VERSION,
        period_start: data.periodStart,
        period_end: data.periodEnd,
        oos_start: data.oosStart,
        symbols: data.symbols,
        timeframes: data.timeframes,
        quality_mode: data.qualityMode,
        status: "pending",
        stage: "Carregando candles",
        created_by: context.userId,
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return { runId: row.id };
  });

export const createComparisonRunFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: BacktestPlanInput & { label: string; qualityMode: "all" | "good_only"; oosStart: string | null }) => d,
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { ensureEngine11Frozen } = await import("@/lib/analysis/engine-1.1/registry.server");
    await ensureEngine11Frozen();
    const comparisonId = crypto.randomUUID();
    const common = {
      period_start: data.periodStart,
      period_end: data.periodEnd,
      oos_start: data.oosStart,
      symbols: data.symbols,
      timeframes: data.timeframes,
      quality_mode: data.qualityMode,
      status: "pending",
      stage: "Carregando candles",
      created_by: context.userId,
      comparison_id: comparisonId,
    };
    const { data: rows, error } = await supabaseAdmin
      .from("backtest_runs")
      .insert([
        { ...common, label: `${data.label} · Engine 1.0`, engine_version: "1.0", comparison_role: "baseline" },
        { ...common, label: `${data.label} · Engine 1.1 experimental`, engine_version: "1.1", comparison_role: "experimental" },
      ])
      .select("id, engine_version");
    if (error) throw new Error(error.message);
    const baselineRunId = rows?.find((row) => row.engine_version === "1.0")?.id;
    const experimentalRunId = rows?.find((row) => row.engine_version === "1.1")?.id;
    if (!baselineRunId || !experimentalRunId) throw new Error("Não foi possível criar a comparação pareada.");
    return { comparisonId, baselineRunId, experimentalRunId };
  });

export const stepBacktestFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { runId: string }) => d)
  .handler(async ({ data }) => {
    const { stepBacktest } = await import("@/lib/backtest/replay.server");
    return stepBacktest(data.runId);
  });
