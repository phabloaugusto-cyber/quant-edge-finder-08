// Read-only B3 swing research. Consumes frozen Engine 1.0 decisions; never feeds back into the Engine or Agora.
import { evaluateDayTradeExit, type TradeBar } from "./virtual-daytrade-exit";
import { intrabarTrailExit } from "./engine2-shadow";
import { researchDay, researchSessionClose } from "./simulation-shadow";

export const SWING_B3_SYMBOLS = ["PETR4", "VALE3", "ITUB4", "BBAS3", "WEGE3", "PRIO3", "SUZB3", "RENT3", "ELET3", "SBSP3"] as const;
export const SWING_B3_COST_RATE = 0.0006; // ida e volta, premissa estimada
export const SWING_MAX_SESSIONS = 10;
export const SWING_CAPITAL = 100;
const DEFAULT_BAR_MS = 900_000;
const DECISION_BAR_MS = 3_600_000;

export type SwingDecision = { id: string; assetId: string; generatedAt: string; direction: "long" | "short"; stop: number; target: number };
export type SwingMode = "swing" | "intraday";
export type SwingTrade = { decisionId: string; assetId: string; mode: SwingMode; entryAt: string; entry: number; exitAt: string | null; exit: number | null; reason: string | null; gross: number | null; costs: number; net: number | null; sessions: number };
export type SwingStats = { n: number; closed: number; open: number; wins: number; losses: number; gross: number; costs: number; net: number; profitFactor: number | null; maxDrawdown: number };

export function swingCosts(capital: number) { return capital * SWING_B3_COST_RATE; }

/** Exit with no forced session close: stop, target, +1R trailing, or close of the Nth session (entry day = 1). */
export function swingExit(input: { bars: TradeBar[]; direction: "long" | "short"; entry: number; stop: number; target: number; maxSessions?: number; barMs?: number; intrabar?: boolean }) {
  const BAR_MS = input.barMs ?? DEFAULT_BAR_MS;
  const max = input.maxSessions ?? SWING_MAX_SESSIONS;
  const days: string[] = [];
  for (const b of input.bars) { const d = researchDay(Date.parse(b.ts), "B3"); if (days[days.length - 1] !== d) days.push(d); }
  const allowed = new Set(days.slice(0, max));
  const window = input.bars.filter((b) => allowed.has(researchDay(Date.parse(b.ts), "B3")));
  const hit = (input.intrabar ? intrabarTrailExit : evaluateDayTradeExit)({ bars: window, direction: input.direction, entry: input.entry, stop: input.stop, target: input.target, closeAt: "9999-12-31T00:00:00.000Z", barMs: BAR_MS });
  if (hit) return { ...hit, sessions: new Set(window.filter((b) => Date.parse(b.ts) + BAR_MS <= Date.parse(hit.at)).map((b) => researchDay(Date.parse(b.ts), "B3"))).size };
  const last = window[window.length - 1];
  // Time limit only once the Nth session is complete (a later session exists in the data).
  if (days.length > max && last) return { price: last.close, at: new Date(Date.parse(last.ts) + BAR_MS).toISOString(), reason: `limite de ${max} pregões`, sessions: max };
  return null;
}

function validLevels(d: SwingDecision, entry: number) {
  return d.direction === "long" ? d.stop < entry && entry < d.target : d.target < entry && entry < d.stop;
}

/** Causal entry: close of the first 15m bar after the 1h decision candle closes. One position per asset at a time. */
export function simulateSwingB3(decisions: SwingDecision[], barsByAsset: Map<string, TradeBar[]>, mode: SwingMode, capital = SWING_CAPITAL, barMsByAsset: Map<string, number> = new Map(), exitRule: "close" | "intrabar" = "close") {
  const trades: SwingTrade[] = []; let skipped = 0;
  const busyUntil = new Map<string, number>();
  for (const d of [...decisions].sort((a, b) => a.generatedAt.localeCompare(b.generatedAt) || a.id.localeCompare(b.id))) {
    const bars = barsByAsset.get(d.assetId) ?? [];
    const BAR_MS = barMsByAsset.get(d.assetId) ?? DEFAULT_BAR_MS;
    const decisionEnd = Date.parse(d.generatedAt) + DECISION_BAR_MS;
    if ((busyUntil.get(d.assetId) ?? 0) > decisionEnd) continue;
    const quote = bars.find((b) => Date.parse(b.ts) >= decisionEnd);
    if (!quote) { skipped++; continue; }
    const entryAtMs = Date.parse(quote.ts) + BAR_MS;
    const day = researchDay(Date.parse(quote.ts), "B3");
    const closeAt = researchSessionClose(day, "B3");
    if (mode === "intraday" && entryAtMs >= Date.parse(closeAt) - 1_800_000) { skipped++; continue; }
    if (!validLevels(d, quote.close)) { skipped++; continue; }
    const post = bars.filter((b) => Date.parse(b.ts) >= entryAtMs);
    const exit = mode === "swing"
      ? swingExit({ bars: post, direction: d.direction, entry: quote.close, stop: d.stop, target: d.target, barMs: BAR_MS, intrabar: exitRule === "intrabar" })
      : (() => { const e = (exitRule === "intrabar" ? intrabarTrailExit : evaluateDayTradeExit)({ bars: post.filter((b) => Date.parse(b.ts) + BAR_MS <= Date.parse(closeAt)), direction: d.direction, entry: quote.close, stop: d.stop, target: d.target, closeAt, barMs: BAR_MS }); return e ? { ...e, sessions: 1 } : null; })();
    const costs = swingCosts(capital);
    const gross = exit ? capital / quote.close * (d.direction === "long" ? exit.price - quote.close : quote.close - exit.price) : null;
    trades.push({ decisionId: d.id, assetId: d.assetId, mode, entryAt: new Date(entryAtMs).toISOString(), entry: quote.close, exitAt: exit?.at ?? null, exit: exit?.price ?? null, reason: exit?.reason ?? null, gross, costs, net: gross === null ? null : gross - costs, sessions: exit?.sessions ?? 0 });
    busyUntil.set(d.assetId, exit ? Date.parse(exit.at) : Number.POSITIVE_INFINITY);
  }
  return { trades, skipped };
}

export function swingStats(trades: SwingTrade[]): SwingStats {
  const s: SwingStats = { n: trades.length, closed: 0, open: 0, wins: 0, losses: 0, gross: 0, costs: 0, net: 0, profitFactor: null, maxDrawdown: 0 };
  let won = 0, lost = 0, equity = 0, peak = 0;
  for (const t of [...trades].filter((t) => t.net !== null).sort((a, b) => (a.exitAt ?? "").localeCompare(b.exitAt ?? ""))) {
    const net = t.net ?? 0;
    s.closed++; s.gross += t.gross ?? 0; s.costs += t.costs; s.net += net;
    if (net > 0) { s.wins++; won += net; } else if (net < 0) { s.losses++; lost -= net; }
    equity += net; peak = Math.max(peak, equity); s.maxDrawdown = Math.max(s.maxDrawdown, peak - equity);
  }
  s.open = s.n - s.closed;
  s.profitFactor = lost > 0 ? won / lost : null;
  return s;
}
