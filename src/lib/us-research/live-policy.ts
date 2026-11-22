// Currency/session adaptations of the virtual C portfolio; not Engine rules.
import { approvedC } from "../simulation-policy";
export { US_COST_RATE } from "../simulation-policy";
export const US_CAPITAL = 100;
export const US_OPEN_MIN = 570;
export const US_CLOSE_MIN = 960;
export function usClock(ms: number) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hour12: false }).formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { day: `${get("year")}-${get("month")}-${get("day")}`, minute: Number(get("hour")) % 24 * 60 + Number(get("minute")), weekday: get("weekday") };
}
export function isUsEntryTime(ms: number) {
  const p = usClock(ms);
  return p.weekday !== "Sat" && p.weekday !== "Sun" && p.minute >= US_OPEN_MIN && p.minute < US_CLOSE_MIN - 30;
}
export function eligibleUsSignal(timeframe: string, verdict: string) {
  return timeframe === "15m" && approvedC(verdict);
}
// Never evaluate an intrabar range that began before the virtual registration.
export function firstUsPostEntryBarEnd(selectedAt: string) {
  const step = 15 * 60_000;
  return Math.ceil(Date.parse(selectedAt) / step) * step + step;
}