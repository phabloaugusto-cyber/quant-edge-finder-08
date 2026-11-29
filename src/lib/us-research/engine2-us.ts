// Engine 2.0 (Shadow) on the US forward test: Aprovado 15m, no trend-continuation setup,
// entries from 10:00 NY, +1R trailing on 1-minute Alpaca quotes. Read-only, never writes trades.
import { ENGINE2_START, ENGINE2_US_FROM_MINUTE, engine2SetupAllowed, intrabarTrailExit } from "../engine2-shadow";
import { simulationCosts } from "../simulation-policy";
import { US_CAPITAL, US_CLOSE_MIN, usClock } from "./live-policy";

export type E2Signal = { id: string; assetId: string; createdAt: string; direction: "long" | "short"; stop: number; target: number; setup: string | null };
export type E2Quote = { quoteAt: string; bid: number; ask: number };
export type E2Trade = { signalId: string; assetId: string; direction: "long" | "short"; setup: string | null; entryAt: string; entry: number; exitAt: string | null; exit: number | null; reason: string | null; net: number | null };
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
    if (!q || Date.parse(q.quoteAt) - Date.parse(s.createdAt) > FRESH_MS && usClock(Date.parse(s.createdAt)).minute >= ENGINE2_US_FROM_MINUTE) continue;
    if (Date.parse(q.quoteAt) - Date.parse(s.createdAt) > FRESH_MS + 30 * 60_000) continue;
    const long = s.direction === "long", entry = long ? q.ask : q.bid;
    if (!(long ? s.stop < entry && entry < s.target : s.target < entry && entry < s.stop)) continue;
    used.add(key);
    const path = quotes.filter((x) => Date.parse(x.quoteAt) > Date.parse(q.quoteAt) && usClock(Date.parse(x.quoteAt)).minute < US_CLOSE_MIN).map((x) => { const p = long ? x.bid : x.ask; return { ts: x.quoteAt, open: p, high: p, low: p, close: p }; });
    let exit = intrabarTrailExit({ bars: path, direction: s.direction, entry, stop: s.stop, target: s.target, closeAt: "9999-12-31T00:00:00.000Z", barMs: 0 });
    const sessionOver = usClock(now).day !== day || usClock(now).minute >= US_CLOSE_MIN;
    const last = path[path.length - 1];
    if (!exit && sessionOver && last) exit = { price: last.close, at: last.ts, reason: "fim do pregão regular" };
    const gross = exit ? US_CAPITAL / entry * (long ? exit.price - entry : entry - exit.price) : null;
    trades.push({ signalId: s.id, assetId: s.assetId, direction: s.direction, setup: s.setup, entryAt: q.quoteAt, entry, exitAt: exit?.at ?? null, exit: exit?.price ?? null, reason: exit?.reason ?? null, net: gross === null ? null : gross - simulationCosts(US_CAPITAL, "US") });
  }
  return trades;
}
export { ENGINE2_START };
