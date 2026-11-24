import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

export const Route = createFileRoute("/api/public/cron/us-execution")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const denied = await authenticateCronRequest(request);
        if (denied) return denied;

        try {
          const { runAlpacaExecution } = await import("@/lib/us-research/alpaca.server");
          return Response.json({ ok: true, ...(await runAlpacaExecution()) });
        } catch (error) {
          try {
            const { recordAlpacaExecutionError } = await import("@/lib/us-research/alpaca.server");
            await recordAlpacaExecutionError(error);
          } catch {
            // A resposta original da falha é preservada mesmo se o log estiver indisponível.
          }
          return Response.json(
            { ok: false, error: error instanceof Error ? error.message : "Falha no acompanhamento Alpaca" },
            { status: 502 },
          );
        }
      },
    },
  },
});
