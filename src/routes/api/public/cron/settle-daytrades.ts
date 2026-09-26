import { createFileRoute } from "@tanstack/react-router";
import { authorizeCron } from "@/lib/cron-guard";

export const Route = createFileRoute("/api/public/cron/settle-daytrades")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const unauthorized = await authorizeCron(request);
        if (unauthorized) return unauthorized;
        try {
          const { settleVirtualDayTrades } = await import("@/lib/virtual-daytrade.server");
          return Response.json({ ok: true, ...await settleVirtualDayTrades() });
        } catch (error) {
          return Response.json({ ok: false, error: error instanceof Error ? error.message : String(error) }, { status: 500 });
        }
      },
    },
  },
});