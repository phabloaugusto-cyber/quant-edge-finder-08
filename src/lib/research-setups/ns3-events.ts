// NS3: eventos forward (sinal, entrada, saída) a partir de barras diárias FINAIS. Puro (sem banco), testável.
// Barra final = fechamento + 18h e 2 barras diárias mais novas gravadas, ou 5 dias se a série parar (regra do diário dos EUA).
import { countNewerBars, usDailyBarIsFinal } from "@/lib/us-research/daily-final";
import { isFillerBar, ns3Episodes, ns3Returns, NS3_CODE, NS3_FORWARD_FROM, type Ns3Bar } from "./ns3";
import { l2Bb2Episodes, l2Bb2Returns, L2_BB2_CODE, L2_BB2_FORWARD_FROM } from "./l2-bb2";

export function finalDailyBars(rows: readonly { ts: string; open: unknown; high: unknown; low: unknown; close: unknown; volume: unknown }[], nowMs: number): Ns3Bar[] {
  const bars = rows.map((r) => ({ ts: new Date(r.ts).toISOString(), open: Number(r.open), high: Number(r.high), low: Number(r.low), close: Number(r.close), volume: Number(r.volume ?? 0) }));
  const times = bars.filter((b) => Number.isFinite(b.close)).map((b) => Date.parse(b.ts));
  return bars
    .filter((b) => Number.isFinite(b.close) && Number.isFinite(b.open))
    .filter((b) => usDailyBarIsFinal({ barMs: Date.parse(b.ts), nowMs, newerBars: countNewerBars(times, Date.parse(b.ts)) }) && !isFillerBar(b))
    .sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
}

export type Ns3EventRow = {
  setup_code: string; symbol: string; timeframe: string; event_type: "signal" | "entry" | "exit"; bar_ts: string; price: number;
  signal_ts: string | null; entry_ts: string | null; entry_price: number | null; exit_signal_ts: string | null; exit_reason: string | null;
  bars_held: number | null; gross_pct: number | null; net_base_pct: number | null; net_stress_pct: number | null;
  cost_base_bps: number | null; cost_stress_bps: number | null; details: Record<string, unknown>;
};

/** Eventos (sinal, entrada, saída) que as barras finais determinam a partir de NS3_FORWARD_FROM. */
export function ns3EventsFromBars(symbol: string, bars: readonly Ns3Bar[], fromTs = NS3_FORWARD_FROM): Ns3EventRow[] {
  const out: Ns3EventRow[] = [];
  const blank = { setup_code: NS3_CODE, symbol, timeframe: "1d", signal_ts: null, entry_ts: null, entry_price: null, exit_signal_ts: null, exit_reason: null,
    bars_held: null, gross_pct: null, net_base_pct: null, net_stress_pct: null, cost_base_bps: null, cost_stress_bps: null };
  for (const ep of ns3Episodes(bars, { fromTs })) {
    out.push({ ...blank, event_type: "signal", bar_ts: ep.signalTs, price: ep.signalClose, details: { sma200: ep.sma200, rsi2: ep.rsi2, episode_role: "primary" } });
    if (ep.entryTs == null || ep.entryPrice == null) continue;
    out.push({ ...blank, event_type: "entry", bar_ts: ep.entryTs, price: ep.entryPrice, signal_ts: ep.signalTs, details: { episode_role: "primary" } });
    if (ep.status !== "closed" || ep.exitTs == null || ep.exitPrice == null) continue;
    const r = ns3Returns(symbol, ep.entryPrice, ep.exitPrice);
    out.push({ ...blank, event_type: "exit", bar_ts: ep.exitTs, price: ep.exitPrice, signal_ts: ep.signalTs, entry_ts: ep.entryTs, entry_price: ep.entryPrice,
      exit_signal_ts: ep.exitSignalTs, exit_reason: ep.exitReason, bars_held: ep.barsHeld, gross_pct: r.grossPct, net_base_pct: r.netBasePct,
      net_stress_pct: r.netStressPct, cost_base_bps: r.costBaseBps, cost_stress_bps: r.costStressBps, details: { episode_role: "primary" } });
  }
  return out;
}

/** Eventos forward de L2_03_BB2 no mesmo formato dos eventos NS3. */
export function l2Bb2EventsFromBars(symbol: string, bars: readonly Ns3Bar[], fromTs = L2_BB2_FORWARD_FROM): Ns3EventRow[] {
  const out: Ns3EventRow[] = [];
  const blank = { setup_code: L2_BB2_CODE, symbol, timeframe: "1d", signal_ts: null, entry_ts: null, entry_price: null, exit_signal_ts: null, exit_reason: null,
    bars_held: null, gross_pct: null, net_base_pct: null, net_stress_pct: null, cost_base_bps: null, cost_stress_bps: null };
  for (const ep of l2Bb2Episodes(bars, { fromTs })) {
    out.push({ ...blank, event_type: "signal", bar_ts: ep.signalTs, price: ep.signalClose, details: { sma200: ep.sma200, sma20: ep.sma20, sd20: ep.sd20, lowerBand: ep.lowerBand, episode_role: "primary" } });
    if (ep.entryTs == null || ep.entryPrice == null) continue;
    out.push({ ...blank, event_type: "entry", bar_ts: ep.entryTs, price: ep.entryPrice, signal_ts: ep.signalTs, details: { episode_role: "primary" } });
    if (ep.status !== "closed" || ep.exitTs == null || ep.exitPrice == null) continue;
    const r = l2Bb2Returns(symbol, ep.entryPrice, ep.exitPrice);
    out.push({ ...blank, event_type: "exit", bar_ts: ep.exitTs, price: ep.exitPrice, signal_ts: ep.signalTs, entry_ts: ep.entryTs, entry_price: ep.entryPrice,
      exit_signal_ts: ep.exitSignalTs, exit_reason: ep.exitReason, bars_held: ep.barsHeld, gross_pct: r.grossPct, net_base_pct: r.netBasePct,
      net_stress_pct: r.netStressPct, cost_base_bps: r.costBaseBps, cost_stress_bps: r.costStressBps, details: { episode_role: "primary" } });
  }
  return out;
}
