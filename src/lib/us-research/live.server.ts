// AGORA — US ETFs. Simulação virtual isolada para SPY/QQQ.
// Coleta preços gratuitos atrasados, roda o Engine 1.0 sem alterações e
// aplica a mesma política de day trade da carteira C (somente aprovadas).
// Nada aqui toca a coleta, decisões ou carteiras da B3.
import type { Json } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { evaluateDayTradeExit } from "@/lib/virtual-daytrade-exit";
import type { RawCandle } from "@/lib/market-data/types";
import { US_CAPITAL as CAPITAL, US_OPEN_MIN as OPEN_MIN, US_CLOSE_MIN as CLOSE_MIN, usClock as ny, isUsEntryTime, eligibleUsSignal, firstUsPostEntryBarEnd } from "./live-policy";
import { officialCostRate, simulationCosts } from "../simulation-policy";
import { executionEntryPrice, validExecutionQuote } from "./execution-policy";
import { overwriteRecentBars } from "@/lib/market-data/recent-overwrite.server";

export const US_PORTFOLIO_KEY = "us_engine_approved";
const SYMBOLS = ["SPY", "QQQ"] as const;
const EXTRA_DAILY_RESEARCH_SYMBOLS = ["IWM", "DIA", "GLD", "TLT"] as const;
const PROVIDER = "yahoo_finance_us";
const M15 = 15 * 60_000;
const MAX_QUOTE_AGE_MS = 45 * 60_000;

// Convenção já usada pelos dados US importados: ts = FIM da barra.

/** Instante UTC de um horário local de Nova York (lida com horário de verão). */
function nyInstant(day: string, minute: number) {
  const guess = Date.parse(`${day}T00:00:00Z`) + minute * 60_000;
  for (const offset of [4, 5]) {
    const ms = guess + offset * 3600_000;
    const p = ny(ms);
    if (p.day === day && p.minute === minute) return ms;
  }
  return guess + 5 * 3600_000;
}

async function fetchYahoo(symbol: string, interval: "15m" | "1d", range: string) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?interval=${interval}&range=${range}&includePrePost=false`;
  const res = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 (compatible; QuantTerminal/1.0)", accept: "application/json" } });
  if (!res.ok) throw new Error(`Fonte respondeu ${res.status} para ${symbol} (${interval})`);
  const json = await res.json() as { chart?: { result?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<Record<string, (number | null)[] | undefined>> } }> } };
  const r = json.chart?.result?.[0];
  const q = r?.indicators?.quote?.[0];
  const out: { start: number; open: number; high: number; low: number; close: number; volume: number }[] = [];
  (r?.timestamp ?? []).forEach((stamp, i) => {
    const [open, high, low, close] = [q?.["open"]?.[i], q?.["high"]?.[i], q?.["low"]?.[i], q?.["close"]?.[i]];
    const volume = Number(q?.["volume"]?.[i] ?? 0);
    if (open == null || high == null || low == null || close == null) return;
    if (open <= 0 || low <= 0 || high < low || close > high || close < low || open > high || open < low) return;
    // Barra achatada sem volume = dado ausente do provedor, não negócio.
    if (interval !== "1d" && volume <= 0 && open === high && high === low && low === close) return;
    out.push({ start: stamp * 1000, open, high, low, close, volume });
  });
  return out;
}

/** Atualiza a taxa anualizada dos títulos curtos usada pelo caixa da pesquisa mensal. */
export async function ingestUsIrxSeries(now = Date.now(), range = "60d") {
  const { data: series, error: seriesError } = await supabaseAdmin.from("external_series").select("id").eq("code", "IRX").maybeSingle();
  if (seriesError) throw new Error(seriesError.message);
  if (!series) return { ok: false as const, inserted: 0, reason: "series_not_found" as const };

  const url = `https://query1.finance.yahoo.com/v8/finance/chart/%5EIRX?interval=1d&range=${range}&includePrePost=false`;
  const res = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 (compatible; QuantTerminal/1.0)", accept: "application/json" } });
  if (!res.ok) throw new Error(`Fonte respondeu ${res.status} para ^IRX (1d)`);
  const json = await res.json() as { chart?: { result?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<{ close?: (number | null)[] }> } }> } };
  const result = json.chart?.result?.[0];
  const closes = result?.indicators?.quote?.[0]?.close;
  const byDay = new Map<string, { day: string; end: number; value: number }>();
  (result?.timestamp ?? []).forEach((stamp, index) => {
    const value = closes?.[index];
    if (typeof value !== "number" || !Number.isFinite(value)) return;
    const day = ny(stamp * 1000).day;
    const end = nyInstant(day, CLOSE_MIN);
    if (end > now) return;
    byDay.set(day, { day, end, value });
  });

  const points = [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
  const rows = points.map((point) => ({
    series_id: series.id,
    ts: new Date(point.end).toISOString(),
    value: point.value,
    metadata: { source: "yahoo_finance_us", symbol: "^IRX", day: point.day },
  }));
  if (rows.length) {
    const { error } = await supabaseAdmin.from("external_series_points").upsert(rows, { onConflict: "series_id,ts" });
    if (error) throw new Error(error.message);
  }
  const last = points[points.length - 1];
  return { ok: true as const, points: rows.length, lastDay: last?.day ?? null, lastValue: last?.value ?? null };
}

async function upsertBars(assetId: string, timeframe: "15m" | "1h" | "1d", bars: RawCandle[]) {
  if (!bars.length) return 0;
  const now = new Date().toISOString();
  const { data, error } = await supabaseAdmin.from("candles").upsert(
    bars.map((b) => ({ ...b, asset_id: assetId, timeframe, provider: PROVIDER, ingested_at: now })),
    { onConflict: "asset_id,timeframe,ts", ignoreDuplicates: true },
  ).select("id");
  if (error) throw new Error(error.message);
  // Corrige as últimas barras 15m/1h já gravadas que mudaram no provedor (diário: K = 0).
  const overwrite = await overwriteRecentBars(assetId, timeframe, PROVIDER, bars);
  if (overwrite.error) await supabaseAdmin.from("system_logs").insert({ level: "warn", source: "us_live", message: `Falha ao corrigir barras recentes ${timeframe}: ${overwrite.error}`, context: { asset_id: assetId, timeframe } });
  return data?.length ?? 0;
}

/** Busca SPY/QQQ e grava somente barras de sessão regular já encerradas. */
export async function ingestUsLive(now = Date.now()) {
  const { data: assets, error } = await supabaseAdmin.from("assets").select("id, symbol").eq("market", "US").in("symbol", [...SYMBOLS]);
  if (error) throw new Error(error.message);
  const result: Record<string, Record<string, number>> = {};
  for (const asset of assets ?? []) {
    const raw15 = await fetchYahoo(asset.symbol, "15m", "60d");
    const m15: (RawCandle & { day: string; startMin: number })[] = [];
    for (const b of raw15) {
      const p = ny(b.start);
      if (b.start % M15 !== 0 || p.minute < OPEN_MIN || p.minute >= CLOSE_MIN) continue;
      const end = b.start + M15;
      if (end > now) continue; // barra ainda em formação
      m15.push({ ts: new Date(end).toISOString(), open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume, day: p.day, startMin: p.minute });
    }
    // 1h alinhada a 09:30, sem cruzar pregões; a última janela (15:30–16:00) é parcial por definição.
    const buckets = new Map<string, typeof m15>();
    for (const b of m15) {
      const start = OPEN_MIN + Math.floor((b.startMin - OPEN_MIN) / 60) * 60;
      const key = `${b.day}|${start}`;
      buckets.set(key, [...(buckets.get(key) ?? []), b]);
    }
    const h1: RawCandle[] = [];
    for (const [key, group] of buckets) {
      const [day, s] = key.split("|");
      const start = Number(s);
      const expected = Math.min(4, (CLOSE_MIN - start) / 15);
      if (group.length !== expected) continue; // janela incompleta não vira barra
      group.sort((a, b) => a.ts.localeCompare(b.ts));
      const first = group[0], last = group[group.length - 1];
      if (!day || !first || !last) continue;
      h1.push({ ts: new Date(nyInstant(day, Math.min(start + 60, CLOSE_MIN))).toISOString(), open: first.open, high: Math.max(...group.map((g) => g.high)), low: Math.min(...group.map((g) => g.low)), close: last.close, volume: group.reduce((t, g) => t + g.volume, 0) });
    }
    const d1: RawCandle[] = [];
    for (const b of await fetchYahoo(asset.symbol, "1d", "2y")) {
      const day = ny(b.start).day;
      const end = nyInstant(day, CLOSE_MIN);
      if (end > now) continue;
      d1.push({ ts: new Date(end).toISOString(), open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume });
    }
    result[asset.symbol] = {
      "15m": await upsertBars(asset.id, "15m", m15.map(({ day: _d, startMin: _s, ...c }) => c)),
      "1h": await upsertBars(asset.id, "1h", h1),
      "1d": await upsertBars(asset.id, "1d", d1),
    };
    for (const timeframe of ["15m", "1h", "1d"] as const) {
      const { count } = await supabaseAdmin.from("candles").select("id", { count: "exact", head: true }).eq("asset_id", asset.id).eq("timeframe", timeframe);
      const { data: latest } = await supabaseAdmin.from("candles").select("ts").eq("asset_id", asset.id).eq("timeframe", timeframe).order("ts", { ascending: false }).limit(1).maybeSingle();
      await supabaseAdmin.from("asset_data_status").upsert({ asset_id: asset.id, timeframe, provider: PROVIDER, candles_total: count ?? 0, last_candle_ts: latest?.ts ?? null, last_ingested_at: new Date().toISOString(), last_success_at: new Date().toISOString(), quality: "ok", is_stale: false, last_error: null, consecutive_failures: 0 }, { onConflict: "asset_id,timeframe" });
      // Gaps na série ARMAZENADA: rebaixa 'ok' -> 'gap' quando há buraco (ex.: SPY/QQQ 2023-09-29 -> 2024-11-07). Não altera is_stale.
      const { error: gapScanError } = await supabaseAdmin.rpc("refresh_asset_data_status_gaps", { p_asset_id: asset.id, p_timeframe: timeframe });
      if (gapScanError) await supabaseAdmin.from("system_logs").insert({ level: "warn", source: "us_live", message: `Falha ao varrer gaps da série armazenada ${asset.symbol} ${timeframe}: ${gapScanError.message}`, context: { asset: asset.symbol, timeframe } });
    }
  }

  // Pesquisa diária leve: os ETFs extras nunca entram na coleta intradiária, análise ou simulação.
  try {
    const { data: extraAssets, error: extraError } = await supabaseAdmin.from("assets").select("id, symbol").eq("market", "US").in("symbol", [...EXTRA_DAILY_RESEARCH_SYMBOLS]);
    if (extraError) throw new Error(extraError.message);
    await Promise.all((extraAssets ?? []).map(async (asset) => {
      try {
        const d1: RawCandle[] = [];
        for (const b of await fetchYahoo(asset.symbol, "1d", "60d")) {
          const end = nyInstant(ny(b.start).day, CLOSE_MIN);
          if (end > now || (b.volume <= 0 && b.open === b.high && b.high === b.low && b.low === b.close)) continue;
          d1.push({ ts: new Date(end).toISOString(), open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume });
        }
        const inserted = await upsertBars(asset.id, "1d", d1);
        result[asset.symbol] = { "1d": inserted };
      } catch (error) {
        console.warn(`Coleta diária de pesquisa falhou para ${asset.symbol}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }));
  } catch (error) {
    console.warn(`Coleta diária dos ETFs extras de pesquisa falhou: ${error instanceof Error ? error.message : String(error)}`);
  }

  // A taxa dos títulos curtos alimenta somente a pesquisa mensal; falha não interrompe a coleta US.
  try {
    const irxRes = await ingestUsIrxSeries(now, "60d");
    result["^IRX"] = { "1d": irxRes.ok ? irxRes.points : 0 };
  } catch (error) {
    console.warn(`Coleta da série ^IRX falhou: ${error instanceof Error ? error.message : String(error)}`);
    result["^IRX"] = { "1d": 0 };
  }
  return result;
}


/** Carteira C americana: somente aprovadas pelo Engine 1.0, uma por ETF por pregão. */
export async function selectUsTrades(runId: string | null, now = Date.now()) {
  if (!runId || !isUsEntryTime(now)) return { considered: 0, selected: 0 };
  const today = ny(now).day;
  const { data: signals, error } = await supabaseAdmin.from("signals")
    .select("id, analysis_run_id, asset_id, setup_id, engine_version, timeframe, direction, verdict, generated_at, price, stop_price, target_price, score, protection_score, confidence_grade, sample_size, risk_reward, assets!inner(symbol)")
    .eq("analysis_run_id", runId).eq("engine_version", "1.0").eq("analysis_mode", "us_forward_validation").eq("timeframe", "15m").eq("verdict", "APROVADO");
  if (error) throw new Error(error.message);
  const candidates = (signals ?? []).filter((s) => eligibleUsSignal(s.timeframe, s.verdict ?? "") && (s.direction === "long" || s.direction === "short") && s.stop_price !== null && s.target_price !== null && ny(Date.parse(s.generated_at)).day === today && now - Date.parse(s.generated_at) <= MAX_QUOTE_AGE_MS + 60 * 60_000);
  if (!candidates.length) return { considered: 0, selected: 0 };
  const { data: existing } = await supabaseAdmin.from("virtual_portfolio_trades").select("asset_id").eq("portfolio_key", US_PORTFOLIO_KEY).gte("selected_at", new Date(nyInstant(today, 0)).toISOString());
  const occupied = new Set((existing ?? []).map((r) => r.asset_id));
  candidates.sort((a, b) => Number(b.score) - Number(a.score) || b.generated_at.localeCompare(a.generated_at));
  let selected = 0;
  for (const c of candidates) {
    if (occupied.has(c.asset_id)) continue;
    // Entrada = último fechamento 15m recebido, posterior à decisão (ts = fim da barra).
    const alpacaConfigured=Boolean(process.env['ALPACA_API_KEY_ID']&&process.env['ALPACA_API_SECRET_KEY']);
    let quote: {ts:string;close:number;ingested_at:string}|null=null;
    let executionSource="yahoo_finance_us";
    if(alpacaConfigured){
      const {data:q,error:qe}=await supabaseAdmin.from("us_execution_quotes").select("bid,ask,quote_at,received_at").eq("asset_id",c.asset_id).gte("quote_at",c.generated_at).order("quote_at",{ascending:false}).limit(1).maybeSingle();
      if(qe)throw qe;
      if(q&&validExecutionQuote({bid:Number(q.bid),ask:Number(q.ask),at:q.quote_at,receivedAt:q.received_at},now)){
        quote={ts:q.quote_at,close:executionEntryPrice({bid:Number(q.bid),ask:Number(q.ask),at:q.quote_at,receivedAt:q.received_at},c.direction),ingested_at:q.received_at}; executionSource="alpaca_iex";
      }
      // Never silently create a delayed-price entry if configured real-time quotes fail.
    }else{
      const {data:q,error:qe}=await supabaseAdmin.from("candles").select("ts,close,ingested_at").eq("asset_id",c.asset_id).eq("timeframe","15m").gte("ts",c.generated_at).lte("ts",new Date(now).toISOString()).order("ts",{ascending:false}).limit(1).maybeSingle();
      if(qe)throw qe;if(q)quote={...q,close:Number(q.close)};
    }
     if (!quote || Date.parse(quote.ingested_at) > now || now - Date.parse(quote.ts) > MAX_QUOTE_AGE_MS) continue;
    const entry = Number(quote.close), stop = Number(c.stop_price), target = Number(c.target_price);
    const valid = c.direction === "long" ? stop < entry && entry < target : target < entry && entry < stop;
    if (!valid) continue;
    const { error: insertError } = await supabaseAdmin.from("virtual_portfolio_trades").insert({
      portfolio_key: US_PORTFOLIO_KEY, source_type: "signal", signal_id: c.id, analysis_run_id: c.analysis_run_id, asset_id: c.asset_id,
      setup_id: c.setup_id, engine_version: c.engine_version, timeframe: c.timeframe, direction: c.direction, decision_status: c.verdict ?? "SINAL",
      generated_at: c.generated_at, entry_price: entry, stop_price: stop, target_price: target, capital: CAPITAL, quantity: CAPITAL / entry,
      opportunity_score: c.score, protection_score: c.protection_score, confidence_grade: c.confidence_grade, sample_size: c.sample_size ?? 0,
      risk_reward: c.risk_reward, ranking_score: Number(c.score), rank_in_asset: 1, rank_in_cycle: 1,
      ranking_details: { version: "us-engine-approved-full-v2", market: "US", currency: "USD", approved_signal_only: true, cost_rate_round_trip: officialCostRate("US", c.assets.symbol), execution_source:executionSource, entry_price_source: executionSource==="alpaca_iex"?"Alpaca IEX · ask/bid recebido · execução simulada indicativa":"último fechamento 15m recebido (fonte gratuita com atraso); preço indicativo", entry_quote_ts: quote.ts, entry_quote_received_at:quote.ingested_at, decision_price: Number(c.price), uses_future_outcomes: false } as NonNullable<Json>,
    });
    if (!insertError) { selected++; occupied.add(c.asset_id); } else if (insertError.code !== "23505") throw new Error(insertError.message);
  }
  return { considered: candidates.length, selected };
}

/** Encerra pela mesma regra do day trade B3: stop, alvo, proteção a partir de +1R ou fechamento 16:00. */
export async function settleUsTrades(now = Date.now()) {
  const { data: open, error } = await supabaseAdmin.from("virtual_portfolio_trades").select("id, asset_id, selected_at, direction, entry_price, stop_price, target_price, quantity, capital, ranking_details, assets!inner(symbol)").eq("portfolio_key", US_PORTFOLIO_KEY).eq("status", "open");
  if (error) throw new Error(error.message);
  let closed = 0;
  for (const t of open ?? []) {
    const details = (t.ranking_details ?? {}) as Record<string, unknown>;
    if(details["execution_source"]==="alpaca_iex")continue;
    const from = String(details["entry_quote_ts"] ?? t.selected_at);
    const day = ny(Date.parse(from)).day;
    const closeAt = nyInstant(day, CLOSE_MIN);
    const firstEnd = firstUsPostEntryBarEnd(t.selected_at);
    const { data: bars, error: barsError } = await supabaseAdmin.from("candles").select("ts, open, high, low, close").eq("asset_id", t.asset_id).eq("timeframe", "15m").gte("ts", new Date(firstEnd).toISOString()).lte("ts", new Date(Math.min(closeAt, now)).toISOString()).lte("ingested_at", new Date(now).toISOString()).order("ts").limit(40);
    if (barsError) throw new Error(barsError.message);
    if (!bars?.length) continue;
    // evaluateDayTradeExit usa ts = início da barra; convertemos a partir do fim.
    const exit = evaluateDayTradeExit({
      bars: bars.map((b) => ({ ts: new Date(Date.parse(b.ts) - M15).toISOString(), open: Number(b.open), high: Number(b.high), low: Number(b.low), close: Number(b.close) })),
      direction: t.direction === "short" ? "short" : "long", entry: Number(t.entry_price), stop: Number(t.stop_price), target: Number(t.target_price),
      closeAt: new Date(closeAt).toISOString(), barMs: M15,
    });
    if (!exit) continue;
    const entry = Number(t.entry_price), long = t.direction === "long", capital = Number(t.capital);
    const gross = Number(t.quantity) * (long ? exit.price - entry : entry - exit.price);
    const costs = simulationCosts(capital, "US", t.assets.symbol), net = gross - costs, risk = Math.abs(entry - Number(t.stop_price));
    const { data: updated } = await supabaseAdmin.from("virtual_portfolio_trades").update({
      status: "closed", closed_at: exit.at, exit_price: exit.price, gross_result: Number(gross.toFixed(6)), estimated_costs: Number(costs.toFixed(6)),
      net_result: Number(net.toFixed(6)), final_value: Number((capital + net).toFixed(6)),
      result_r: risk > 0 ? Number(((long ? exit.price - entry : entry - exit.price) / risk).toFixed(4)) : null,
      outcome: net > 0 ? "win" : net < 0 ? "loss" : "neutral",
      ranking_details: { ...details, exit_reason: exit.reason } as NonNullable<Json>,
    }).eq("id", t.id).eq("status", "open").select("id");
    if (updated?.length) closed++;
  }
  return { checked: open?.length ?? 0, closed };
}

export async function runUsCycle(trigger = "us_cron") {
  const ingestion = await ingestUsLive();
  const {receiveAlpacaQuotes,settleAlpacaPositions,recordAlpacaExecutionError}=await import("./alpaca.server");
  const executionQuotes=await receiveAlpacaQuotes();
  let executionSettled: { closed: number };
  try {
    executionSettled = await settleAlpacaPositions();
  } catch (error) {
    await recordAlpacaExecutionError(error);
    throw error;
  }
  const settledBefore = await settleUsTrades();
  const { runAnalysis } = await import("@/lib/analysis/engine.server");
  const analysis = await runAnalysis({ trigger, market: "US", timeframes: ["15m", "1h", "1d"] });
  const selection = await selectUsTrades(analysis.runId);
  const settled = await settleUsTrades();
  return { ingestion, executionQuotes,executionSettled,settledBefore, runId: analysis.runId, funnel: analysis.funnel, selection, settled };
}
