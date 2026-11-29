// Pure rules for the read-only "Painel Simples". Never used by the Engine or portfolios.
import type { TradeBar } from "./virtual-daytrade-exit";

export type Light = "green" | "yellow" | "red";
function clock(ms: number, tz: string) {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hour12: false }).formatToParts(new Date(ms));
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return { day: `${g("year")}-${g("month")}-${g("day")}`, minute: (Number(g("hour")) % 24) * 60 + Number(g("minute")), weekday: g("weekday") };
}
export const MARKETS = {
  B3: { tz: "America/Sao_Paulo", open: 600, close: 1020 }, // 10:00–17:00
  US: { tz: "America/New_York", open: 570, close: 960 }, // 09:30–16:00
} as const;
export function marketDay(ms: number, m: keyof typeof MARKETS) { return clock(ms, MARKETS[m].tz).day; }
export function isMarketOpen(ms: number, m: keyof typeof MARKETS) {
  const c = clock(ms, MARKETS[m].tz), cfg = MARKETS[m];
  return c.weekday !== "Sat" && c.weekday !== "Sun" && c.minute >= cfg.open && c.minute < cfg.close;
}
/** Green: open and fresh prices. Yellow: closed (normal pause) or prices late. Red: open and prices stopped. */
export function marketLight(open: boolean, lastPriceMs: number | null, now: number, maxAgeMin: number): { light: Light; fresh: boolean } {
  const age = lastPriceMs === null ? Infinity : (now - lastPriceMs) / 60_000;
  if (!open) return { light: "yellow", fresh: age <= maxAgeMin };
  if (age <= maxAgeMin) return { light: "green", fresh: true };
  return { light: age <= maxAgeMin * 3 ? "yellow" : "red", fresh: false };
}
/** +1R protection: Modelo 1.0 activates on a closed bar; Modelo 2.0 on a touch (high/low). */
export function protectionActive(bars: TradeBar[], direction: "long" | "short", entry: number, stop: number, mode: "close" | "touch") {
  const r = Math.abs(entry - stop); if (!(r > 0)) return false;
  return bars.some((b) => { const p = mode === "touch" ? (direction === "long" ? b.high : b.low) : b.close; return (direction === "long" ? p - entry : entry - p) >= r; });
}
/** Trailing losing streak among today's closed results (in close order). */
export function lossStreak(nets: number[]) { let n = 0; for (const x of nets) n = x < 0 ? n + 1 : 0; return n; }
export function openPnl(capital: number, direction: "long" | "short", entry: number, price: number) {
  return capital / entry * (direction === "long" ? price - entry : entry - price);
}
