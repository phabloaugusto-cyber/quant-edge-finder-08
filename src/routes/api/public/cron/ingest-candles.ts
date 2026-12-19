import { createFileRoute } from "@tanstack/react-router";
import { authorizeCron } from "@/lib/cron-guard";

export const Route = createFileRoute("/api/public/cron/ingest-candles")({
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
                level: "error", source: "cron_manual_ingest",
                message: `Passo ${step} falhou: ${message}`,
                context: { run_id: runIdLocal, step }, duration_ms: ms,
              });
            } catch { /* falha de log não interrompe os passos */ }
            return null;
          }
        };
        const ingestion = await runStep("ingestion", async () => {
          const { runIngestion } = await import("@/lib/market-data/ingest.server");
          return runIngestion({ trigger: "cron" });
        });
        const dayTrades = await runStep("dayTrades", async () => {
          const { settleVirtualDayTrades } = await import("@/lib/virtual-daytrade.server");
          return settleVirtualDayTrades();
        });
        const ok = Object.values(steps).every((step) => step.status === "ok");
        return Response.json({ ok, ...(ingestion ?? {}), dayTrades, steps });
      },
    },
  },
});
