import type { Json } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { getProvider, DEFAULT_PROVIDER_CODE } from "./providers.server";
import { TIMEFRAME_MINUTES, type DataQuality, type GapInfo, type IngestTimeframe } from "./types";
import { isSeriesStale } from "./session";
import { overwriteRecentBars } from "./recent-overwrite.server";

const DEFAULT_UNIVERSE = ["PETR4", "VALE3", "ITUB4", "BBDC4", "BOVA11"];
const DEFAULT_TIMEFRAMES: IngestTimeframe[] = ["15m", "1h", "1d"];
const DEFAULT_STALENESS: Record<string, number> = { "5m": 45, "15m": 90, "1h": 240, "1d": 2880 };
export const INGEST_CONCURRENCY = 4;

export interface AssetIngestResult {
  symbol: string;
  timeframe: IngestTimeframe;
  status: "ok" | "error";
  fetched: number;
  inserted: number;
  duplicates: number;
  /** Barras recentes já gravadas que foram corrigidas (estavam parciais). */
  corrected?: number;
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

// Pregão da B3 e último candle fechado esperado vivem em ./session.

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

    // Corrige as últimas barras intradiárias gravadas parciais (atraso do provedor).
    // Não altera quais barras existem; diário fica de fora (K = 0).
    const overwrite = await overwriteRecentBars(asset.id, timeframe, provider.code, candles);
    if (overwrite.error) {
      await supabaseAdmin.from("system_logs").insert({
        level: "warn",
        source: `ingest:${provider.code}`,
        message: `Falha ao corrigir barras recentes ${asset.symbol} ${timeframe}: ${overwrite.error}`,
        context: { asset: asset.symbol, timeframe },
      });
    }
    const gaps = detectGaps(candles.map((c) => c.ts), timeframe);

    const lastTs = candles[candles.length - 1]!.ts;
    const { count } = await supabaseAdmin
      .from("candles")
      .select("id", { count: "exact", head: true })
      .eq("asset_id", asset.id)
      .eq("timeframe", timeframe);

    const stalenessMinutes = Math.round((Date.now() - new Date(lastTs).getTime()) / 60_000);
    // Atraso = falta o último candle FECHADO esperado para o pregão da B3
    // (America/Sao_Paulo). Ter dados do pregão anterior não é estar em dia.
    void stalenessLimits;
    const isStale = isSeriesStale(timeframe, lastTs);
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
        gap_details: gaps.slice(-10) as unknown as NonNullable<Json>,
        is_stale: isStale,
        staleness_minutes: stalenessMinutes,
        quality,
        last_error: null,
        consecutive_failures: 0,
      },
      { onConflict: "asset_id,timeframe" },
    );

    // Gaps na série ARMAZENADA (não só no lote buscado): preenche stored_* e rebaixa 'ok' -> 'gap'.
    // Nunca altera is_stale nem candles; falha aqui só gera aviso, nunca interrompe a ingestão.
    const { error: gapScanError } = await supabaseAdmin.rpc("refresh_asset_data_status_gaps", {
      p_asset_id: asset.id,
      p_timeframe: timeframe,
    });
    if (gapScanError) {
      await supabaseAdmin.from("system_logs").insert({
        level: "warn",
        source: `ingest:${provider.code}`,
        message: `Falha ao varrer gaps da série armazenada ${asset.symbol} ${timeframe}: ${gapScanError.message}`,
        context: { asset: asset.symbol, timeframe },
      });
    }

    await finish({
      status: "success",
      candles_fetched: candles.length,
      candles_inserted: inserted,
      duplicates_skipped: candles.length - inserted,
      gaps_detected: gaps.length,
      details: { last_candle_ts: lastTs, staleness_minutes: stalenessMinutes, quality, corrected_recent_bars: overwrite.corrected },
    });

    return {
      symbol: asset.symbol,
      timeframe,
      status: "ok",
      fetched: candles.length,
      inserted,
      duplicates: candles.length - inserted,
      corrected: overwrite.corrected,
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

export async function mapIngestTasks<T, R>(tasks: readonly T[], process: (task: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(tasks.length);
  let nextIndex = 0;
  const worker = async () => {
    while (nextIndex < tasks.length) {
      const index = nextIndex++;
      results[index] = await process(tasks[index]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(INGEST_CONCURRENCY, tasks.length) }, () => worker()));
  return results;
}

export async function expireStaleIngestionRuns(nowMs = Date.now(), maxAgeMinutes = 30) {
  const { data: rows, error } = await supabaseAdmin
    .from("ingestion_runs")
    .select("id, details")
    .eq("status", "running")
    .lt("started_at", new Date(nowMs - maxAgeMinutes * 60_000).toISOString())
    .limit(200);
  if (error) throw new Error(error.message);
  const ids: string[] = [];
  for (const row of rows ?? []) {
    const details = row.details && typeof row.details === "object" && !Array.isArray(row.details) ? row.details : {};
    const { data: updated, error: updateError } = await supabaseAdmin
      .from("ingestion_runs")
      .update({
        status: "error",
        finished_at: new Date(nowMs).toISOString(),
        error: "abandonada: ficou em running por mais de 30 min sem terminar (processo interrompido)",
        details: { ...details, abandoned: true, abandoned_by: "expireStaleIngestionRuns" },
      })
      .eq("id", row.id)
      .eq("status", "running")
      .select("id");
    if (updateError) throw new Error(updateError.message);
    for (const r of updated ?? []) ids.push(r.id);
  }
  if (ids.length) {
    const { error: logError } = await supabaseAdmin.from("system_logs").insert({
      level: "warn",
      source: "ingest:watchdog",
      message: `${ids.length} runs de ingestão travadas marcadas como abandonadas`,
      context: { ids },
    });
    if (logError) throw new Error(logError.message);
  }
  return ids.length;
}

export async function runIngestion(options: {
  trigger: string;
  symbols?: string[];
  timeframes?: IngestTimeframe[];
  lookbackDays?: number;
}): Promise<{ provider: string; results: AssetIngestResult[] }> {
  try {
    await expireStaleIngestionRuns();
  } catch { /* falha de expiração nunca impede a ingestão */ }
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
    .eq("market", "B3")
    .eq("is_active", true);

  const tasks: { asset: NonNullable<typeof assets>[number]; timeframe: IngestTimeframe }[] = [];
  for (const asset of assets ?? []) {
    for (const timeframe of timeframes) {
      tasks.push({ asset, timeframe });
    }
  }
  const results = await mapIngestTasks(tasks, ({ asset, timeframe }) => ingestOne(
    asset,
    timeframe,
    providerCode,
    options.lookbackDays ?? (timeframe === "1d" ? 730 : 30),
    options.trigger,
    stalenessLimits,
  ));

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
    context: ({ results } as unknown as NonNullable<Json>),
  });

  return { provider: providerCode, results };
}

/** Reavalia atraso das séries sem chamar o provedor (usado pela tela de dados). */
export async function refreshStaleness(): Promise<void> {
  const { data: rows } = await supabaseAdmin
    .from("asset_data_status")
    .select("id, timeframe, last_candle_ts, quality, assets!inner(market)")
    .eq("assets.market", "B3");
  for (const row of rows ?? []) {
    if (!row.last_candle_ts) continue;
    const minutes = Math.round((Date.now() - new Date(row.last_candle_ts).getTime()) / 60_000);
    const tf = row.timeframe as IngestTimeframe;
    const isStale = TIMEFRAME_MINUTES[tf] ? isSeriesStale(tf, row.last_candle_ts) : false;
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
