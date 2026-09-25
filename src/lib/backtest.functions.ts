// Operação do Teste Histórico pela interface — nenhum comando técnico exigido.
// Toda a execução acontece no servidor; o Engine 1.0 permanece congelado.

import { createServerFn } from "@tanstack/react-start";

export interface BacktestPlanInput {
  market?: "B3" | "US";
  symbols: string[];
  timeframes: string[];
  periodStart: string;
  periodEnd: string;
}

export const estimateBacktestFn = createServerFn({ method: "POST" })
  .inputValidator((d: BacktestPlanInput) => d)
  .handler(async ({ data }) => {
    if (data.market === "US") {
      if (data.symbols.some((s) => !["SPY", "QQQ"].includes(s)) || data.timeframes.some((tf) => !["15m", "1h"].includes(tf))) throw new Error("Pesquisa US aceita somente SPY/QQQ em 15m/1h.");
    }
    const { estimateBacktest } = await import("@/lib/backtest/replay.server");
    return estimateBacktest(data);
  });

export const createBacktestRunFn = createServerFn({ method: "POST" })
  .inputValidator(
    (d: BacktestPlanInput & { label: string; qualityMode: "all" | "good_only"; oosStart: string | null }) => d,
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const market = data.market === "US" ? "US" : "B3";
    const allowed = market === "US" ? ["SPY", "QQQ"] : null;
    if (!data.symbols.length || (allowed && (data.symbols.some((s) => !allowed.includes(s)) || data.timeframes.some((tf) => !["15m", "1h"].includes(tf))))) throw new Error("Seleção inválida para o mercado escolhido.");
    const { data: assets } = await supabaseAdmin.from("assets").select("symbol").eq("market", market).in("symbol", data.symbols);
    if (assets?.length !== new Set(data.symbols).size) throw new Error("Não é permitido misturar mercados no mesmo teste.");
    const { ENGINE_VERSION } = await import("@/lib/analysis/scoring");
    const { data: row, error } = await supabaseAdmin
      .from("backtest_runs")
      .insert({
        label: `${market === "US" ? "US_ETF_RESEARCH · " : ""}${data.label}`,
        engine_version: ENGINE_VERSION,
        period_start: data.periodStart,
        period_end: data.periodEnd,
        oos_start: data.oosStart,
        symbols: data.symbols,
        timeframes: data.timeframes,
        quality_mode: data.qualityMode,
        status: "pending",
        stage: "Carregando candles",
        created_by: null,
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return { runId: row.id };
  });

export const createComparisonRunFn = createServerFn({ method: "POST" })
  .inputValidator(
    (d: BacktestPlanInput & { label: string; qualityMode: "all" | "good_only"; oosStart: string | null }) => d,
  )
  .handler(async ({ data }) => {
    if (data.market === "US") throw new Error("A pesquisa US usa somente o Engine 1.0 congelado.");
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
      created_by: null,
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
  .inputValidator((d: { runId: string }) => d)
  .handler(async ({ data }) => {
    const { stepBacktest } = await import("@/lib/backtest/replay.server");
    return stepBacktest(data.runId);
  });
