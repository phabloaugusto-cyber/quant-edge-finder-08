// Engine 2.0 (Shadow): read-only prospective filter + exit over frozen Engine 1.0 decisions.
// Never writes trades, never feeds back into the Engine, Agora or official portfolios.
import type { TradeBar, TradeExit } from "./virtual-daytrade-exit";

/** First session followed live: Monday 30/11/2026 (00:00 BRT). */
export const ENGINE2_START = "2026-11-30T03:00:00.000Z";
export const ENGINE2_BLOCKED_SETUP = "Continuação de tendência";
export const ENGINE2_US_FROM_MINUTE = 600; // 10:00 NY
export const ENGINE2_OVERNIGHT_LIMIT = 0.15;

export function engine2SetupAllowed(setupName: string | null | undefined) {
  return !!setupName && setupName !== ENGINE2_BLOCKED_SETUP;
}

/** Same contract as evaluateDayTradeExit, but +1R trailing activates as soon as the
 *  path touches +1R (high for long, low for short), not on a candle close. The new stop
 *  applies from the next bar/quote, since order inside one bar is unknown. */
export function intrabarTrailExit(input: { bars: TradeBar[]; direction: "long" | "short"; entry: number; stop: number; target: number; closeAt: string; barMs: number }): TradeExit | null {
  const { bars, direction, entry, stop, target, closeAt, barMs } = input;
  const risk = Math.abs(entry - stop);
  if (!Number.isFinite(risk) || risk <= 0 || !Number.isFinite(entry) || entry <= 0) return null;
  const long = direction === "long";
  let activeStop = stop, trailing = false, best = entry;
  for (const bar of bars) {
    const barEnd = new Date(Date.parse(bar.ts) + barMs).toISOString();
    if (long ? bar.low <= activeStop : bar.high >= activeStop) {
      const price = long ? Math.min(activeStop, bar.open) : Math.max(activeStop, bar.open);
      return { price, at: barEnd, reason: trailing ? "proteção +1R intrabar" : "stop" };
    }
    if (long ? bar.high >= target : bar.low <= target) return { price: target, at: barEnd, reason: "alvo" };
    best = long ? Math.max(best, bar.high) : Math.min(best, bar.low);
    if ((long ? best - entry : entry - best) >= risk) {
      const next = long ? best - risk : best + risk;
      activeStop = long ? Math.max(activeStop, next) : Math.min(activeStop, next);
      trailing = true;
    }
  }
  const final = bars[bars.length - 1];
  if (final && Date.parse(final.ts) + barMs === Date.parse(closeAt)) return { price: final.close, at: closeAt, reason: "fim do pregão regular" };
  return null;
}

/** Largest open-vs-previous-close jump while the trade was held (data/split sanity check). */
export function maxGapDuring(bars: TradeBar[], entry: number, from: string, to: string | null) {
  let prev = entry, gap = 0;
  for (const b of bars) {
    const t = Date.parse(b.ts);
    if (t < Date.parse(from) || (to && t >= Date.parse(to))) continue;
    gap = Math.max(gap, Math.abs(b.open / prev - 1)); prev = b.close;
  }
  return gap;
}

export type ShadowStats = { closed: number; open: number; wins: number; losses: number; net: number; profitFactor: number | null; maxDrawdown: number };
export function shadowStats(rows: { net: number | null; exitAt: string | null }[]): ShadowStats {
  const s: ShadowStats = { closed: 0, open: 0, wins: 0, losses: 0, net: 0, profitFactor: null, maxDrawdown: 0 };
  let won = 0, lost = 0, eq = 0, peak = 0;
  for (const r of [...rows].sort((a, b) => (a.exitAt ?? "~").localeCompare(b.exitAt ?? "~"))) {
    if (r.net === null) { s.open++; continue; }
    s.closed++; s.net += r.net; eq += r.net; peak = Math.max(peak, eq); s.maxDrawdown = Math.max(s.maxDrawdown, peak - eq);
    if (r.net > 0) { s.wins++; won += r.net; } else if (r.net < 0) { s.losses++; lost -= r.net; }
  }
  s.profitFactor = lost > 0 ? won / lost : null;
  return s;
}
