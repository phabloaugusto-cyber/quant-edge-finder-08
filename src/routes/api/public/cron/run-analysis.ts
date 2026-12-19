import { createFileRoute } from "@tanstack/react-router";
import { authorizeCron } from "@/lib/cron-guard";

export const Route = createFileRoute("/api/public/cron/run-analysis")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const unauthorized = await authorizeCron(request);
        if (unauthorized) return unauthorized;

        const runIdLocal = crypto.randomUUID();
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        type Step = { status: "ok" | "erro" | "pulado"; ms: number; error?: string };
        const steps: Record<string, Step> = {};
        const runStep = async <T,>(step: string, run: () => Promise<T>): Promise<T | null> => {
          const startedAt = Date.now();
          try {
            const value = await run();
            steps[step] = { status: "ok", ms: Date.now() - startedAt };
            return value;
          } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            const ms = Date.now() - startedAt;
            steps[step] = { status: "erro", ms, error: message };
            try {
              await supabaseAdmin.from("system_logs").insert({
                level: "error", source: "cron_manual_analysis",
                message: `Passo ${step} falhou: ${message}`,
                context: { run_id: runIdLocal, step }, duration_ms: ms,
              });
            } catch { /* falha de log não interrompe os passos */ }
            return null;
          }
        };
        const analysis = await runStep("analysis", async () => {
          const { runAnalysis } = await import("@/lib/analysis/engine.server");
          return runAnalysis({ trigger: "cron" });
        });
        let virtualPortfolios = null;
        if (analysis !== null) {
          virtualPortfolios = await runStep("virtualPortfolios", async () => {
            const { selectVirtualPortfolioTrades } = await import("@/lib/virtual-portfolios.server");
            return selectVirtualPortfolioTrades(analysis.runId);
          });
        } else {
          steps["virtualPortfolios"] = { status: "pulado", ms: 0, error: "pulado (análise falhou)" };
        }
        const outcomes = await runStep("outcomes", async () => {
          const { runOutcomeEngine } = await import("@/lib/outcome/engine.server");
          return runOutcomeEngine();
        });
        const ok = Object.values(steps).every((step) => step.status === "ok");
        return Response.json({ ok, ...(analysis ?? {}), virtualPortfolios, outcomes, steps });
      },
    },
  },
});
