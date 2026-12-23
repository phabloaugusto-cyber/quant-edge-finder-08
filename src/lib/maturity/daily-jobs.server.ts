// Jobs pós-ciclo, isolados do Engine 1.0: (1) persistência do Engine 2.0 (Shadow) a cada ciclo;
// (2) uma vez por dia útil após 18:30 BRT: monitor de qualidade de dado e recálculo da maturidade.
// Qualquer falha aqui é devolvida no JSON do ciclo e não interrompe nada.
// O resumo de cada execução (incluindo o NS3) também vai para system_logs (source post_cycle), para não
// se perder quando a chamada HTTP do agendamento estoura o tempo limite. Só INSERT.
import type { Json } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { shouldRunDailyJobs } from "./daily-jobs";

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function runPostCycleJobs(nowMs = Date.now()) {
  const startedAt = Date.now();
  const out: { engine2?: unknown; ns3?: unknown; l2Bb2?: unknown; l3Monthly?: unknown; usDailyTrace?: unknown; daily?: unknown } = {};
  const finish = async () => {
    try {
      await supabaseAdmin.from("system_logs").insert({ level: "info", source: "post_cycle", message: "Pós-ciclo: Engine 2.0, NS3, L2_03_BB2, rastro do diário EUA e jobs diários", context: out as unknown as NonNullable<Json>, duration_ms: Date.now() - startedAt });
    } catch { /* registro best-effort: nunca derruba o ciclo */ }
    return out;
  };
  try {
    const { persistEngine2Shadow } = await import("../engine2/persist.server");
    out.engine2 = await persistEngine2Shadow(nowMs);
  } catch (e) { out.engine2 = { ok: false, error: msg(e) }; }

  // Forward pré-registrado NS3 (SPY/QQQ 1d, só barras finais, só INSERT). Falha isolada.
  try {
    const { runNs3Forward } = await import("../research-setups/ns3-forward.server");
    out.ns3 = await runNs3Forward(nowMs);
  } catch (e) { out.ns3 = { ok: false, error: msg(e) }; }

  // Forward pré-registrado L2_03_BB2 (seis ETFs 1d, só barras finais, só INSERT). Falha isolada.
  try {
    const { runL2Bb2Forward } = await import("../research-setups/ns3-forward.server");
    out.l2Bb2 = await runL2Bb2Forward(nowMs);
  } catch (e) { out.l2Bb2 = { ok: false, error: msg(e) }; }

  // Observação mensal pré-registrada do Lote 3 (base/estresse e combinação 70/30). Falha isolada.
  try {
    const { runL3MonthlyObservation } = await import("../research-setups/l3-monthly.server");
    out.l3Monthly = await runL3MonthlyObservation(nowMs);
  } catch (e) { out.l3Monthly = { ok: false, error: msg(e) }; }

  // Rastro por barra do diário dos EUA (só INSERT em system_logs). Falha isolada.
  try {
    const { traceUsDailyBars } = await import("../us-research/daily-trace.server");
    out.usDailyTrace = await traceUsDailyBars(nowMs);
  } catch (e) { out.usDailyTrace = { ok: false, error: msg(e) }; }

  try {
    const { data, error } = await supabaseAdmin.from("setup_maturity").select("as_of_date").eq("trigger", "cron").order("computed_at", { ascending: false }).limit(1);
    if (error) throw new Error(error.message);
    const last = (data?.[0]?.as_of_date as string | undefined) ?? null;
    if (!shouldRunDailyJobs(nowMs, last)) { out.daily = { ran: false, lastCronDate: last }; return finish(); }
    const dq = await supabaseAdmin.rpc("refresh_data_quality", { p_trigger: "cron" });
    const maturity = await supabaseAdmin.rpc("refresh_setup_maturity", { p_trigger: "cron" });
    // Faixas de uso (tier-1.0) do mesmo recálculo; falha isolada, não afeta o resto.
    let tiers: unknown = null;
    const runId = !maturity.error && maturity.data && typeof maturity.data === "object" ? (maturity.data as Record<string, unknown>)["run_id"] : null;
    if (typeof runId === "string") {
      try {
        const { applyUsageTiers } = await import("./tiers.server");
        tiers = await applyUsageTiers(runId);
      } catch (e) { tiers = { ok: false, error: msg(e) }; }
    }
    out.daily = { ran: true, dq: dq.error ? { error: dq.error.message } : dq.data, maturity: maturity.error ? { error: maturity.error.message } : maturity.data, tiers };
  } catch (e) { out.daily = { ran: false, error: msg(e) }; }
  return finish();
}
