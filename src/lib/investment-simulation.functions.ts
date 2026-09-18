import { createServerFn } from "@tanstack/react-start";

export const getInvestmentSimulation = createServerFn({ method: "POST" })
  .inputValidator((data: { runId?: string }) => data)
  .handler(async ({ data }) => {
    const { loadInvestmentSimulation } = await import("@/lib/investment-simulation.server");
    return loadInvestmentSimulation(data.runId);
  });