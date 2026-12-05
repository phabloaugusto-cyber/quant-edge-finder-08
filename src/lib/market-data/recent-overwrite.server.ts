// Aplica a regra de recent-overwrite.ts no banco. Só ATUALIZA barras já
// existentes (mesmo asset/timeframe/ts e mesmo provedor) que mudaram; nunca
// insere fora do fluxo normal nem apaga; só barras gravadas nas últimas 6 h
// (diário US: até 4 dias, ver DAILY_OVERWRITE_BY_PROVIDER).
// Falha aqui não interrompe a ingestão.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { IngestTimeframe, RawCandle } from "./types";
import { overwritePolicy, planRecentOverwrite, recentTail } from "./recent-overwrite";

export async function overwriteRecentBars(
  assetId: string,
  timeframe: IngestTimeframe,
  providerCode: string,
  bars: RawCandle[],
): Promise<{ corrected: number; error: string | null }> {
  const { k, maxAgeMin } = overwritePolicy(timeframe, providerCode);
  const tail = recentTail(bars, k);
  if (!tail.length) return { corrected: 0, error: null };
  const { data: stored, error: readError } = await supabaseAdmin
    .from("candles")
    .select("ts, open, high, low, close, volume, provider, ingested_at")
    .eq("asset_id", assetId)
    .eq("timeframe", timeframe)
    .in("ts", tail.map((b) => b.ts));
  if (readError) return { corrected: 0, error: readError.message };
  const nowMs = Date.now();
  const changed = planRecentOverwrite(tail, stored ?? [], k, providerCode, nowMs, maxAgeMin);
  if (!changed.length) return { corrected: 0, error: null };
  const now = new Date(nowMs).toISOString();
  const { error } = await supabaseAdmin.from("candles").upsert(
    changed.map((b) => ({
      asset_id: assetId,
      timeframe,
      ts: b.ts,
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
      volume: b.volume,
      provider: providerCode,
      ingested_at: now,
    })),
    { onConflict: "asset_id,timeframe,ts", ignoreDuplicates: false },
  );
  if (error) return { corrected: 0, error: error.message };
  return { corrected: changed.length, error: null };
}
