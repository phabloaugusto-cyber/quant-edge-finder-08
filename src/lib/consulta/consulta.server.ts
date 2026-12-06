// Consulta de operação (servidor). SOMENTE LEITURA: assets, candles (1d), consulta_* e economic_events.
// Estado atual calculado na hora das barras diárias FINAIS de `candles`; estatísticas dos análogos e calibração pré-calculadas
// offline (DESIGN.md) e lidas de consulta_analog_stats / consulta_calibration / consulta_power. Não toca Engine 1.0/2.0 nem setups.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { CONSULTA_HORIZONS, CONSULTA_SYMBOLS, currentState, finalBars, localDate, suspectInWindow } from "./features";
import { costShareOfMove, displayVerdict, riskPlan, toStatsRow, type Direction, type MaxLoss, type PowerStatus } from "./consulta";

export type ConsultaInput = { symbol: string; direction: Direction; horizon: number; maxLoss: MaxLoss };
const ALL = [...CONSULTA_SYMBOLS.B3, ...CONSULTA_SYMBOLS.US] as readonly string[];
const n = (v: unknown) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));

export async function runConsulta(input: ConsultaInput, nowMs = Date.now()) {
  if (!ALL.includes(input.symbol)) throw new Error("Ativo fora do universo da consulta.");
  if (!(CONSULTA_HORIZONS as readonly number[]).includes(input.horizon)) throw new Error("Horizonte inválido.");
  if (input.direction !== "compra" && input.direction !== "venda") throw new Error("Direção inválida.");
  const market = (CONSULTA_SYMBOLS.US as readonly string[]).includes(input.symbol) ? "US" : "B3";

  const { data: run, error: rErr } = await supabaseAdmin.from("consulta_runs").select("*").order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (rErr) throw new Error(rErr.message);
  if (!run) throw new Error("Calibração da consulta ainda não carregada.");
  const { data: asset, error: aErr } = await supabaseAdmin.from("assets").select("id, symbol, market").eq("symbol", input.symbol).maybeSingle();
  if (aErr) throw new Error(aErr.message);
  if (!asset) throw new Error("Ativo não encontrado.");
  const { data: rows, error: cErr } = await supabaseAdmin.from("candles").select("ts, open, high, low, close, volume")
    .eq("asset_id", asset.id).eq("timeframe", "1d").order("ts", { ascending: false }).limit(1000);
  if (cErr) throw new Error(cErr.message);
  const bars = finalBars(rows ?? [], nowMs);
  const state = currentState(bars);
  const last = bars.at(-1) ?? null;

  const [stats, cal, pow, evCount, ev] = await Promise.all([
    supabaseAdmin.from("consulta_analog_stats").select("*").eq("run_id", run.run_id).eq("symbol", input.symbol).eq("horizon", input.horizon).eq("direction", input.direction),
    supabaseAdmin.from("consulta_calibration").select("*").eq("run_id", run.run_id).eq("market", market).eq("horizon", input.horizon).eq("direction", input.direction),
    supabaseAdmin.from("consulta_power").select("*").eq("run_id", run.run_id).eq("market", market).eq("horizon", input.horizon).eq("direction", input.direction).maybeSingle(),
    supabaseAdmin.from("economic_events").select("id", { count: "exact", head: true }),
    supabaseAdmin.from("economic_events").select("code, title, country, importance, scheduled_at")
      .gte("scheduled_at", new Date(nowMs).toISOString()).lte("scheduled_at", new Date(nowMs + (input.horizon * 7 / 5 + 3) * 86_400_000).toISOString()).order("scheduled_at").limit(20),
  ]);
  for (const q of [stats, cal, pow, evCount, ev]) if (q.error) throw new Error(q.error.message);
  const all = ((stats.data ?? []) as Record<string, unknown>[]).map(toStatsRow);
  const pick = (scope: string, cell: string) => all.find((r) => r.scope === scope && r.cell === cell) ?? null;
  const cell = state?.cell ?? null;
  const mkt = cell ? pick("mercado", cell) : null, own = cell ? pick("ativo", cell) : null;
  const baseMkt = pick("mercado", "ALL"), baseOwn = pick("ativo", "ALL");
  const power = pow.data as Record<string, unknown> | null;
  const status = (power?.["status"] ?? null) as PowerStatus | null;
  const costBps = mkt?.cost_bps ?? baseOwn?.cost_bps ?? 0;
  const verdict = mkt ? displayVerdict(mkt.verdict, mkt.confidence, status) : null;
  const risk = state && last ? riskPlan(state, last.close, input.direction, costBps, input.maxLoss) : null;
  const dq: string[] = [];
  if (!state) dq.push(`Histórico diário final insuficiente em candles (${bars.length} barras; são necessárias 777).`);
  for (const s of suspectInWindow(input.symbol, market, bars)) dq.push(`A janela de cálculo contém a barra suspeita de ${s.date} (${s.barsAgo} pregões atrás; salto não confirmado). Regime e volatilidade podem estar distorcidos.`);
  if (last && nowMs - Date.parse(last.ts) > 6 * 86_400_000) dq.push(`Última barra final é de ${localDate(last.ts, market)}: dado possivelmente atrasado.`);
  return {
    input, market,
    run: { runId: String(run.run_id), dataThrough: String(run.data_through), designSha256: String(run.design_sha256) },
    asOf: last ? { ts: last.ts, date: localDate(last.ts, market), close: last.close, bars: bars.length } : null,
    state, dq,
    analogs: { market: mkt, asset: own, baselineMarket: baseMkt, baselineAsset: baseOwn },
    verdict,
    power: power ? { status, d1: n(power["d1"]), p1Holm: n(power["p1_holm"]), d2: n(power["d2"]), p2Holm: n(power["p2_holm"]), periodStart: String(power["period_start"] ?? ""), periodEnd: String(power["period_end"] ?? "") } : null,
    calibration: ((cal.data ?? []) as Record<string, unknown>[]).map((r) => ({ bucket: String(r["bucket"]), n: n(r["n"]), n_eff: n(r["n_eff"]), mean_net: n(r["mean_net"]), pct_fav: n(r["pct_fav"]), median_net: n(r["median_net"]), p10_net: n(r["p10_net"]), worst_net: n(r["worst_net"]), mae_median: n(r["mae_median"]), mae_p90: n(r["mae_p90"]), stop_rate: n(r["stop_rate"]) })),
    risk,
    context: {
      costBps, costShareOfMove: costShareOfMove(costBps, baseOwn?.median_abs_gross ?? null), typicalMove: baseOwn?.median_abs_gross ?? null,
      events: { total: evCount.count ?? 0, upcoming: (ev.data ?? []) as { code: string; title: string; country: string; importance: string; scheduled_at: string }[] },
    },
  };
}
export type ConsultaResult = Awaited<ReturnType<typeof runConsulta>>;
