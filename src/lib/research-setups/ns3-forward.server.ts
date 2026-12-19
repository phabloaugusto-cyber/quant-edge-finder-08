// Registro forward do NS3 (pesquisa pré-registrada). Só INSERT em research_forward_events (ON CONFLICT DO NOTHING).
// Lê apenas `assets` e `candles` (SPY/QQQ 1d). Usa só barras diárias FINAIS: fechamento + 18h e 2 barras
// diárias mais novas gravadas, ou 5 dias se a série parar (mesma regra do registro forward do diário dos EUA).
// Não toca Engine 1.0/2.0, setups, sinais, carteiras nem setup_maturity.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Database } from "@/integrations/supabase/types";
import { NS3_CODE, NS3_SYMBOLS } from "./ns3";
import { L2_BB2_CODE, L2_BB2_SYMBOLS } from "./l2-bb2";
import { finalDailyBars, l2Bb2EventsFromBars, ns3EventsFromBars, type Ns3EventRow } from "./ns3-events";

// Desde 2025-03-01 (≥ 260 pregões de aquecimento nos seis ETFs); ordem decrescente para nunca perder as barras mais novas.
const BARS_FROM = "2025-03-01T00:00:00Z";
const MAX_ROWS = 5000;

const key = (e: { symbol: string; event_type: string; bar_ts: string }) => `${e.symbol}|${e.event_type}|${new Date(e.bar_ts).toISOString()}`;

export async function runNs3Forward(nowMs = Date.now(), opts: { dryRun?: boolean } = {}) {
  const { data: assets, error: aErr } = await supabaseAdmin.from("assets").select("id, symbol").in("symbol", [...NS3_SYMBOLS]);
  if (aErr) throw new Error(aErr.message);
  const { data: existing, error: xErr } = await supabaseAdmin.from("research_forward_events").select("symbol, event_type, bar_ts, price").eq("setup_code", NS3_CODE);
  if (xErr) throw new Error(xErr.message);
  type Existing = { symbol: string; event_type: string; bar_ts: string; price: unknown };
  const prior: Existing[] = (existing ?? []) as Existing[];
  const have = new Map(prior.map((e) => [key(e), Number(e.price)]));
  const toInsert: Ns3EventRow[] = [];
  const divergent: string[] = [];
  const perSymbol: Record<string, { lastFinalBar: string | null; bars: number; expected: number }> = {};
  for (const a of (assets ?? []) as { id: string; symbol: string }[]) {
    const { data: rows, error } = await supabaseAdmin.from("candles").select("ts, open, high, low, close, volume")
      .eq("asset_id", a.id).eq("timeframe", "1d").gte("ts", BARS_FROM).order("ts", { ascending: false }).limit(MAX_ROWS);
    if (error) throw new Error(error.message);
    const bars = finalDailyBars(rows ?? [], nowMs);
    const events = ns3EventsFromBars(a.symbol, bars);
    perSymbol[a.symbol] = { lastFinalBar: bars.at(-1)?.ts ?? null, bars: bars.length, expected: events.length };
    const expectedKeys = new Set(events.map(key));
    for (const e of events) if (!have.has(key(e))) toInsert.push(e);
    for (const e of prior) if (e.symbol === a.symbol && !expectedKeys.has(key(e))) divergent.push(key(e));
  }
  if (!opts.dryRun && toInsert.length) {
    const { error } = await supabaseAdmin.from("research_forward_events").upsert(toInsert as unknown as Database["public"]["Tables"]["research_forward_events"]["Insert"][], { onConflict: "setup_code,symbol,event_type,bar_ts", ignoreDuplicates: true });
    if (error) throw new Error(error.message);
  }
  return { ok: true, dryRun: opts.dryRun === true, inserted: opts.dryRun ? 0 : toInsert.length, wouldInsert: toInsert.map(key), divergent, perSymbol };
}

export async function runL2Bb2Forward(nowMs = Date.now(), opts: { dryRun?: boolean } = {}) {
  const { data: assets, error: aErr } = await supabaseAdmin.from("assets").select("id, symbol").in("symbol", [...L2_BB2_SYMBOLS]);
  if (aErr) throw new Error(aErr.message);
  const { data: existing, error: xErr } = await supabaseAdmin.from("research_forward_events").select("symbol, event_type, bar_ts, price").eq("setup_code", L2_BB2_CODE);
  if (xErr) throw new Error(xErr.message);
  type Existing = { symbol: string; event_type: string; bar_ts: string; price: unknown };
  const prior: Existing[] = (existing ?? []) as Existing[];
  const have = new Map(prior.map((e) => [key(e), Number(e.price)]));
  const toInsert: Ns3EventRow[] = [];
  const divergent: string[] = [];
  const perSymbol: Record<string, { lastFinalBar: string | null; bars: number; expected: number }> = {};
  for (const a of (assets ?? []) as { id: string; symbol: string }[]) {
    const { data: rows, error } = await supabaseAdmin.from("candles").select("ts, open, high, low, close, volume")
      .eq("asset_id", a.id).eq("timeframe", "1d").gte("ts", BARS_FROM).order("ts", { ascending: false }).limit(MAX_ROWS);
    if (error) throw new Error(error.message);
    const bars = finalDailyBars(rows ?? [], nowMs);
    const events = l2Bb2EventsFromBars(a.symbol, bars);
    perSymbol[a.symbol] = { lastFinalBar: bars.at(-1)?.ts ?? null, bars: bars.length, expected: events.length };
    const expectedKeys = new Set(events.map(key));
    for (const e of events) if (!have.has(key(e))) toInsert.push(e);
    for (const e of prior) if (e.symbol === a.symbol && !expectedKeys.has(key(e))) divergent.push(key(e));
  }
  if (!opts.dryRun && toInsert.length) {
    const { error } = await supabaseAdmin.from("research_forward_events").upsert(toInsert as unknown as Database["public"]["Tables"]["research_forward_events"]["Insert"][], { onConflict: "setup_code,symbol,event_type,bar_ts", ignoreDuplicates: true });
    if (error) throw new Error(error.message);
  }
  return { ok: true, dryRun: opts.dryRun === true, inserted: opts.dryRun ? 0 : toInsert.length, wouldInsert: toInsert.map(key), divergent, perSymbol };
}
