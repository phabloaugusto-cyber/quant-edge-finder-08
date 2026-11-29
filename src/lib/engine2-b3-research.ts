// Engine 2.0 (Shadow) on B3 1h decisions, followed live from ENGINE2_START. Read-only.
import { supabase } from "@/integrations/supabase/client";
import { SWING_B3_SYMBOLS, simulateSwingB3, type SwingDecision, type SwingTrade } from "./b3-swing";
import { ENGINE2_OVERNIGHT_LIMIT, ENGINE2_START, engine2SetupAllowed, maxGapDuring, shadowStats } from "./engine2-shadow";
import type { TradeBar } from "./virtual-daytrade-exit";

async function paged<T>(fn: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const rows: T[] = [];
  for (let from = 0; ; from += 500) { const { data, error } = await fn(from, from + 499); if (error) throw new Error(error.message); rows.push(...(data ?? [])); if ((data?.length ?? 0) < 500) return rows; }
}

export async function loadEngine2B3() {
  const now = Date.now();
  const { data: assets, error } = await supabase.from("assets").select("id,symbol").eq("market", "B3").in("symbol", [...SWING_B3_SYMBOLS]);
  if (error) throw error;
  const ids = (assets ?? []).map((a) => a.id);
  const signals = ids.length ? await paged((f, t) => supabase.from("signals").select("id,asset_id,generated_at,direction,stop_price,target_price,setups(name)").in("asset_id", ids).eq("timeframe", "1h").eq("verdict", "APROVADO").eq("engine_version", "1.0").gte("generated_at", ENGINE2_START).order("generated_at").order("id").range(f, t)) : [];
  const all: (SwingDecision & { setup: string | null })[] = signals.filter((s) => s.stop_price !== null && s.target_price !== null && s.direction !== "none").map((s) => ({ id: s.id, assetId: s.asset_id, generatedAt: s.generated_at, direction: s.direction === "short" ? "short" : "long", stop: Number(s.stop_price), target: Number(s.target_price), setup: (s.setups as { name: string } | null)?.name ?? null }));
  const v2 = all.filter((d) => engine2SetupAllowed(d.setup));
  const bars = new Map<string, TradeBar[]>();
  for (const id of new Set(all.map((d) => d.assetId))) {
    const rows = await paged((f, t) => supabase.from("candles").select("ts,open,high,low,close").eq("asset_id", id).eq("timeframe", "15m").eq("provider", "yahoo_finance").gte("ts", ENGINE2_START).order("ts").range(f, t));
    bars.set(id, rows.map((b) => ({ ts: b.ts, open: Number(b.open), high: Number(b.high), low: Number(b.low), close: Number(b.close) })).filter((b) => Date.parse(b.ts) + 900_000 <= now));
  }
  const sane = (trades: SwingTrade[]) => {
    const gapped = trades.filter((t) => maxGapDuring(bars.get(t.assetId) ?? [], t.entry, t.entryAt, t.exitAt) > ENGINE2_OVERNIGHT_LIMIT);
    return { stats: shadowStats(trades.filter((t) => !gapped.includes(t))), excluded: gapped.length };
  };
  const intra1 = simulateSwingB3(all, bars, "intraday").trades, intra2 = simulateSwingB3(v2, bars, "intraday", undefined, undefined, "intrabar").trades;
  const swing1 = simulateSwingB3(all, bars, "swing").trades, swing2 = simulateSwingB3(v2, bars, "swing", undefined, undefined, "intrabar").trades;
  const symbol = new Map((assets ?? []).map((a) => [a.id, a.symbol]));
  return {
    start: ENGINE2_START, decisions: all.length, blocked: all.length - v2.length,
    assetsWithDecisions: [...new Set(all.map((d) => symbol.get(d.assetId) ?? ""))].sort(),
    intraday: { v1: { stats: shadowStats(intra1), excluded: 0 }, v2: { stats: shadowStats(intra2), excluded: 0 } },
    swing: { v1: sane(swing1), v2: sane(swing2) },
    trades: swing2.concat(intra2).map((t) => { const d = v2.find((x) => x.id === t.decisionId); return { ...t, symbol: symbol.get(t.assetId) ?? "", direction: d?.direction ?? "long", stop: d?.stop ?? 0, setup: d?.setup ?? null }; }),
    computedAt: new Date(now).toISOString(),
  };
}
