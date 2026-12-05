// Engine 2.0 (Shadow) server-side: recalcula as decisões forward desde ENGINE2_START com as mesmas
// regras/simuladores das telas (b3-swing, engine2-shadow, us-research/engine2-us) e grava em
// engine2_signal_results. Roda DEPOIS do Engine 1.0 no ciclo; nunca escreve em signals, trades
// ou carteiras. Linhas closed/excluded são imutáveis; só linhas open são atualizadas.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { SWING_B3_SYMBOLS, simulateSwingB3, type SwingDecision, type SwingTrade } from "../b3-swing";
import { ENGINE2_START, engine2SetupAllowed, maxGapDuring } from "../engine2-shadow";
import type { TradeBar } from "../virtual-daytrade-exit";
import { simulateEngine2Us, type E2Quote, type E2Signal } from "../us-research/engine2-us";
import { executionQuoteSpreadBps, EXECUTION_QUOTE_MAX_SPREAD_BPS } from "../us-research/execution-policy";
import { buildEngine2Row, ENGINE2_PERSIST_VERSION, type E2Decision, type E2Leg, type E2Row } from "./persist-rows";

type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;
async function paged<T>(fn: (from: number, to: number) => Page<T>, size = 1000) {
  const rows: T[] = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await fn(from, from + size - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < size) return rows;
  }
}
const chunks = <T,>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

async function policyRates() {
  const { data, error } = await supabaseAdmin.from("execution_cost_policy").select("market,cost_rate_round_trip").eq("scenario", "policy").is("valid_to", null);
  if (error) throw new Error(error.message);
  const m = new Map((data ?? []).map((r) => [r.market, Number(r.cost_rate_round_trip)]));
  const b3 = m.get("B3"), us = m.get("US");
  if (!(b3 !== undefined && b3 >= 0) || !(us !== undefined && us >= 0)) throw new Error("execution_cost_policy sem linha vigente para B3/US");
  return { B3: b3, US: us };
}

async function outcomeIds(signalIds: string[]) {
  const map = new Map<string, string>();
  for (const part of chunks(signalIds, 200)) {
    const { data, error } = await supabaseAdmin.from("candidate_outcomes").select("id,signal_id,is_shadow").in("signal_id", part);
    if (error) throw new Error(error.message);
    for (const r of data ?? []) if (r.signal_id && !r.is_shadow && !map.has(r.signal_id)) map.set(r.signal_id, r.id);
  }
  return map;
}

type SigRow = { id: string; asset_id: string; setup_id: string | null; generated_at: string; created_at: string; direction: string; stop_price: number | string | null; target_price: number | string | null; setups: { name: string } | null };

async function b3Rows(rate: number, nowMs: number): Promise<E2Row[]> {
  const { data: assets, error } = await supabaseAdmin.from("assets").select("id,symbol").eq("market", "B3").in("symbol", [...SWING_B3_SYMBOLS]);
  if (error) throw new Error(error.message);
  const ids = (assets ?? []).map((a) => a.id);
  if (!ids.length) return [];
  const sig = await paged<SigRow>((f, t) => supabaseAdmin.from("signals").select("id,asset_id,setup_id,generated_at,created_at,direction,stop_price,target_price,setups(name)").in("asset_id", ids).eq("timeframe", "1h").eq("verdict", "APROVADO").eq("engine_version", "1.0").gte("generated_at", ENGINE2_START).order("generated_at").order("id").range(f, t) as unknown as Page<SigRow>, 500);
  const valid = sig.filter((s) => s.stop_price !== null && s.target_price !== null && (s.direction === "long" || s.direction === "short"));
  const all: (SwingDecision & { setup: string | null })[] = valid.map((s) => ({ id: s.id, assetId: s.asset_id, generatedAt: s.generated_at, direction: s.direction === "short" ? "short" : "long", stop: Number(s.stop_price), target: Number(s.target_price), setup: s.setups?.name ?? null }));
  const v2 = all.filter((d) => engine2SetupAllowed(d.setup));
  const bars = new Map<string, TradeBar[]>();
  for (const id of new Set(all.map((d) => d.assetId))) {
    const rows = await paged<{ ts: string; open: number; high: number; low: number; close: number }>((f, t) => supabaseAdmin.from("candles").select("ts,open,high,low,close").eq("asset_id", id).eq("timeframe", "15m").eq("provider", "yahoo_finance").gte("ts", ENGINE2_START).order("ts").range(f, t) as unknown as Page<{ ts: string; open: number; high: number; low: number; close: number }>, 500);
    bars.set(id, rows.map((b) => ({ ts: b.ts, open: Number(b.open), high: Number(b.high), low: Number(b.low), close: Number(b.close) })).filter((b) => Date.parse(b.ts) + 900_000 <= nowMs));
  }
  const toLeg = (t: SwingTrade | undefined): E2Leg | null => t ? { entryAt: t.entryAt, entry: t.entry, exitAt: t.exitAt, exit: t.exit, reason: t.reason, maxGap: maxGapDuring(bars.get(t.assetId) ?? [], t.entry, t.entryAt, t.exitAt) } : null;
  const byId = (ts: SwingTrade[]) => new Map(ts.map((t) => [t.decisionId, t]));
  const legs = {
    intraday: { v1: byId(simulateSwingB3(all, bars, "intraday").trades), v2: byId(simulateSwingB3(v2, bars, "intraday", undefined, undefined, "intrabar").trades) },
    swing: { v1: byId(simulateSwingB3(all, bars, "swing").trades), v2: byId(simulateSwingB3(v2, bars, "swing", undefined, undefined, "intrabar").trades) },
  };
  const outcomes = await outcomeIds(valid.map((s) => s.id));
  const meta = new Map(valid.map((s) => [s.id, s]));
  const rows: E2Row[] = [];
  for (const d of all) {
    const decision: E2Decision = { id: d.id, assetId: d.assetId, setupId: meta.get(d.id)?.setup_id ?? null, setup: d.setup, market: "B3", timeframe: "1h", direction: d.direction, decidedAt: d.generatedAt, stop: d.stop, target: d.target, outcomeId: outcomes.get(d.id) ?? null };
    for (const mode of ["intraday", "swing"] as const) {
      rows.push(buildEngine2Row({ decision, mode, leg1: toLeg(legs[mode].v1.get(d.id)), leg2: toLeg(legs[mode].v2.get(d.id)), leg1Expected: true, costRate: rate, nowMs }));
    }
  }
  return rows;
}

async function usRows(rate: number, nowMs: number): Promise<E2Row[]> {
  const { data: assets, error } = await supabaseAdmin.from("assets").select("id,symbol").eq("market", "US").in("symbol", ["SPY", "QQQ"]);
  if (error) throw new Error(error.message);
  const ids = (assets ?? []).map((a) => a.id);
  if (!ids.length) return [];
  const sig = await paged<SigRow>((f, t) => supabaseAdmin.from("signals").select("id,asset_id,setup_id,generated_at,created_at,direction,stop_price,target_price,setups(name)").in("asset_id", ids).eq("analysis_mode", "us_forward_validation").eq("timeframe", "15m").eq("verdict", "APROVADO").eq("engine_version", "1.0").gte("created_at", ENGINE2_START).order("created_at").order("id").range(f, t) as unknown as Page<SigRow>, 500);
  const valid = sig.filter((s) => s.stop_price !== null && s.target_price !== null && (s.direction === "long" || s.direction === "short"));
  const signals: E2Signal[] = valid.map((s) => ({ id: s.id, assetId: s.asset_id, createdAt: s.created_at, direction: s.direction === "short" ? "short" : "long", stop: Number(s.stop_price), target: Number(s.target_price), setup: s.setups?.name ?? null }));
  const quotes = new Map<string, E2Quote[]>();
  for (const id of new Set(signals.map((s) => s.assetId))) {
    const rows = await paged<{ quote_at: string; bid: number; ask: number }>((f, t) => supabaseAdmin.from("us_execution_quotes").select("quote_at,bid,ask").eq("asset_id", id).gte("quote_at", ENGINE2_START).order("quote_at").range(f, t) as unknown as Page<{ quote_at: string; bid: number; ask: number }>);
    quotes.set(id, rows.filter((q) => !(executionQuoteSpreadBps({ bid: Number(q.bid), ask: Number(q.ask) }) > EXECUTION_QUOTE_MAX_SPREAD_BPS)).map((q) => ({ quoteAt: q.quote_at, bid: Number(q.bid), ask: Number(q.ask) })));
  }
  const trades = new Map(simulateEngine2Us(signals, quotes, nowMs).map((t) => [t.signalId, t]));
  const outcomes = await outcomeIds(valid.map((s) => s.id));
  const meta = new Map(valid.map((s) => [s.id, s]));
  return signals.map((s) => {
    const t = trades.get(s.id);
    const leg2: E2Leg | null = t ? { entryAt: t.entryAt, entry: t.entry, exitAt: t.exitAt, exit: t.exit, reason: t.reason, maxGap: null } : null;
    const decision: E2Decision = { id: s.id, assetId: s.assetId, setupId: meta.get(s.id)?.setup_id ?? null, setup: s.setup, market: "US", timeframe: "15m", direction: s.direction, decidedAt: s.createdAt, stop: s.stop, target: s.target, outcomeId: outcomes.get(s.id) ?? null };
    return buildEngine2Row({ decision, mode: "intraday", leg1: null, leg2, leg1Expected: false, costRate: rate, nowMs });
  });
}

/** Grava/atualiza engine2_signal_results. Só toca linhas open (ou novas). */
export async function persistEngine2Shadow(nowMs = Date.now()) {
  const rates = await policyRates();
  const errors: string[] = [];
  const rows: E2Row[] = [];
  try { rows.push(...(await b3Rows(rates.B3, nowMs))); } catch (e) { errors.push(`B3: ${e instanceof Error ? e.message : String(e)}`); }
  try { rows.push(...(await usRows(rates.US, nowMs))); } catch (e) { errors.push(`US: ${e instanceof Error ? e.message : String(e)}`); }
  // closed/excluded são imutáveis; única exceção: preencher outcome_id que ainda não existia.
  const stored = new Map<string, { status: string; outcome_id: string | null }>();
  for (const part of chunks([...new Set(rows.map((r) => r.source_signal_id))], 200)) {
    const { data, error } = await supabaseAdmin.from("engine2_signal_results").select("source_signal_id,mode,status,outcome_id").eq("engine2_version", ENGINE2_PERSIST_VERSION).in("source_signal_id", part);
    if (error) throw new Error(error.message);
    for (const r of data ?? []) stored.set(`${r.source_signal_id}:${r.mode}`, { status: r.status, outcome_id: r.outcome_id });
  }
  const frozen = new Set<string>();
  const todo: E2Row[] = [];
  for (const r of rows) {
    const key = `${r.source_signal_id}:${r.mode}`, s = stored.get(key);
    if (!s || s.status === "open") { todo.push(r); continue; }
    frozen.add(key);
    if (s.outcome_id === null && r.outcome_id !== null) {
      const { error } = await supabaseAdmin.from("engine2_signal_results").update({ outcome_id: r.outcome_id }).eq("source_signal_id", r.source_signal_id).eq("mode", r.mode).eq("engine2_version", ENGINE2_PERSIST_VERSION).is("outcome_id", null);
      if (error) throw new Error(error.message);
    }
  }
  for (const part of chunks(todo, 200)) {
    const { error } = await supabaseAdmin.from("engine2_signal_results").upsert(part as never, { onConflict: "source_signal_id,mode,engine2_version", ignoreDuplicates: false });
    if (error) throw new Error(error.message);
  }
  return { ok: errors.length === 0, computed: rows.length, written: todo.length, frozen: frozen.size, b3: rows.filter((r) => r.market === "B3").length, us: rows.filter((r) => r.market === "US").length, errors };
}
