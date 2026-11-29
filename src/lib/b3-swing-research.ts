import { supabase } from "@/integrations/supabase/client";
import { SWING_B3_SYMBOLS, simulateSwingB3, swingStats, type SwingDecision } from "./b3-swing";
import type { TradeBar } from "./virtual-daytrade-exit";

async function paged<T>(fn: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const rows: T[] = [];
  for (let from = 0; ; from += 500) { const { data, error } = await fn(from, from + 499); if (error) throw new Error(error.message); rows.push(...(data ?? [])); if ((data?.length ?? 0) < 500) return rows; }
}

/** Read-only replay of recorded 1h APROVADO decisions; nothing is written. */
export async function loadSwingB3Research() {
  const now = Date.now();
  const { data: assets, error } = await supabase.from("assets").select("id,symbol").eq("market", "B3").in("symbol", [...SWING_B3_SYMBOLS]);
  if (error) throw error;
  const symbolById = new Map((assets ?? []).map((a) => [a.id, a.symbol]));
  const ids = [...symbolById.keys()];
  const signals = ids.length ? await paged((from, to) => supabase.from("signals").select("id,asset_id,generated_at,direction,stop_price,target_price").in("asset_id", ids).eq("timeframe", "1h").eq("verdict", "APROVADO").eq("engine_version", "1.0").order("generated_at").order("id").range(from, to)) : [];
  const decisions: SwingDecision[] = signals.filter((s) => s.stop_price !== null && s.target_price !== null && s.direction !== "none").map((s) => ({ id: s.id, assetId: s.asset_id, generatedAt: s.generated_at, direction: s.direction === "short" ? "short" : "long", stop: Number(s.stop_price), target: Number(s.target_price) }));
  const first = decisions[0]?.generatedAt ?? new Date(now).toISOString();
  const barsByAsset = new Map<string, TradeBar[]>();
  for (const id of new Set(decisions.map((d) => d.assetId))) {
    const bars = await paged((from, to) => supabase.from("candles").select("ts,open,high,low,close").eq("asset_id", id).eq("timeframe", "15m").eq("provider", "yahoo_finance").gte("ts", first).order("ts").range(from, to));
    barsByAsset.set(id, bars.map((b) => ({ ts: b.ts, open: Number(b.open), high: Number(b.high), low: Number(b.low), close: Number(b.close) })).filter((b) => Date.parse(b.ts) + 900_000 <= now));
  }
  const swing = simulateSwingB3(decisions, barsByAsset, "swing");
  const intraday = simulateSwingB3(decisions, barsByAsset, "intraday");
  const perSymbol = [...new Set(decisions.map((d) => d.assetId))].map((id) => ({ symbol: symbolById.get(id) ?? id, swing: swingStats(swing.trades.filter((t) => t.assetId === id)), intraday: swingStats(intraday.trades.filter((t) => t.assetId === id)) }));
  const withData = new Set(decisions.map((d) => symbolById.get(d.assetId)));
  return {
    decisions: decisions.length, first, last: decisions[decisions.length - 1]?.generatedAt ?? first,
    swing: { stats: swingStats(swing.trades), skipped: swing.skipped, trades: swing.trades.map((t) => ({ ...t, symbol: symbolById.get(t.assetId) ?? "" })) },
    intraday: { stats: swingStats(intraday.trades), skipped: intraday.skipped },
    perSymbol, missing: SWING_B3_SYMBOLS.filter((s) => !withData.has(s)), computedAt: new Date(now).toISOString(),
  };
}
