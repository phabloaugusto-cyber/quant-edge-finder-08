import { evaluateDayTradeExit, type TradeBar } from "./virtual-daytrade-exit";
import { simulationCosts } from "./simulation-policy";
export type ShadowVariant = "daytrade" | "target_2atr" | "swing";
export type ShadowInput = {
  bars: TradeBar[]; direction: "long" | "short"; entry: number;
  stop: number; target: number; atr: number | null; decisionPrice: number;
  closeAt: string; capital: number; market: string; symbol?: string | null;
};
export function shadowExit(input: ShadowInput, variant: ShadowVariant) {
  if (variant === "target_2atr" && (input.atr === null || !Number.isFinite(input.atr) || input.atr <= 0)) return { status: "missing_atr" as const, exit: null, net: null };
  const target = variant === "target_2atr"
    ? input.decisionPrice + (input.direction === "long" ? 1 : -1) * 2 * Number(input.atr)
    : input.target;
  if (input.direction === "long" ? !(input.stop < input.entry && input.entry < target) : !(target < input.entry && input.entry < input.stop)) return { status: "invalid_levels" as const, exit: null, net: null };
  const sessionBars = variant === "swing" ? input.bars : input.bars.filter((b) => Date.parse(b.ts) + 900_000 <= Date.parse(input.closeAt));
  // The same trailing/gap/stop-first evaluator; infinity disables ONLY session exit.
  const exit = evaluateDayTradeExit({ ...input, bars: sessionBars, target, closeAt: variant === "swing" ? "9999-12-31T00:00:00.000Z" : input.closeAt, barMs: 900_000 });
  if (!exit) return { status: "unresolved" as const, exit: null, net: null };
  const gross = input.capital / input.entry * (input.direction === "long" ? exit.price - input.entry : input.entry - exit.price);
  return { status: "closed" as const, exit, net: gross - simulationCosts(input.capital, input.market, input.symbol) };
}
export function researchDay(ms: number, market: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: market === "US" ? "America/New_York" : "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
}
export function researchSessionClose(day: string, market: string) {
  const minute = market === "US" ? 960 : 1020;
  const base = Date.parse(`${day}T00:00:00Z`) + minute * 60_000;
  if (market !== "US") return new Date(base + 3 * 3600_000).toISOString();
  for (const offset of [4, 5]) {
    const ms = base + offset * 3600_000;
    const hour = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", hour12: false }).format(new Date(ms));
    if (researchDay(ms, "US") === day && hour === "16") return new Date(ms).toISOString();
  }
  throw new Error("Não foi possível resolver o fechamento de Nova York");
}