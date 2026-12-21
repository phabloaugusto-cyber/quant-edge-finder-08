// WALK-FORWARD (S5) — runner server-side. Lê replay_outcomes (replay-v2), aplica
// walk-forward.ts e grava wf_runs + backtest_windows. NUNCA lê nem grava candidate_outcomes.
// Não está ligado a nenhuma rota/cron: é chamado explicitamente (admin/script).
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json } from "@/integrations/supabase/types";
import { fetchAllPages, REPLAY_V2, REPLAY_V2_OUTPUT_TABLE } from "./replay-v2";
import { computeWindows, summarizeCell, walkForwardSpreads, WF_VERSION, type WfAssetCost, type WfOutcomeRow, type WfParams } from "./walk-forward";

export interface WfSpreadModel {
  /** spreads round-trip em bps por símbolo; a política de custo vem de execution_cost_policy */
  assets: Record<string, { spread_base_bps_rt: number; spread_stress_bps_rt: number }>;
  [k: string]: unknown;
}

export interface RunWalkForwardInput {
  label: string;
  engineVersion: string;
  market: "B3" | "US";
  timeframe: "1d";
  backtestRunIds: string[];
  params: Omit<WfParams, "exclusions" | "flagRanges"> & {
    exclusions: { symbol: string; before: string; flag: string }[];
    flagRanges: { symbol: string; from: string; to: string; flag: string }[];
  };
  spreadModel: WfSpreadModel;
}

export async function runWalkForward(input: RunWalkForwardInput) {
  const { data: assets, error: aErr } = await supabaseAdmin.from("assets").select("id, symbol, market").eq("market", input.market);
  if (aErr) throw new Error(aErr.message);
  const bySymbol = new Map((assets ?? []).map((a: { id: string; symbol: string }) => [a.symbol, a.id]));
  const idOf = (s: string) => {
    const id = bySymbol.get(s);
    if (!id) throw new Error(`Ativo ${s} não encontrado no mercado ${input.market}.`);
    return id;
  };

  const { data: pol, error: pErr } = await supabaseAdmin
    .from("execution_cost_policy").select("cost_rate_round_trip, valid_to")
    .eq("market", input.market).eq("scenario", "policy").is("valid_to", null).maybeSingle();
  if (pErr) throw new Error(pErr.message);
  if (!pol) throw new Error(`Sem custo da política para ${input.market}.`);
  const policyRt = Number(pol.cost_rate_round_trip);

  const costs: Record<string, WfAssetCost> = {};
  for (const [sym, m] of Object.entries(input.spreadModel.assets)) {
    if (!bySymbol.has(sym)) continue;
    costs[idOf(sym)] = {
      policyRt,
      ...walkForwardSpreads(input.market, policyRt, m.spread_base_bps_rt / 1e4, m.spread_stress_bps_rt / 1e4),
    };
  }

  const raw = await fetchAllPages<Record<string, unknown>>((from, to) =>
    supabaseAdmin.from(REPLAY_V2_OUTPUT_TABLE)
      .select("id, asset_id, setup_id, direction, generated_at, exit_ts, status, episode_role, entry_price, exit_price, result_r, decision_status, source, details")
      .in("backtest_run_id", input.backtestRunIds)
      .eq("timeframe", input.timeframe)
      .eq("engine_version", input.engineVersion)
      .eq("source", "signal")
      .order("id", { ascending: true })
      .range(from, to) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: { message: string } | null }>);
  const rows: WfOutcomeRow[] = raw.map((r) => ({
    id: r["id"] as string,
    asset_id: r["asset_id"] as string,
    setup_id: (r["setup_id"] as string | null) ?? null,
    direction: String(r["direction"]),
    generated_at: new Date(String(r["generated_at"])).toISOString(),
    exit_ts: r["exit_ts"] ? new Date(String(r["exit_ts"])).toISOString() : null,
    status: String(r["status"]),
    episode_role: (r["episode_role"] as string | null) ?? null,
    entry_price: r["entry_price"] == null ? null : Number(r["entry_price"]),
    exit_price: r["exit_price"] == null ? null : Number(r["exit_price"]),
    result_r: r["result_r"] == null ? null : Number(r["result_r"]),
    decision_status: (r["decision_status"] as string | null) ?? null,
    source: String(r["source"]),
    candles_available: Number(((r["details"] ?? {}) as Record<string, unknown>)["candles_available_at_decision"] ?? 0),
  }));

  const params: WfParams = {
    ...input.params,
    exclusions: input.params.exclusions.map((e) => ({ assetId: idOf(e.symbol), before: e.before, flag: e.flag })),
    flagRanges: input.params.flagRanges.map((f) => ({ assetId: idOf(f.symbol), from: f.from, to: f.to, flag: f.flag })),
  };
  const windows = computeWindows(rows, costs, params);

  const wfRunId = crypto.randomUUID();
  const { error: rErr } = await supabaseAdmin.from("wf_runs").insert({
    id: wfRunId,
    label: input.label,
    engine_version: input.engineVersion,
    market: input.market,
    timeframe: input.timeframe,
    scheme: "rolling_blocks",
    test_len_months: params.testLenMonths,
    step_months: params.stepMonths,
    warmup_bars: params.warmupBars,
    embargo_bars: params.embargoBars,
    n_min_window: params.nMinWindow,
    range_start: params.rangeStart.slice(0, 10),
    range_end: params.rangeEnd.slice(0, 10),
    source_backtest_run_ids: input.backtestRunIds,
    replay_version: REPLAY_V2,
    params: { wf_version: WF_VERSION, policy_rt: policyRt, exclusions: input.params.exclusions, flag_ranges: input.params.flagRanges, rows_read: rows.length } as unknown as NonNullable<Json>,
    cost_model: input.spreadModel as unknown as NonNullable<Json>,
  });
  if (rErr) throw new Error(rErr.message);

  for (let i = 0; i < windows.length; i += 500) {
    const chunk = windows.slice(i, i + 500).map((w) => ({ ...w, wf_run_id: wfRunId, segment_id: 1, is_oos_engine2: false }));
    const { error } = await supabaseAdmin.from("backtest_windows").insert(chunk);
    if (error) throw new Error(error.message);
  }

  const bySetup = new Map<string, typeof windows>();
  for (const w of windows) bySetup.set(w.setup_id, [...(bySetup.get(w.setup_id) ?? []), w]);
  const cells = [...bySetup.entries()].map(([setupId, ws]) => ({ setupId, ...summarizeCell(ws) }));
  return { wfRunId, rowsRead: rows.length, windows: windows.length, cells };
}
