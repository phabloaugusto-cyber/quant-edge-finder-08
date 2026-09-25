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

          const { runAnalysis } = await import("@/lib/analysis/engine.server");
          const analysis = await runAnalysis({ trigger: "cron" });

          const { selectVirtualPortfolioTrades } = await import("@/lib/virtual-portfolios.server");
          const virtualPortfolios = await selectVirtualPortfolioTrades(analysis.runId);

          const { runOutcomeEngine } = await import("@/lib/outcome/engine.server");
          const outcomes = await runOutcomeEngine();

          return Response.json({ ok: true, ingestion, analysis, virtualPortfolios, outcomes });
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e);
          return Response.json({ ok: false, error: message }, { status: 500 });
        }
      },
    },
  },
});
