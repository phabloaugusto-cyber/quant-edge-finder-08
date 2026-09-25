import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

export const importUsChunkFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { symbol: "SPY" | "QQQ"; filename: string; text: string }) => z.object({ symbol: z.enum(["SPY", "QQQ"]), filename: z.string().min(1).max(200), text: z.string().min(1).max(2_000_000) }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: isAdmin, error: roleError } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (roleError || !isAdmin) throw new Error("Somente o administrador pode importar dados.");
    const { parseFirstRateCsv, aggregateSession } = await import("./csv");
    const parsed = parseFirstRateCsv(data.text);
    if (!parsed.candles.length) throw new Error("Nenhum candle válido da sessão regular encontrado.");
    const days = new Set(parsed.candles.map((c) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(c.ts))));
    if (days.size !== 1) throw new Error("Envie um pregão por lote para preservar a agregação 15m/1h.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: asset } = await supabaseAdmin.from("assets").select("id").eq("market", "US").eq("symbol", data.symbol).single();
    if (!asset) throw new Error("ETF de pesquisa não cadastrado.");
    const started = new Date();
    const { data: run, error: runError } = await supabaseAdmin.from("ingestion_runs").insert({ provider: "firstrate_csv", asset_id: asset.id, timeframe: "1m", trigger: "manual_csv", status: "running", started_at: started.toISOString(), details: { file: data.filename } }).select("id").single();
    if (runError || !run) throw new Error(runError?.message ?? "Falha ao registrar importação.");
    try {
      let inserted = 0;
      const { data: firstBar } = await supabaseAdmin.from("candles").select("ts").eq("asset_id", asset.id).eq("timeframe", "1m").gte("ts", parsed.first ?? "").lte("ts", parsed.last ?? "").order("ts").limit(1).maybeSingle();
      // Reload the entire session after the raw upsert below. This prevents
      // a partial re-upload from replacing a previously complete aggregate.
      const grouped = [["1m", parsed.candles]] as const;
      for (const [timeframe, candles] of grouped) {
        for (let i = 0; i < candles.length; i += 500) {
          const rows = candles.slice(i, i + 500).map((c) => ({ asset_id: asset.id, timeframe, provider: "firstrate_csv", ...c }));
          const { data: saved, error } = await supabaseAdmin.from("candles").upsert(rows, { onConflict: "asset_id,timeframe,ts", ignoreDuplicates: true }).select("id");
          if (error) throw new Error(error.message);
          if (timeframe === "1m") inserted += saved?.length ?? 0;
        }
        const { count } = await supabaseAdmin.from("candles").select("id", { count: "exact", head: true }).eq("asset_id", asset.id).eq("timeframe", timeframe);
        if (candles.length) {
          const { data: first } = await supabaseAdmin.from("candles").select("ts").eq("asset_id", asset.id).eq("timeframe", timeframe).order("ts").limit(1).maybeSingle();
          const { data: last } = await supabaseAdmin.from("candles").select("ts").eq("asset_id", asset.id).eq("timeframe", timeframe).order("ts", { ascending: false }).limit(1).maybeSingle();
          const { error: statusError } = await supabaseAdmin.from("asset_data_status").upsert({ asset_id: asset.id, timeframe, provider: "firstrate_csv", last_candle_ts: last?.ts ?? null, last_ingested_at: new Date().toISOString(), last_success_at: new Date().toISOString(), candles_total: count ?? 0, gaps_detected: parsed.gaps, gap_details: { note: parsed.coverage, first: first?.ts, last: last?.ts, invalid: parsed.invalid, duplicates: parsed.duplicates, zero_volume: parsed.zeroVolume, inconsistent_ohlc: parsed.inconsistentOhlc, outside_session: parsed.outsideSession }, is_stale: false, staleness_minutes: null, quality: parsed.gaps || parsed.invalid || parsed.zeroVolume ? "gap" : "ok", last_error: null, consecutive_failures: 0 }, { onConflict: "asset_id,timeframe" });
          if (statusError) throw new Error(statusError.message);
        }
      }
      const { data: fullDay, error: fullDayError } = await supabaseAdmin.from("candles")
        .select("ts,open,high,low,close,volume").eq("asset_id", asset.id).eq("timeframe", "1m")
        .gte("ts", parsed.first?.slice(0, 10) + "T00:00:00Z")
        .lte("ts", new Date(new Date(parsed.last ?? "").getTime() + 24 * 60 * 60 * 1000).toISOString())
        .order("ts").limit(1000);
      if (fullDayError) throw new Error(fullDayError.message);
      const full = (fullDay ?? []).filter((bar) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(bar.ts)) === [...days][0]).map((bar) => ({ ...bar, open: Number(bar.open), high: Number(bar.high), low: Number(bar.low), close: Number(bar.close), volume: Number(bar.volume) }));
      if (full.length > 390) throw new Error("Um pregão regular não pode ultrapassar 390 candles de 1 minuto.");
      for (const timeframe of ["15m", "1h", "1d"] as const) {
        const candles = aggregateSession(full, timeframe === "15m" ? 15 : timeframe === "1h" ? 60 : 390);
        if (!candles.length) continue;
        const { error } = await supabaseAdmin.from("candles").upsert(candles.map((c) => ({ asset_id: asset.id, timeframe, provider: "firstrate_csv", ...c })), { onConflict: "asset_id,timeframe,ts" });
        if (error) throw new Error(error.message);
        const { count } = await supabaseAdmin.from("candles").select("id", { count: "exact", head: true }).eq("asset_id", asset.id).eq("timeframe", timeframe);
        const { data: first } = await supabaseAdmin.from("candles").select("ts").eq("asset_id", asset.id).eq("timeframe", timeframe).order("ts").limit(1).maybeSingle();
        const { data: last } = await supabaseAdmin.from("candles").select("ts").eq("asset_id", asset.id).eq("timeframe", timeframe).order("ts", { ascending: false }).limit(1).maybeSingle();
        const { error: statusError } = await supabaseAdmin.from("asset_data_status").upsert({ asset_id: asset.id, timeframe, provider: "firstrate_csv", last_candle_ts: last?.ts ?? null, last_ingested_at: new Date().toISOString(), last_success_at: new Date().toISOString(), candles_total: count ?? 0, gaps_detected: parsed.gaps, gap_details: { note: parsed.coverage, first: first?.ts, last: last?.ts }, is_stale: false, staleness_minutes: null, quality: parsed.gaps || parsed.invalid ? "gap" : "ok", last_error: null, consecutive_failures: 0 }, { onConflict: "asset_id,timeframe" });
        if (statusError) throw new Error(statusError.message);
      }
      const details = { file: data.filename, symbol: data.symbol, original_timeframe: "1m", received: parsed.received, inserted, duplicates: parsed.duplicates + parsed.candles.length - inserted, rejected: parsed.invalid, outside_session: parsed.outsideSession, zero_volume: parsed.zeroVolume, inconsistent_ohlc: parsed.inconsistentOhlc, first: parsed.first, last: parsed.last, coverage: parsed.coverage, errors: parsed.errors };
      await supabaseAdmin.from("ingestion_runs").update({ status: "success", finished_at: new Date().toISOString(), duration_ms: Date.now() - started.getTime(), candles_fetched: parsed.received, candles_inserted: inserted, duplicates_skipped: details.duplicates, gaps_detected: parsed.gaps, details }).eq("id", run.id);
      return details;
    } catch (error) {
      await supabaseAdmin.from("ingestion_runs").update({ status: "error", finished_at: new Date().toISOString(), error: error instanceof Error ? error.message : String(error), details: { file: data.filename } }).eq("id", run.id);
      throw error;
    }
  });
