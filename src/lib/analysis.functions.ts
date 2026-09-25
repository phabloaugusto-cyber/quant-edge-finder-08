import { createServerFn } from "@tanstack/react-start";

/** Executa o ciclo analítico completo sobre os candles reais. Admin apenas. */
export const runAnalysisNow = createServerFn({ method: "POST" })
  .validator((input: { symbols?: string[]; timeframes?: string[] } | undefined) => input ?? {})
  .handler(async ({ data }) => {
    const { runAnalysis } = await import("@/lib/analysis/engine.server");
    const result = await runAnalysis({
      trigger: "manual",
      symbols: data.symbols ?? [],
      timeframes: data.timeframes ?? [],
    });
    const { selectVirtualPortfolioTrades } = await import("@/lib/virtual-portfolios.server");
    const virtualPortfolios = await selectVirtualPortfolioTrades(result.runId);
    return {
      runId: result.runId,
      engineVersion: result.engineVersion,
      indicatorsComputed: result.indicatorsComputed,
      regimesComputed: result.regimesComputed,
      funnel: result.funnel,
      insufficientData: result.insufficientData,
      candidates: result.candidates,
      virtualPortfolios,
    };
  });
