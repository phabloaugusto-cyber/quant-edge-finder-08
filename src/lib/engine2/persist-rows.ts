// Engine 2.0 (Shadow) → linhas de engine2_signal_results. Puro (sem banco), testável.
// leg1 = Engine 1.0 simulado sobre todas as decisões (saída por fechamento);
// leg2 = Engine 2.0 sobre as decisões permitidas (saída intrabar). Retornos em fração.
import { ENGINE2_BLOCKED_SETUP, ENGINE2_OVERNIGHT_LIMIT, ENGINE2_START, ENGINE2_US_FROM_MINUTE, engine2SetupAllowed } from "../engine2-shadow";

export const ENGINE2_PERSIST_VERSION = "2.0-shadow";
/** Decisão sem entrada após este prazo vira "excluded" (não haverá mais dado para ela). */
export const ENGINE2_NO_ENTRY_FINAL_MS = 3 * 24 * 60 * 60_000;

export type E2Mode = "intraday" | "swing";
export type E2Decision = {
  id: string; assetId: string; setupId: string | null; setup: string | null;
  market: "B3" | "US"; timeframe: "15m" | "1h"; direction: "long" | "short";
  decidedAt: string; stop: number; target: number; outcomeId: string | null;
};
export type E2Leg = { entryAt: string; entry: number; exitAt: string | null; exit: number | null; reason: string | null; maxGap?: number | null };
export type E2Row = {
  engine2_version: string; source_signal_id: string; outcome_id: string | null; asset_id: string; setup_id: string | null;
  market: "B3" | "US"; timeframe: "15m" | "1h"; direction: "long" | "short"; mode: E2Mode; decided_at: string;
  entered_at: string | null; entry_price: number | null; stop_price: number; target_price: number;
  e2_allowed: boolean; e2_block_reason: "setup_blocked" | "overnight_gap_gt_limit" | null; max_gap_pct: number | null;
  exit1_price: number | null; exit1_at: string | null; exit1_reason: string | null;
  exit2_price: number | null; exit2_at: string | null; exit2_reason: string | null;
  gross_ret1: number | null; gross_ret2: number | null; cost_rate_round_trip: number; spread_bps_est: number | null;
  net_ret1: number | null; net_ret2: number | null; result_r1: number | null; result_r2: number | null;
  evidence: "forward"; is_in_sample: boolean; rule_params: Record<string, unknown>; status: "open" | "closed" | "excluded"; computed_at: string;
};

export function engine2RuleParams(market: "B3" | "US") {
  return { version: ENGINE2_PERSIST_VERSION, start: ENGINE2_START, blocked_setup: ENGINE2_BLOCKED_SETUP, exit_rule_e2: "intrabar", exit_rule_e1: market === "B3" ? "close" : null,
    overnight_gap_limit: ENGINE2_OVERNIGHT_LIMIT, us_from_minute_ny: market === "US" ? ENGINE2_US_FROM_MINUTE : null, returns: "fraction", cost: "execution_cost_policy.policy" };
}

/** Retorno bruto, líquido (bruto − custo ida e volta da política) e resultado em R. */
export function legReturns(direction: "long" | "short", entry: number, stop: number, exit: number | null, costRate: number) {
  if (exit === null || !(entry > 0)) return { gross: null, net: null, r: null };
  const move = direction === "long" ? exit - entry : entry - exit;
  const risk = Math.abs(entry - stop);
  const gross = move / entry;
  return { gross, net: gross - costRate, r: risk > 0 ? move / risk : null };
}

export function buildEngine2Row(input: {
  decision: E2Decision; mode: E2Mode; leg1: E2Leg | null; leg2: E2Leg | null;
  /** false quando o mercado não tem simulação do Engine 1.0 (US: comparação via outcome_id). */
  leg1Expected: boolean; costRate: number; nowMs: number;
}): E2Row {
  const { decision: d, mode, leg1, leg2, leg1Expected, costRate, nowMs } = input;
  const allowed = engine2SetupAllowed(d.setup);
  const gap = leg2?.maxGap ?? leg1?.maxGap ?? null;
  const gapExcluded = allowed && mode === "swing" && leg2 !== null && (leg2.maxGap ?? 0) > ENGINE2_OVERNIGHT_LIMIT;
  const blockReason = !allowed ? "setup_blocked" : gapExcluded ? "overnight_gap_gt_limit" : null;
  const r1 = leg1 ? legReturns(d.direction, leg1.entry, d.stop, leg1.exit, costRate) : { gross: null, net: null, r: null };
  const r2 = allowed && leg2 ? legReturns(d.direction, leg2.entry, d.stop, leg2.exit, costRate) : { gross: null, net: null, r: null };
  const entryLeg = (allowed ? leg2 : null) ?? leg1;
  const final = nowMs - Date.parse(d.decidedAt) > ENGINE2_NO_ENTRY_FINAL_MS;
  let status: E2Row["status"];
  if (gapExcluded) status = "excluded";
  else if (allowed) status = leg2 ? (leg2.exit !== null ? "closed" : "open") : final ? "excluded" : "open";
  else if (!leg1Expected) status = "closed";
  else status = leg1 ? (leg1.exit !== null ? "closed" : "open") : final ? "excluded" : "open";
  return {
    engine2_version: ENGINE2_PERSIST_VERSION, source_signal_id: d.id, outcome_id: d.outcomeId, asset_id: d.assetId, setup_id: d.setupId,
    market: d.market, timeframe: d.timeframe, direction: d.direction, mode, decided_at: d.decidedAt,
    entered_at: entryLeg?.entryAt ?? null, entry_price: entryLeg?.entry ?? null, stop_price: d.stop, target_price: d.target,
    e2_allowed: allowed, e2_block_reason: blockReason, max_gap_pct: gap === null ? null : gap * 100,
    exit1_price: leg1?.exit ?? null, exit1_at: leg1?.exitAt ?? null, exit1_reason: leg1?.reason ?? null,
    exit2_price: allowed ? leg2?.exit ?? null : null, exit2_at: allowed ? leg2?.exitAt ?? null : null, exit2_reason: allowed ? leg2?.reason ?? null : null,
    gross_ret1: r1.gross, gross_ret2: r2.gross, cost_rate_round_trip: costRate, spread_bps_est: null,
    net_ret1: r1.net, net_ret2: r2.net, result_r1: r1.r, result_r2: r2.r,
    evidence: "forward", is_in_sample: Date.parse(d.decidedAt) < Date.parse(ENGINE2_START),
    rule_params: engine2RuleParams(d.market), status, computed_at: new Date(nowMs).toISOString(),
  };
}
