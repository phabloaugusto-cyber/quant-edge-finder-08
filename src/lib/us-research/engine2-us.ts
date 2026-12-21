// Engine 2.0 (Shadow) on the US forward test: Aprovado 15m, no trend-continuation setup,
// entries from 10:00 NY, +1R trailing on 1-minute Alpaca quotes. Read-only, never writes trades.
import { ENGINE2_START, ENGINE2_US_FROM_MINUTE, engine2SetupAllowed, intrabarTrailExit } from "../engine2-shadow";
import { simulationCosts } from "../simulation-policy";
import { US_CAPITAL, US_CLOSE_MIN, usClock } from "./live-policy";
import { executionQuoteSpreadBps, EXECUTION_QUOTE_MAX_SPREAD_BPS } from "./execution-policy";

export type E2Signal = { id: string; assetId: string; symbol?: string | null; createdAt: string; direction: "long" | "short"; stop: number; target: number; setup: string | null };
export type E2Quote = { quoteAt: string; bid: number; ask: number };
export type E2Trade = { signalId: string; stop: number; assetId: string; direction: "long" | "short"; setup: string | null; entryAt: string; entry: number; exitAt: string | null; exit: number | null; reason: string | null; net: number | null };
const FRESH_MS = 60 * 60_000;

/** One trade per ETF per NY day; long buys at ask and exits at bid, short the reverse. */
export function simulateEngine2Us(signals: E2Signal[], quotesByAsset: Map<string, E2Quote[]>, now = Date.now()): E2Trade[] {
  const trades: E2Trade[] = []; const used = new Set<string>();
  for (const s of [...signals].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    if (!engine2SetupAllowed(s.setup)) continue;
    const day = usClock(Date.parse(s.createdAt)).day, key = `${s.assetId}:${day}`;
    if (used.has(key)) continue;
    const quotes = (quotesByAsset.get(s.assetId) ?? []).filter((q) => usClock(Date.parse(q.quoteAt)).day === day);
    const q = quotes.find((x) => { const t = Date.parse(x.quoteAt), m = usClock(t).minute; return t >= Date.parse(s.createdAt) && m >= ENGINE2_US_FROM_MINUTE && m < US_CLOSE_MIN - 30; });
    if (!q) continue;
    // Fresh decision: entry within 60 min of the signal, or of 10:00 NY for signals before 10:00.
    const early = usClock(Date.parse(s.createdAt)).minute < ENGINE2_US_FROM_MINUTE;
    if (early ? usClock(Date.parse(q.quoteAt)).minute >= ENGINE2_US_FROM_MINUTE + 60 : Date.parse(q.quoteAt) - Date.parse(s.createdAt) > FRESH_MS) continue;
    const long = s.direction === "long", entry = long ? q.ask : q.bid;
    if (!(long ? s.stop < entry && entry < s.target : s.target < entry && entry < s.stop)) continue;
    used.add(key);
    const path = quotes.filter((x) => Date.parse(x.quoteAt) > Date.parse(q.quoteAt) && usClock(Date.parse(x.quoteAt)).minute < US_CLOSE_MIN).map((x) => { const p = long ? x.bid : x.ask; return { ts: x.quoteAt, open: p, high: p, low: p, close: p }; });
    let exit = intrabarTrailExit({ bars: path, direction: s.direction, entry, stop: s.stop, target: s.target, closeAt: "9999-12-31T00:00:00.000Z", barMs: 0 });
    const sessionOver = usClock(now).day !== day || usClock(now).minute >= US_CLOSE_MIN;
    const last = path[path.length - 1];
    if (!exit && sessionOver && last) exit = { price: last.close, at: last.ts, reason: "fim do pregão regular" };
    const gross = exit ? US_CAPITAL / entry * (long ? exit.price - entry : entry - exit.price) : null;
    trades.push({ signalId: s.id, stop: s.stop, assetId: s.assetId, direction: s.direction, setup: s.setup, entryAt: q.quoteAt, entry, exitAt: exit?.at ?? null, exit: exit?.price ?? null, reason: exit?.reason ?? null, net: gross === null ? null : gross - simulationCosts(US_CAPITAL, "US", s.symbol) });
  }
  return trades;
}
export { ENGINE2_START };

/** Browser loader (public reads). Engine 1.0 side = official trades in the same window. */
export async function loadEngine2Us() {
  const { supabase } = await import("@/integrations/supabase/client");
  const { data: assets, error } = await supabase.from("assets").select("id,symbol").eq("market", "US").in("symbol", ["SPY", "QQQ"]);
  if (error) throw error;
  const ids = (assets ?? []).map((a) => a.id);
  const symbol = new Map((assets ?? []).map((a) => [a.id, a.symbol]));
  const { data: sig, error: e1 } = await supabase.from("signals").select("id,asset_id,created_at,direction,stop_price,target_price,setups(name)").in("asset_id", ids).eq("analysis_mode", "us_forward_validation").eq("timeframe", "15m").eq("verdict", "APROVADO").eq("engine_version", "1.0").gte("created_at", ENGINE2_START).order("created_at").limit(1000);
  if (e1) throw e1;
  const signals: E2Signal[] = (sig ?? []).filter((s) => s.stop_price !== null && s.target_price !== null && s.direction !== "none").map((s) => ({ id: s.id, assetId: s.asset_id, symbol: symbol.get(s.asset_id) ?? null, createdAt: s.created_at, direction: s.direction === "short" ? "short" : "long", stop: Number(s.stop_price), target: Number(s.target_price), setup: (s.setups as { name: string } | null)?.name ?? null }));
  const quotes = new Map<string, E2Quote[]>();
  for (const id of new Set(signals.map((s) => s.assetId))) {
    const rows: E2Quote[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error: e } = await supabase.from("us_execution_quotes").select("quote_at,bid,ask").eq("asset_id", id).gte("quote_at", ENGINE2_START).order("quote_at").range(from, from + 999);
      if (e) throw e;
      rows.push(...(data ?? []).filter((q) => !(executionQuoteSpreadBps({ bid: Number(q.bid), ask: Number(q.ask) }) > EXECUTION_QUOTE_MAX_SPREAD_BPS)).map((q) => ({ quoteAt: q.quote_at, bid: Number(q.bid), ask: Number(q.ask) })));
      if ((data?.length ?? 0) < 1000) break;
    }
    quotes.set(id, rows);
  }
  const trades = simulateEngine2Us(signals, quotes).map((t) => ({ ...t, symbol: symbol.get(t.assetId) ?? "" }));
  return { start: ENGINE2_START, signals: signals.length, blocked: signals.filter((s) => !engine2SetupAllowed(s.setup)).length, trades };
}
