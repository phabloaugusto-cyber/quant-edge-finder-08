import { createFileRoute } from "@tanstack/react-router";
import { authorizeCron } from "@/lib/cron-guard";

/**
 * Ciclo operacional completo: ingestão de candles fechados → análise (Engine)
 * → Outcome Engine. Um único agendamento cobre a cadeia inteira.
 */
export const Route = createFileRoute("/api/public/cron/cycle")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const unauthorized = await authorizeCron(request);
        if (unauthorized) return unauthorized;

        const cycleId = crypto.randomUUID();
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const log = async (row: import("@/integrations/supabase/types").Database["public"]["Tables"]["system_logs"]["Insert"]) => {
          try {
            await supabaseAdmin.from("system_logs").insert(row);
          } catch { /* falha de log não interrompe os passos */ }
        };
        try {
          const { data: previous, error } = await supabaseAdmin.from("system_logs")
            .select("context, created_at")
            .eq("source", "cycle")
            .eq("context->>phase", "start")
            .neq("context->>cycle_id", cycleId)
            .gte("created_at", new Date(Date.now() - 6 * 3600_000).toISOString())
            .order("created_at", { ascending: false })
            .limit(1);
          if (error) throw new Error(error.message);
          const prior = previous?.[0];
          const context = prior?.context;
          const priorId = context && typeof context === "object" && !Array.isArray(context) ? context["cycle_id"] : null;
          if (prior && typeof priorId === "string") {
            const { data: ended, error: endError } = await supabaseAdmin.from("system_logs")
              .select("id")
              .eq("source", "cycle")
              .eq("context->>phase", "end")
              .eq("context->>cycle_id", priorId)
              .limit(1);
            if (endError) throw new Error(endError.message);
            if (!ended?.length) await log({
              level: "warn", source: "cycle",
              message: "Ciclo anterior não terminou (interrompido antes do fim; passos seguintes não rodaram)",
              context: { cycle_id_anterior: priorId, iniciado_em: prior.created_at },
            });
          }
        } catch { /* verificação do ciclo anterior não impede o atual */ }
        await log({ level: "info", source: "cycle", message: "Ciclo iniciado", context: { cycle_id: cycleId, phase: "start" } });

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
            await log({ level: "error", source: "cycle", message: `Passo ${step} falhou: ${message}`, context: { cycle_id: cycleId, step }, duration_ms: ms });
            return null;
          }
        };
        const ingestion = await runStep("ingestion", async () => {
          const { runIngestion } = await import("@/lib/market-data/ingest.server");
          return runIngestion({ trigger: "cron" });
        });
        // A liquidação das carteiras não depende de uma nova decisão do Engine
        // nem da inscrição de desfechos históricos.
        const dayTrades = await runStep("dayTrades", async () => {
          const { settleVirtualDayTrades } = await import("@/lib/virtual-daytrade.server");
          return settleVirtualDayTrades();
        });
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
        // Agora — US ETFs roda DEPOIS da B3 e isolado: uma falha americana
        // nunca interrompe nem altera o ciclo brasileiro.
        const usEtfs = await runStep("usEtfs", async () => {
          const { runUsCycle } = await import("@/lib/us-research/live.server");
          return runUsCycle();
        });
        // Pós-ciclo isolado: Engine 2.0 (Shadow) server-side + jobs diários (DQ e maturidade
        // após 18:30 BRT). Roda depois do Engine 1.0 e nunca altera o resultado acima.
        const postCycle = await runStep("postCycle", async () => {
          const { runPostCycleJobs } = await import("@/lib/maturity/daily-jobs.server");
          return runPostCycleJobs();
        });
        const ok = Object.values(steps).every((step) => step.status === "ok");
        await log({
          level: ok ? "info" : "warn", source: "cycle",
          message: ok ? "Ciclo concluído" : "Ciclo concluído com falhas",
          context: { cycle_id: cycleId, phase: "end", steps },
        });
        return Response.json({ ok, ingestion, dayTrades, analysis, virtualPortfolios, outcomes, usEtfs, postCycle, cycleId, steps });
      },
    },
  },
});
