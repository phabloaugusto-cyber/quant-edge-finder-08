import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

export const Route = createFileRoute("/api/public/cron/run-analysis")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const unauthorized = await authenticateCronRequest(request);
        if (unauthorized) return unauthorized;

        const { runAnalysis } = await import("@/lib/analysis/engine.server");
        try {
          const result = await runAnalysis({ trigger: "cron" });
          // Ciclo automático: após decidir, acompanha desfechos (Outcome Engine).
          const { runOutcomeEngine } = await import("@/lib/outcome/engine.server");
          const outcomes = await runOutcomeEngine();
          return Response.json({ ok: true, ...result, outcomes });
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e);
          return Response.json({ ok: false, error: message }, { status: 500 });
        }
      },
    },
  },
});
