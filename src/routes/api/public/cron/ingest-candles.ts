import { createFileRoute } from "@tanstack/react-router";
import { authorizeCron } from "@/lib/cron-guard";

export const Route = createFileRoute("/api/public/cron/ingest-candles")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const unauthorized = await authorizeCron(request);
        if (unauthorized) return unauthorized;

        const { runIngestion } = await import("@/lib/market-data/ingest.server");
        try {
          const result = await runIngestion({ trigger: "cron" });
          const { settleVirtualDayTrades } = await import("@/lib/virtual-daytrade.server");
          const dayTrades = await settleVirtualDayTrades();
          return Response.json({ ok: true, ...result, dayTrades });
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e);
          return Response.json({ ok: false, error: message }, { status: 500 });
        }
      },
    },
  },
});
