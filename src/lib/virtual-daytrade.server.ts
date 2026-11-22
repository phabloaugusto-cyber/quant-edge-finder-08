import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { evaluateDayTradeExit } from "@/lib/virtual-daytrade-exit";
import { B3_COST_RATE } from "@/lib/simulation-policy";

// A carteira virtual é day trade; o Outcome Engine permanece inalterado.
// 15m é a menor série intradiária B3 disponível. O último candle regular
// abre às 16:45 e fecha às 17:00 (horário de Brasília).
const BRT_MS = 3 * 60 * 60_000;
const OPEN_MIN = 10 * 60;
const CLOSE_MIN = 17 * 60;
const BAR_MS = 15 * 60_000;
const COST_RATE = B3_COST_RATE;

function brtDay(iso: string) {
  return new Date(Date.parse(iso) - BRT_MS).toISOString().slice(0, 10);
}

function sessionBounds(day: string) {
  const midnight = Date.parse(`${day}T00:00:00Z`) + BRT_MS;
  return { start: midnight + OPEN_MIN * 60_000, close: midnight + CLOSE_MIN * 60_000 };
}

/** Acompanha posições com candles fechados e encerra quando há saída observável. */
export async function settleVirtualDayTrades(now = new Date()) {
  const { data: open, error } = await supabaseAdmin
    .from("virtual_portfolio_trades")
    .select("id, asset_id, selected_at, direction, entry_price, stop_price, target_price, quantity, capital, ranking_details, assets!inner(market)")
    .eq("status", "open")
    .eq("assets.market", "B3")
    .limit(1000);
  if (error) throw new Error(error.message);

  let closed = 0;
  let waitingForFinalCandle = 0;
  for (const trade of open ?? []) {
    const day = brtDay(trade.selected_at);
    const { close } = sessionBounds(day);
    const sessionEnded = now.getTime() >= close;
    // A posição só pode usar candles já fechados; fora do pregão, o último
    // candle regular precisa existir antes de marcar saída pelo fechamento.
    const latestClosedStart = Math.min(close - BAR_MS, Math.floor(now.getTime() / BAR_MS) * BAR_MS - BAR_MS);
    if (latestClosedStart < Date.parse(trade.selected_at)) continue;

    // Never use a candle that began before the virtual position was opened.
    const { data: bars, error: barsError } = await supabaseAdmin
      .from("candles")
      .select("ts, open, high, low, close")
      .eq("asset_id", trade.asset_id)
      .eq("timeframe", "15m")
      .gte("ts", new Date(Math.ceil(Date.parse(trade.selected_at) / BAR_MS) * BAR_MS).toISOString())
      .lte("ts", new Date(latestClosedStart).toISOString())
      .order("ts", { ascending: true })
      .limit(100);
    if (barsError) throw new Error(barsError.message);
    if (!bars?.length) { if (sessionEnded) waitingForFinalCandle++; continue; }

    const stop = trade.stop_price === null ? null : Number(trade.stop_price);
    const target = trade.target_price === null ? null : Number(trade.target_price);
    if (stop === null || target === null) continue;
    const entry = Number(trade.entry_price);
    const decision = evaluateDayTradeExit({
      bars: bars.map((bar) => ({ ts: bar.ts, open: Number(bar.open), high: Number(bar.high), low: Number(bar.low), close: Number(bar.close) })),
      direction: trade.direction === "short" ? "short" : "long", entry, stop, target,
      closeAt: new Date(close).toISOString(), barMs: BAR_MS,
    });
    if (!decision) { if (sessionEnded) waitingForFinalCandle++; continue; }
    const { price: exit, at: exitTs, reason } = decision;
    if (!Number.isFinite(exit) || exit <= 0) continue;
    const long = trade.direction === "long";
    const capital = Number(trade.capital);
    const gross = Number(trade.quantity) * (long ? exit - entry : entry - exit);
    const costs = capital * COST_RATE;
    const net = gross - costs;
    const risk = Math.abs(entry - stop);
    const resultR = risk > 0 ? Number(((long ? exit - entry : entry - exit) / risk).toFixed(4)) : null;
    const { data: updated, error: updateError } = await supabaseAdmin
      .from("virtual_portfolio_trades")
      .update({
        status: "closed", closed_at: exitTs, exit_price: exit,
        gross_result: Number(gross.toFixed(6)), estimated_costs: Number(costs.toFixed(6)),
        net_result: Number(net.toFixed(6)), final_value: Number((capital + net).toFixed(6)),
        result_r: resultR, outcome: gross > 0 ? "win" : gross < 0 ? "loss" : "neutral",
        ranking_details: {
          ...(typeof trade.ranking_details === "object" && trade.ranking_details && !Array.isArray(trade.ranking_details) ? trade.ranking_details : {}),
          daytrade_exit: reason, daytrade_price_source: "B3 15m", daytrade_exit_version: "2",
          daytrade_exit_policy: "stop/alvo; a partir de +1R no fechamento, stop progressivo 1R atrás dos fechamentos; saída até 17h BRT",
        },
      })
      .eq("id", trade.id).eq("status", "open").select("id");
    if (updateError) throw new Error(updateError.message);
    if (updated?.length) closed++;
  }
  return { closed, waitingForFinalCandle };
}

export function isB3DayTradeEntryTime(now = new Date()) {
  const day = brtDay(now.toISOString());
  const { start, close } = sessionBounds(day);
  const weekday = new Date(start).getUTCDay();
  return weekday !== 0 && weekday !== 6 && now.getTime() >= start && now.getTime() < close - 2 * BAR_MS;
}