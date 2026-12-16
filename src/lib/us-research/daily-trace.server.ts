// Rastro por barra do registro forward do DIÁRIO dos EUA (SPY/QQQ 1d).
// Para cada barra diária FINAL ainda sem rastro, grava UMA linha em system_logs
// (source us_daily_forward) dizendo o que aconteceu com ela: registrada no Outcome
// Engine, excluída por barra revisada, ou sem candidato do Engine 1.0 (avaliada,
// nenhum setup técnico). Só INSERT em system_logs: não cria candidato nem desfecho,
// então as estatísticas de desfecho não mudam. Barra "aguardando_inscricao" não é
// gravada (o próximo ciclo inscreve e então grava).
import type { Json } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { classifyUsDailyBar, countNewerBars, usDailyBarIsFinal, usDailyBarWasEvaluated, usDailyDecisionFinality, US_DAILY_RULE_VERSION } from "./daily-final";

export const US_DAILY_TRACE_SOURCE = "us_daily_forward";
const LOOKBACK_MS = 21 * 86400_000;
const LABEL: Record<string, string> = {
  sem_candidato: "sem candidato do Engine 1.0 (barra avaliada, nenhum setup técnico detectado)",
  nao_avaliado: "NÃO avaliada pelo Engine 1.0 (nenhum ciclo americano com sucesso enquanto era a barra mais recente)",
  registrado: "decisão registrada no forward (Outcome Engine)",
  excluido_barra_revisada: "decisão excluída do forward: barra revisada depois da decisão",
};

export async function traceUsDailyBars(nowMs = Date.now()) {
  const since = new Date(nowMs - LOOKBACK_MS).toISOString();
  const { data: assets, error: aErr } = await supabaseAdmin.from("assets").select("id, symbol").eq("market", "US").in("symbol", ["SPY", "QQQ"]);
  if (aErr) throw new Error(aErr.message);
  const ids = (assets ?? []).map((a) => a.id);
  if (!ids.length) return { ok: true, inserted: 0, pending: 0 };
  const sym = new Map((assets ?? []).map((a) => [a.id, a.symbol]));

  const [cRes, sRes, rRes, iRes, lRes, suRes] = await Promise.all([
    supabaseAdmin.from("candles").select("asset_id, ts, close").eq("timeframe", "1d").in("asset_id", ids).gte("ts", since).order("ts", { ascending: true }).limit(2000),
    supabaseAdmin.from("signals").select("id, asset_id, generated_at, price, verdict, setup_id, direction").eq("analysis_mode", "us_forward_validation").eq("timeframe", "1d").in("asset_id", ids).gte("generated_at", since).limit(1000),
    supabaseAdmin.from("rejected_candidates").select("id, asset_id, generated_at, price, rejected_stage, setup_id, direction").eq("analysis_mode", "us_forward_validation").eq("timeframe", "1d").in("asset_id", ids).gte("generated_at", since).limit(1000),
    supabaseAdmin.from("analysis_runs").select("started_at").eq("trigger", "us_cron").eq("status", "success").gte("started_at", since).limit(5000),
    supabaseAdmin.from("system_logs").select("context").eq("source", US_DAILY_TRACE_SOURCE).gte("created_at", new Date(nowMs - 2 * LOOKBACK_MS).toISOString()).limit(2000),
    supabaseAdmin.from("setups").select("id, code"),
  ]);
  for (const r of [cRes, sRes, rRes, iRes, lRes, suRes]) if (r.error) throw new Error(r.error.message);

  const setupCode = new Map((suRes.data ?? []).map((s) => [s.id, s.code]));
  const traced = new Set<string>();
  for (const l of lRes.data ?? []) {
    const k = l.context && typeof l.context === "object" && !Array.isArray(l.context) ? (l.context as Record<string, unknown>)["bar_key"] : null;
    if (typeof k === "string") traced.add(k);
  }
  const runStartsMs = (iRes.data ?? []).map((r) => new Date(r.started_at).getTime());
  const barTimes = new Map<string, number[]>();
  for (const c of cRes.data ?? []) barTimes.set(c.asset_id, [...(barTimes.get(c.asset_id) ?? []), new Date(c.ts).getTime()]);

  const decisions = [
    ...(sRes.data ?? []).map((d) => ({ kind: "signal" as const, id: d.id, asset_id: d.asset_id, g: new Date(d.generated_at).getTime(), price: d.price, label: String(d.verdict), setup: d.setup_id ? setupCode.get(d.setup_id) ?? null : null, direction: d.direction })),
    ...(rRes.data ?? []).map((d) => ({ kind: "rejected" as const, id: d.id, asset_id: d.asset_id, g: new Date(d.generated_at).getTime(), price: d.price, label: `REJEITADO (${String(d.rejected_stage)})`, setup: d.setup_id ? setupCode.get(d.setup_id) ?? null : null, direction: d.direction })),
  ];
  const sigIds = decisions.filter((d) => d.kind === "signal").map((d) => d.id);
  const rejIds = decisions.filter((d) => d.kind === "rejected").map((d) => d.id);
  const enrolled = new Set<string>();
  if (sigIds.length) {
    const { data, error } = await supabaseAdmin.from("candidate_outcomes").select("signal_id").in("signal_id", sigIds);
    if (error) throw new Error(error.message);
    for (const r of data ?? []) if (r.signal_id) enrolled.add(r.signal_id);
  }
  if (rejIds.length) {
    const { data, error } = await supabaseAdmin.from("candidate_outcomes").select("rejected_candidate_id").in("rejected_candidate_id", rejIds);
    if (error) throw new Error(error.message);
    for (const r of data ?? []) if (r.rejected_candidate_id) enrolled.add(r.rejected_candidate_id);
  }

  const rows: { level: "info" | "warn"; source: string; message: string; context: NonNullable<Json> }[] = [];
  let pending = 0;
  for (const c of cRes.data ?? []) {
    const barMs = new Date(c.ts).getTime();
    const times = barTimes.get(c.asset_id) ?? [];
    const newerBars = countNewerBars(times, barMs);
    if (!usDailyBarIsFinal({ barMs, nowMs, newerBars })) continue;
    const symbol = sym.get(c.asset_id) ?? c.asset_id;
    const barTs = new Date(barMs).toISOString();
    const barKey = `${symbol}|${barTs}`;
    if (traced.has(barKey)) continue;
    const finalClose = Number(c.close);
    const ds = decisions.filter((d) => d.asset_id === c.asset_id && d.g === barMs).map((d) => ({
      ...d,
      finality: usDailyDecisionFinality({ generatedAtMs: barMs, nowMs, newerBars, decisionPrice: d.price == null ? null : Number(d.price), finalClose }),
      enrolled: enrolled.has(d.id),
    }));
    const newerTimes = times.filter((t) => t > barMs);
    const nextBarMs = newerTimes.length ? Math.min(...newerTimes) : null;
    const evaluated = usDailyBarWasEvaluated({ barMs, nextBarMs, nowMs, runStartsMs });
    const status = classifyUsDailyBar({ evaluated, decisions: ds });
    if (status === "aguardando_inscricao") { pending += 1; continue; }
    rows.push({
      level: status === "nao_avaliado" ? "warn" : "info",
      source: US_DAILY_TRACE_SOURCE,
      message: `${symbol} 1d ${barTs.slice(0, 10)}: ${LABEL[status] ?? status}`,
      context: {
        bar_key: barKey, symbol, bar_ts: barTs, final_close: finalClose, status, rule_version: US_DAILY_RULE_VERSION,
        evaluation_rule: "us_cron_run_in_bar_window",
        decisions: ds.map((d) => ({ kind: d.kind, id: d.id, setup: d.setup, direction: d.direction, decision: d.label, price: d.price == null ? null : Number(d.price), finality: d.finality, enrolled: d.enrolled })),
      } as unknown as NonNullable<Json>,
    });
  }
  if (rows.length) {
    const { error } = await supabaseAdmin.from("system_logs").insert(rows);
    if (error) throw new Error(error.message);
  }
  return { ok: true, inserted: rows.length, pending };
}
