import type { Json } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { getProvider, DEFAULT_PROVIDER_CODE } from "./providers.server";
import { TIMEFRAME_MINUTES, type DataQuality, type GapInfo, type IngestTimeframe } from "./types";

const DEFAULT_UNIVERSE = ["PETR4", "VALE3", "ITUB4", "BBDC4", "BOVA11"];
const DEFAULT_TIMEFRAMES: IngestTimeframe[] = ["15m", "1h", "1d"];
const DEFAULT_STALENESS: Record<string, number> = { "5m": 45, "15m": 90, "1h": 240, "1d": 2880 };

export interface AssetIngestResult {
  symbol: string;
  timeframe: IngestTimeframe;
  status: "ok" | "error";
  fetched: number;
  inserted: number;
  duplicates: number;
  gaps: number;
  quality: DataQuality;
  error?: string;
}

async function readSetting<T>(key: string, fallback: T): Promise<T> {
  const { data } = await supabaseAdmin
    .from("system_settings")
    .select("value")
    .eq("key", key)
    .maybeSingle();
  return (data?.value as T | undefined) ?? fallback;
}

/**
 * Detecta buracos na série. Para intradiário só considera lacunas dentro do
 * mesmo pregão (mesma data UTC), evitando falsos positivos de noite/fim de semana.
 */
function detectGaps(timestamps: string[], timeframe: IngestTimeframe): GapInfo[] {
  const stepMs = TIMEFRAME_MINUTES[timeframe] * 60_000;
  const gaps: GapInfo[] = [];
  for (let i = 1; i < timestamps.length; i++) {
    const prev = new Date(timestamps[i - 1]!);
    const curr = new Date(timestamps[i]!);
    const diff = curr.getTime() - prev.getTime();
    if (diff <= stepMs * 1.5) continue;

    if (timeframe === "1d") {
      // Ignora fins de semana; sinaliza lacunas acima de 4 dias corridos.
      if (diff <= 5 * 24 * 60 * 60 * 1000) continue;
    } else if (prev.toISOString().slice(0, 10) !== curr.toISOString().slice(0, 10)) {
      continue; // troca de pregão
    }

    gaps.push({
      from: prev.toISOString(),
      to: curr.toISOString(),
      missing: Math.max(1, Math.round(diff / stepMs) - 1),
    });
  }
  return gaps;
}

/** Pregão da B3: dias úteis, 10:00–18:15 BRT (13:00–21:15 UTC). */
function isMarketOpen(now = new Date()): boolean {
  const day = now.getUTCDay();
  if (day === 0 || day === 6) return false;
  const minutes = now.getUTCHours() * 60 + now.getUTCMinutes();
  return minutes >= 13 * 60 && minutes <= 21 * 60 + 15;
}

async function ingestOne(
  asset: { id: string; symbol: string; provider_symbol: string | null },
  timeframe: IngestTimeframe,
  providerCode: string,
  lookbackDays: number,
  trigger: string,
  stalenessLimits: Record<string, number>,
): Promise<AssetIngestResult> {
  const provider = getProvider(providerCode);
  const startedAt = new Date();
  const { data: run } = await supabaseAdmin
    .from("ingestion_runs")
    .insert({
      provider: provider.code,
      asset_id: asset.id,
      timeframe,
      trigger,
      status: "running",
      started_at: startedAt.toISOString(),
    })
    .select("id")
    .single();

  const finish = async (patch: Record<string, unknown>) => {
    if (!run?.id) return;
    await supabaseAdmin
      .from("ingestion_runs")
      .update({
        ...patch,
        finished_at: new Date().toISOString(),
        duration_ms: Date.now() - startedAt.getTime(),
      })
      .eq("id", run.id);
  };

  try {
    const providerSymbol = asset.provider_symbol ?? provider.toProviderSymbol(asset.symbol);
    const candles = await provider.fetchCandles({ providerSymbol, timeframe, lookbackDays });

    if (candles.length === 0) throw new Error("Provedor retornou zero candles válidos");

    const rows = candles.map((c) => ({
      asset_id: asset.id,
      timeframe,
      ts: c.ts,
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
      volume: c.volume,
      provider: provider.code,
      ingested_at: new Date().toISOString(),
    }));

    // Chave única (asset_id, timeframe, ts) impede candles duplicados.
    const { data: insertedRows, error: insertError } = await supabaseAdmin
      .from("candles")
      .upsert(rows, { onConflict: "asset_id,timeframe,ts", ignoreDuplicates: true })
      .select("id");
    if (insertError) throw new Error(insertError.message);

    const inserted = insertedRows?.length ?? 0;
    const gaps = detectGaps(candles.map((c) => c.ts), timeframe);

    const lastTs = candles[candles.length - 1]!.ts;
    const { count } = await supabaseAdmin
      .from("candles")
      .select("id", { count: "exact", head: true })
      .eq("asset_id", asset.id)
      .eq("timeframe", timeframe);

    const stalenessMinutes = Math.round((Date.now() - new Date(lastTs).getTime()) / 60_000);
    const limit = stalenessLimits[timeframe] ?? DEFAULT_STALENESS[timeframe] ?? 240;
    // Fora do pregão o atraso é natural: só marcamos desatualizado se o
    // mercado estiver aberto (ou se o dado for muito antigo, ex.: diário).
    const isStale =
      stalenessMinutes > limit && (isMarketOpen() || timeframe === "1d" || stalenessMinutes > 4 * 24 * 60);
    const quality: DataQuality = isStale ? "stale" : gaps.length > 0 ? "gap" : "ok";

    await supabaseAdmin.from("asset_data_status").upsert(
      {
        asset_id: asset.id,
        timeframe,
        provider: provider.code,
        last_candle_ts: lastTs,
        last_ingested_at: new Date().toISOString(),
        last_success_at: new Date().toISOString(),
        candles_total: count ?? 0,
        gaps_detected: gaps.length,
        gap_details: gaps.slice(-10) as unknown as Json,
        is_stale: isStale,
        staleness_minutes: stalenessMinutes,
        quality,
        last_error: null,
        consecutive_failures: 0,
      },
      { onConflict: "asset_id,timeframe" },
    );

    await finish({
      status: "success",
      candles_fetched: candles.length,
      candles_inserted: inserted,
      duplicates_skipped: candles.length - inserted,
      gaps_detected: gaps.length,
      details: { last_candle_ts: lastTs, staleness_minutes: stalenessMinutes, quality },
    });

    return {
      symbol: asset.symbol,
      timeframe,
      status: "ok",
      fetched: candles.length,
      inserted,
      duplicates: candles.length - inserted,
      gaps: gaps.length,
      quality,
    };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);

    const { data: prev } = await supabaseAdmin
      .from("asset_data_status")
      .select("consecutive_failures")
      .eq("asset_id", asset.id)
      .eq("timeframe", timeframe)
      .maybeSingle();

    await supabaseAdmin.from("asset_data_status").upsert(
      {
        asset_id: asset.id,
        timeframe,
        provider: providerCode,
        last_ingested_at: new Date().toISOString(),
        quality: "error",
        last_error: message,
        consecutive_failures: (prev?.consecutive_failures ?? 0) + 1,
      },
      { onConflict: "asset_id,timeframe" },
    );

    await supabaseAdmin.from("system_logs").insert({
      level: "error",
      source: `ingest:${providerCode}`,
      message: `Falha ao ingerir ${asset.symbol} ${timeframe}: ${message}`,
      context: { asset: asset.symbol, timeframe },
    });

    await finish({ status: "error", error: message });

    return {
      symbol: asset.symbol,
      timeframe,
      status: "error",
      fetched: 0,
      inserted: 0,
      duplicates: 0,
      gaps: 0,
      quality: "error",
      error: message,
    };
  }
}

export async function runIngestion(options: {
  trigger: string;
  symbols?: string[];
  timeframes?: IngestTimeframe[];
  lookbackDays?: number;
}): Promise<{ provider: string; results: AssetIngestResult[] }> {
  const universe = options.symbols?.length
    ? options.symbols
    : await readSetting<string[]>("data.ingestion_universe", DEFAULT_UNIVERSE);
  const timeframes = options.timeframes?.length
    ? options.timeframes
    : await readSetting<IngestTimeframe[]>("data.timeframes", DEFAULT_TIMEFRAMES);
  const stalenessLimits = await readSetting<Record<string, number>>(
    "data.staleness_minutes",
    DEFAULT_STALENESS,
  );

  const { data: providerRow } = await supabaseAdmin
    .from("data_providers")
    .select("code")
    .eq("is_active", true)
    .order("priority", { ascending: true })
    .limit(1)
    .maybeSingle();

  let providerCode = DEFAULT_PROVIDER_CODE;
  try {
    providerCode = getProvider(providerRow?.code).code;
  } catch {
    providerCode = DEFAULT_PROVIDER_CODE;
  }

  const { data: assets } = await supabaseAdmin
    .from("assets")
    .select("id, symbol, provider_symbol")
    .in("symbol", universe)
    .eq("is_active", true);

  const results: AssetIngestResult[] = [];
  for (const asset of assets ?? []) {
    for (const timeframe of timeframes) {
      results.push(
        await ingestOne(
          asset,
          timeframe,
          providerCode,
          options.lookbackDays ?? (timeframe === "1d" ? 730 : 30),
          options.trigger,
          stalenessLimits,
        ),
      );
    }
  }

  const ok = results.filter((r) => r.status === "ok").length;
  await supabaseAdmin.from("data_providers").update(
    results.some((r) => r.status === "ok")
      ? { last_success_at: new Date().toISOString(), last_error: null }
      : { last_error: results[0]?.error ?? "Nenhum resultado" },
  ).eq("code", providerCode);

  await supabaseAdmin.from("system_logs").insert({
    level: ok === results.length ? "info" : "warn",
    source: `ingest:${providerCode}`,
    message: `Ingestão (${options.trigger}): ${ok}/${results.length} séries atualizadas, ${results.reduce((a, r) => a + r.inserted, 0)} candles novos.`,
    context: ({ results } as unknown as Json),
  });

  return { provider: providerCode, results };
}

/** Reavalia atraso das séries sem chamar o provedor (usado pela tela de dados). */
export async function refreshStaleness(): Promise<void> {
  const limits = await readSetting<Record<string, number>>("data.staleness_minutes", DEFAULT_STALENESS);
  const { data: rows } = await supabaseAdmin
    .from("asset_data_status")
    .select("id, timeframe, last_candle_ts, quality");
  for (const row of rows ?? []) {
    if (!row.last_candle_ts) continue;
    const minutes = Math.round((Date.now() - new Date(row.last_candle_ts).getTime()) / 60_000);
    const isStale =
      minutes > (limits[row.timeframe] ?? DEFAULT_STALENESS[row.timeframe] ?? 240) &&
      (isMarketOpen() || row.timeframe === "1d" || minutes > 4 * 24 * 60);
    await supabaseAdmin
      .from("asset_data_status")
      .update({
        staleness_minutes: minutes,
        is_stale: isStale,
        quality: row.quality === "error" ? "error" : isStale ? "stale" : row.quality,
      })
      .eq("id", row.id);
  }
}
