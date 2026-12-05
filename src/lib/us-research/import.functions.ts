import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { Json } from "@/integrations/supabase/types";
import type { RawCandle } from "@/lib/market-data/types";
import { aggregateSession, parseFirstRateCsv } from "./csv";

const inputSchema = z.object({ symbol: z.enum(["SPY", "QQQ"]), filename: z.string().min(1).max(200), text: z.string().min(1).max(2_000_000) });

export const importUsDayFn = createServerFn({ method: "POST" })
  .inputValidator((data) => inputSchema.parse(data))
  .handler(async ({ data }) => {
    const { requireImportAdmin } = await import("./admin.server");
    await requireImportAdmin();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: asset, error: assetError } = await supabaseAdmin.from("assets").select("id").eq("market", "US").eq("symbol", data.symbol).eq("is_active", false).single();
    if (assetError || !asset) throw new Error("Ativo de pesquisa não encontrado.");

    const parsed = parseFirstRateCsv(data.text);
    if (!parsed.candles.length) throw new Error("Nenhuma barra válida da sessão regular neste arquivo.");
    const days = new Set(parsed.candles.map((c) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(c.ts))));
    if (days.size !== 1) throw new Error("Envie apenas um pregão por lote.");
    const day = parsed.candles[0]?.ts.slice(0, 10);
    if (!day) throw new Error("Pregão inválido.");
    const start = Date.now();
    const { data: run, error: runError } = await supabaseAdmin.from("ingestion_runs").insert({ provider: "firstrate_csv", asset_id: asset.id, timeframe: "1m", trigger: "manual_csv", status: "running", details: { filename: data.filename, symbol: data.symbol, market: "US", day } }).select("id").single();
    if (runError || !run) throw new Error("Não foi possível registrar a importação.");

    try {
      const { data: inserted, error: insertError } = await supabaseAdmin.from("candles").upsert(parsed.candles.map((c) => ({ ...c, asset_id: asset.id, timeframe: "1m" as const, provider: "firstrate_csv" })), { onConflict: "asset_id,timeframe,ts", ignoreDuplicates: true }).select("id");
      if (insertError) throw insertError;
      const insertedCount = inserted?.length ?? 0;
      const { data: fullDay, error: readError } = await supabaseAdmin.from("candles").select("ts,open,high,low,close,volume").eq("asset_id", asset.id).eq("timeframe", "1m").gte("ts", `${day}T00:00:00Z`).lt("ts", `${day}T23:59:59.999Z`).order("ts").limit(1000);
      if (readError) throw readError;
      const source: RawCandle[] = (fullDay ?? []).map((c) => ({ ts: c.ts, open: Number(c.open), high: Number(c.high), low: Number(c.low), close: Number(c.close), volume: Number(c.volume) }));
      const aggregation = [["15m", 15], ["1h", 60], ["1d", 390]] as const;
      const counts: Record<string, number> = { "1m": source.length };
      for (const [timeframe, size] of aggregation) {
        const bars = aggregateSession(source, size);
        counts[timeframe] = bars.length;
        if (bars.length) {
          // Derived bars must reflect all imported 1m rows, including a later
          // upload completing a previously partial session.
          const { error } = await supabaseAdmin.from("candles").upsert(bars.map((c) => ({ ...c, asset_id: asset.id, timeframe, provider: "firstrate_csv" })), { onConflict: "asset_id,timeframe,ts" });
          if (error) throw error;
        }
      }
      for (const timeframe of ["1m", "15m", "1h", "1d"] as const) {
        const { count, error: countError } = await supabaseAdmin.from("candles").select("id", { count: "exact", head: true }).eq("asset_id", asset.id).eq("timeframe", timeframe);
        if (countError) throw countError;
        const { data: latest, error: latestError } = await supabaseAdmin.from("candles").select("ts").eq("asset_id", asset.id).eq("timeframe", timeframe).order("ts", { ascending: false }).limit(1).maybeSingle();
        if (latestError) throw latestError;
        const { error: statusError } = await supabaseAdmin.from("asset_data_status").upsert({ asset_id: asset.id, timeframe, provider: "firstrate_csv", candles_total: count ?? 0, last_candle_ts: latest?.ts ?? null, last_ingested_at: new Date().toISOString(), last_success_at: new Date().toISOString(), gaps_detected: timeframe === "1m" ? parsed.gaps : 0, gap_details: [{ day, invalid: parsed.invalid, zero_volume: parsed.zeroVolume, duplicates: parsed.duplicates, outside_session: parsed.outsideSession, coverage: parsed.coverage }] as NonNullable<Json>, quality: parsed.gaps || parsed.invalid || parsed.zeroVolume ? "gap" : "ok", is_stale: false, last_error: null, consecutive_failures: 0 }, { onConflict: "asset_id,timeframe" });
        if (statusError) throw statusError;
      }
      const details = { filename: data.filename, symbol: data.symbol, market: "US", day, received: parsed.received, inserted: insertedCount, duplicates: parsed.duplicates + parsed.candles.length - insertedCount, invalid: parsed.invalid, outside_session: parsed.outsideSession, zero_volume: parsed.zeroVolume, inconsistent_ohlc: parsed.inconsistentOhlc, first: parsed.first, last: parsed.last, coverage: parsed.coverage, aggregated: counts, errors: parsed.errors };
      const { error: finishError } = await supabaseAdmin.from("ingestion_runs").update({ status: "success", finished_at: new Date().toISOString(), duration_ms: Date.now() - start, candles_fetched: parsed.received, candles_inserted: insertedCount, duplicates_skipped: details.duplicates, gaps_detected: parsed.gaps, details }).eq("id", run.id);
      if (finishError) throw finishError;
      return details;
    } catch (error) {
      await supabaseAdmin.from("ingestion_runs").update({ status: "error", finished_at: new Date().toISOString(), duration_ms: Date.now() - start, error: error instanceof Error ? error.message : "Falha na importação", details: { filename: data.filename, symbol: data.symbol, market: "US", day } }).eq("id", run.id);
      throw error;
    }
  });