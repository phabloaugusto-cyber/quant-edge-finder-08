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

        try {
          const { runIngestion } = await import("@/lib/market-data/ingest.server");
          const ingestion = await runIngestion({ trigger: "cron" });
          // A liquidação das carteiras não depende de uma nova decisão do Engine
          // nem da inscrição de desfechos históricos.
          const { settleVirtualDayTrades } = await import("@/lib/virtual-daytrade.server");
          const dayTrades = await settleVirtualDayTrades();

          const { runAnalysis } = await import("@/lib/analysis/engine.server");
          const analysis = await runAnalysis({ trigger: "cron" });

          const { selectVirtualPortfolioTrades } = await import("@/lib/virtual-portfolios.server");
          const virtualPortfolios = await selectVirtualPortfolioTrades(analysis.runId);

          const { runOutcomeEngine } = await import("@/lib/outcome/engine.server");
          const outcomes = await runOutcomeEngine();

          // Agora — US ETFs roda DEPOIS da B3 e isolado: uma falha americana
          // nunca interrompe nem altera o ciclo brasileiro.
          let usEtfs: unknown = null;
          try {
            const { runUsCycle } = await import("@/lib/us-research/live.server");
            usEtfs = await runUsCycle();
          } catch (e) {
            usEtfs = { ok: false, error: e instanceof Error ? e.message : String(e) };
          }

          // Pós-ciclo isolado: Engine 2.0 (Shadow) server-side + jobs diários (DQ e maturidade
          // após 18:30 BRT). Roda depois do Engine 1.0 e nunca altera o resultado acima.
          let postCycle: unknown = null;
          try {
            const { runPostCycleJobs } = await import("@/lib/maturity/daily-jobs.server");
            postCycle = await runPostCycleJobs();
          } catch (e) {
            postCycle = { ok: false, error: e instanceof Error ? e.message : String(e) };
          }
          return Response.json({ ok: true, ingestion, dayTrades, analysis, virtualPortfolios, outcomes, usEtfs, postCycle });
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e);
          return Response.json({ ok: false, error: message }, { status: 500 });
        }
      },
    },
  },
});
