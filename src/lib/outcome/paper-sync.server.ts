// PONTE OUTCOME → PAPER TRADES
// Não recalcula NADA. Não decide se bateu stop ou alvo, não recalcula preço de
// saída, R, MFE/MAE ou timestamps. Apenas copia para paper_trades o desfecho
// JÁ processado e gravado pelo Outcome Engine em candidate_outcomes.
//
// Vínculo: paper_trades.signal_id = candidate_outcomes.signal_id (o mesmo
// sinal que originou a simulação). Nunca pareia por proximidade de data/ativo.
//
// Idempotência: só atualiza paper trades com status = 'open'. Trades já
// fechados são ignorados, então o cron pode rodar quantas vezes for.

import type { Json } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export interface PaperSyncResult {
  checked: number;
  closed: number;
  skippedNoOutcome: number;
}

export async function syncPaperTradesFromOutcomes(): Promise<PaperSyncResult> {
  const { data: open } = await supabaseAdmin
    .from("paper_trades")
    .select("id, signal_id, direction, entry_price, quantity, risk_amount, opened_at, notes")
    .eq("status", "open")
    .limit(1000);

  const trades = open ?? [];
  let closed = 0;
  let skippedNoOutcome = 0;

  for (const t of trades) {
    if (!t.signal_id) {
      skippedNoOutcome += 1;
      continue;
    }

    // Lê o desfecho já processado do candidato correspondente.
    const { data: outcome } = await supabaseAdmin
      .from("candidate_outcomes")
      .select("id, status, outcome, first_hit, exit_price, exit_ts, result_r, mfe, mae, minutes_to_outcome")
      .eq("signal_id", t.signal_id)
      .eq("status", "closed")
      .order("evaluated_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!outcome || outcome.exit_price === null || outcome.exit_ts === null) {
      skippedNoOutcome += 1;
      continue;
    }

    const entry = Number(t.entry_price);
    const exit = Number(outcome.exit_price);
    const qty = Number(t.quantity ?? 1);
    const risk = t.risk_amount === null ? null : Number(t.risk_amount);
    const resultR = outcome.result_r === null ? null : Number(outcome.result_r);

    // Conversão de unidade apenas: o R vem pronto do Outcome Engine.
    const resultAmount = resultR !== null && risk !== null ? resultR * risk * qty : null;
    const resultPct =
      entry > 0
        ? ((t.direction === "short" ? entry - exit : exit - entry) / entry) * 100
        : null;

    // Idempotência garantida também no WHERE do update.
    const { data: updated } = await supabaseAdmin
      .from("paper_trades")
      .update({
        status: "closed",
        exit_price: exit,
        closed_at: outcome.exit_ts,
        result_amount: resultAmount,
        result_pct: resultPct,
        mfe: outcome.mfe === null ? null : Number(outcome.mfe),
        mae: outcome.mae === null ? null : Number(outcome.mae),
        duration_minutes: outcome.minutes_to_outcome,
        notes: `${t.notes ?? ""}\nEncerrado por cópia do Outcome Engine (candidato ${outcome.id}, desfecho ${outcome.outcome ?? outcome.first_hit ?? "—"}, R=${resultR ?? "—"}). Nenhum recálculo realizado.`.trim(),
      })
      .eq("id", t.id)
      .eq("status", "open")
      .select("id");

    if (updated && updated.length > 0) closed += 1;
  }

  if (closed > 0) {
    await supabaseAdmin.from("system_logs").insert({
      level: "info",
      source: "paper_sync",
      message: `Paper trades encerrados a partir do Outcome Engine: ${closed}`,
      context: { checked: trades.length, closed, skippedNoOutcome } as unknown as NonNullable<Json>,
    });
  }

  return { checked: trades.length, closed, skippedNoOutcome };
}
