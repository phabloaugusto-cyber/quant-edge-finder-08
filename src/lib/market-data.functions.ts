import { createServerFn } from "@tanstack/react-start";
import type { IngestTimeframe } from "@/lib/market-data/types";

/** Executa a ingestão manualmente. Somente administradores. */
export const ingestCandlesNow = createServerFn({ method: "POST" })
  .inputValidator((input: { symbols?: string[]; timeframes?: IngestTimeframe[] } | undefined) => input ?? {})
  .handler(async ({ data }) => {
    const { runIngestion } = await import("@/lib/market-data/ingest.server");
    return runIngestion({
      trigger: "manual",
      symbols: data.symbols ?? [],
      timeframes: data.timeframes ?? [],
    });
  });

/** Reavalia o atraso das séries sem chamar o provedor. */
export const refreshDataStaleness = createServerFn({ method: "POST" })
  .handler(async () => {
    const { refreshStaleness } = await import("@/lib/market-data/ingest.server");
    await refreshStaleness();
    return { ok: true };
  });
