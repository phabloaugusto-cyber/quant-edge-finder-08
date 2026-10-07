import { createFileRoute } from "@tanstack/react-router";
import { authorizeCron } from "@/lib/cron-guard";

/** Ciclo isolado do Agora — US ETFs (SPY/QQQ). Não executa nada da B3. */
export const Route = createFileRoute("/api/public/cron/us-cycle")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const unauthorized = await authorizeCron(request);
        if (unauthorized) return unauthorized;
        try {
          const { runUsCycle } = await import("@/lib/us-research/live.server");
          return Response.json({ ok: true, ...(await runUsCycle()) });
        } catch (e) {
          return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
        }
      },
    },
  },
});
