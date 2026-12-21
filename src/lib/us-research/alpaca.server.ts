import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json } from "@/integrations/supabase/types";
import { usClock } from "./live-policy";
import {
  executionQuoteRejections,
  executionExitPrice,
  executionQuoteSpreadBps,
  EXECUTION_QUOTE_MAX_SPREAD_BPS,
} from "./execution-policy";
import { calendarSession, type AlpacaCalendarDay } from "./market-calendar";
import { simulationCosts } from "../simulation-policy";
import { researchSessionClose } from "../simulation-shadow";

const ALPACA_QUOTES_ENDPOINT = "https://data.alpaca.markets/v2/stocks/quotes/latest?symbols=SPY,QQQ&feed=iex";
const US_SYMBOLS = ["SPY", "QQQ"] as const;

type AlpacaQuote = { bp: number; ap: number; t: string };
type AlpacaLogLevel = "info" | "warn" | "error";
type QuoteIssue = {
  symbol: string;
  reasons: string[];
  quoteAt?: string;
  quoteAgeMs?: number;
};

class AlpacaExecutionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AlpacaExecutionError";
  }
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

async function writeAlpacaLog(
  level: AlpacaLogLevel,
  message: string,
  context: Record<string, unknown>,
  durationMs?: number,
) {
  try {
    const { error } = await supabaseAdmin.from("system_logs").insert({
      level,
      source: "alpaca_execution",
      message,
      context: context as NonNullable<Json>,
      ...(durationMs === undefined ? {} : { duration_ms: Math.round(durationMs) }),
    });
    if (error) console.error("Falha ao registrar log da Alpaca:", error.message);
  } catch (error) {
    console.error("Falha ao registrar log da Alpaca:", errorMessage(error));
  }
}

async function failAlpacaCollection(
  stage: string,
  message: string,
  startedAt: number,
  context: Record<string, unknown> = {},
): Promise<never> {
  await writeAlpacaLog("error", message, { stage, endpoint: ALPACA_QUOTES_ENDPOINT, ...context }, Date.now() - startedAt);
  throw new AlpacaExecutionError(message);
}

export async function recordAlpacaExecutionError(error: unknown) {
  if (error instanceof AlpacaExecutionError) return;
  await writeAlpacaLog("error", "Falha não tratada no acompanhamento Alpaca", {
    stage: "execution",
    error: errorMessage(error),
  });
}

const ALPACA_CALENDAR_ENDPOINT = "https://paper-api.alpaca.markets/v2/calendar";
// Per-isolate cache of the official calendar day; refreshed when the NY date changes.
const calendarCache = new Map<string, AlpacaCalendarDay[]>();

// Returns null when the calendar is unavailable so collection keeps the default 09:30–16:00 window.
async function alpacaCalendarSession(day: string, minute: number, key: string, secret: string) {
  let days = calendarCache.get(day);
  if (!days) {
    try {
      const res = await fetch(`${ALPACA_CALENDAR_ENDPOINT}?start=${day}&end=${day}`, {
        headers: { "APCA-API-KEY-ID": key, "APCA-API-SECRET-KEY": secret },
        signal: AbortSignal.timeout(10_000),
        redirect: "manual",
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      days = (await res.json()) as AlpacaCalendarDay[];
      calendarCache.clear();
      calendarCache.set(day, days);
    } catch (error) {
      await writeAlpacaLog("warn", "Calendário oficial da Alpaca indisponível; usando horário padrão 09:30–16:00", {
        stage: "calendar",
        error: errorMessage(error),
      });
      return null;
    }
  }
  return calendarSession(day, minute, days);
}

export async function receiveAlpacaQuotes(now = Date.now()) {
  const startedAt = Date.now();
  const clock = usClock(now);
  const key = process.env["ALPACA_API_KEY_ID"];
  const secret = process.env["ALPACA_API_SECRET_KEY"];
  const configured = Boolean(key && secret);

  if (clock.weekday === "Sat" || clock.weekday === "Sun" || clock.minute < 570 || clock.minute > 960) {
    return { configured, received: 0, outsideSession: true as const };
  }
  if (!key || !secret) {
    await writeAlpacaLog("error", "Credenciais da Alpaca não configuradas", { stage: "configuration" });
    return { configured: false, received: 0 };
  }

  const calendar = await alpacaCalendarSession(clock.day, clock.minute, key, secret);
  if (calendar && !calendar.open) {
    return { configured, received: 0, outsideSession: true as const, calendar: calendar.reason };
  }

  let response: Response;
  try {
    // Uma única requisição busca as últimas cotações IEX de SPY e QQQ; nenhuma ordem é enviada.
    response = await fetch(ALPACA_QUOTES_ENDPOINT, {
      headers: { "APCA-API-KEY-ID": key, "APCA-API-SECRET-KEY": secret },
      signal: AbortSignal.timeout(15_000),
      redirect: "manual",
    });
  } catch (error) {
    return failAlpacaCollection("fetch", `Falha na requisição à Alpaca: ${errorMessage(error)}`, startedAt);
  }

  if (!response.ok) {
    return failAlpacaCollection("http", `Alpaca recusou a consulta de preços (HTTP ${response.status}); nenhuma ordem foi enviada.`, startedAt, {
      httpStatus: response.status,
    });
  }

  let payload: { quotes?: Record<string, AlpacaQuote> };
  try {
    payload = await response.json() as { quotes?: Record<string, AlpacaQuote> };
  } catch (error) {
    return failAlpacaCollection("parse", `Resposta inválida da Alpaca: ${errorMessage(error)}`, startedAt, {
      httpStatus: response.status,
    });
  }

  const returnedSymbols = Object.keys(payload.quotes ?? {});
  const { data: assets, error } = await supabaseAdmin
    .from("assets")
    .select("id,symbol")
    .eq("market", "US")
    .in("symbol", [...US_SYMBOLS]);
  if (error) {
    return failAlpacaCollection("assets", `Falha ao identificar SPY/QQQ: ${error.message}`, startedAt);
  }

  const issues: QuoteIssue[] = [];
  const quotes = (assets ?? []).flatMap((asset) => {
    const q = payload.quotes?.[asset.symbol];
    if (!q) {
      issues.push({ symbol: asset.symbol, reasons: ["missing_in_response"] });
      return [];
    }

    const observed = {
      bid: Number(q.bp),
      ask: Number(q.ap),
      at: q.t,
      receivedAt: new Date(now).toISOString(),
    };
    const reasons = executionQuoteRejections(observed, now);
    const quoteTime = Date.parse(q.t);
    if (Number.isFinite(quoteTime)) {
      const quoteClock = usClock(quoteTime);
      if (quoteClock.weekday === "Sat" || quoteClock.weekday === "Sun" || quoteClock.minute < 570 || quoteClock.minute >= 960) {
        reasons.push("outside_regular_session");
      }
    }

    if (reasons.length) {
      issues.push({
        symbol: asset.symbol,
        reasons,
        quoteAt: q.t,
        ...(Number.isFinite(quoteTime) ? { quoteAgeMs: now - quoteTime } : {}),
      });
      return [];
    }

    return [{
      asset_id: asset.id,
      bid: observed.bid,
      ask: observed.ask,
      quote_at: q.t,
      received_at: observed.receivedAt,
      source: "alpaca_iex",
    }];
  });

  if (!returnedSymbols.length) {
    await writeAlpacaLog("error", "Alpaca retornou uma resposta sem cotações", {
      stage: "empty_response",
      endpoint: ALPACA_QUOTES_ENDPOINT,
      requestedSymbols: US_SYMBOLS,
      httpStatus: response.status,
    }, Date.now() - startedAt);
  } else if (issues.length) {
    const outsideRegularSession = !quotes.length && issues.every((issue) => issue.reasons.includes("outside_regular_session"));
    await writeAlpacaLog(outsideRegularSession ? "info" : quotes.length ? "warn" : "error", outsideRegularSession
      ? "Cotações fora do pregão regular (fechamento/leilão) descartadas — esperado"
      : quotes.length
      ? "Alpaca retornou cotações parciais ou inválidas"
      : "Nenhuma cotação Alpaca atendeu aos critérios de gravação", {
      stage: "quote_validation",
      endpoint: ALPACA_QUOTES_ENDPOINT,
      requestedSymbols: US_SYMBOLS,
      returnedSymbols,
      accepted: quotes.length,
      issues,
    }, Date.now() - startedAt);
  }

  if (quotes.length) {
    const { error: writeError } = await supabaseAdmin
      .from("us_execution_quotes")
      .upsert(quotes, { onConflict: "asset_id,quote_at", ignoreDuplicates: true });
    if (writeError) {
      return failAlpacaCollection("upsert", `Falha ao gravar cotações da Alpaca: ${writeError.message}`, startedAt, {
        accepted: quotes.length,
      });
    }
  }

  return {
    configured: true,
    received: quotes.length,
    requestedSymbols: US_SYMBOLS,
    returnedSymbols,
    issues,
  };
}

export async function settleAlpacaPositions(now = Date.now()) {
  const { data: open, error } = await supabaseAdmin
    .from("virtual_portfolio_trades")
    .select("id,asset_id,selected_at,direction,entry_price,stop_price,target_price,capital,quantity,ranking_details,assets!inner(symbol)")
    .eq("portfolio_key", "us_engine_approved")
    .eq("status", "open");
  if (error) throw error;
  let closed = 0;

  for (const trade of open ?? []) {
    const details = trade.ranking_details && typeof trade.ranking_details === "object" && !Array.isArray(trade.ranking_details)
      ? trade.ranking_details
      : {};
    if (details["execution_source"] !== "alpaca_iex") continue;
    if (trade.stop_price === null || trade.target_price === null) continue;

    const entry = Number(trade.entry_price);
    const risk = Math.abs(entry - Number(trade.stop_price));
    const long = trade.direction === "long";
    if (risk <= 0) continue;

    const { data: quotes, error: quotesError } = await supabaseAdmin
      .from("us_execution_quotes")
      .select("bid,ask,quote_at,received_at")
      .eq("asset_id", trade.asset_id)
      .gte("quote_at", trade.selected_at)
      .lte("received_at", new Date(now).toISOString())
      .order("quote_at")
      .limit(1000);
    if (quotesError) throw quotesError;

    let activeStop = Number(trade.stop_price);
    let trailing = false;
    const closeAt = researchSessionClose(usClock(Date.parse(trade.selected_at)).day, "US");

    for (const q of quotes ?? []) {
      if (executionQuoteSpreadBps({ bid: Number(q.bid), ask: Number(q.ask) }) > EXECUTION_QUOTE_MAX_SPREAD_BPS) continue;
      const price = executionExitPrice(
        { bid: Number(q.bid), ask: Number(q.ask), at: q.quote_at, receivedAt: q.received_at },
        trade.direction,
      );
      let reason: string | null = null;
      let exit = price;

      if (long ? price <= activeStop : price >= activeStop) {
        reason = trailing ? "proteção progressiva · preço observado" : "stop · preço observado";
      } else if (long ? price >= Number(trade.target_price) : price <= Number(trade.target_price)) {
        reason = "alvo · preço observado";
        exit = Number(trade.target_price);
      } else if (Date.parse(q.quote_at) >= Date.parse(closeAt)) {
        reason = "fim do pregão · preço observado";
      }

      if (reason) {
        const gross = Number(trade.quantity) * (long ? exit - entry : entry - exit);
        const costs = simulationCosts(Number(trade.capital), "US", trade.assets.symbol);
        const net = gross - costs;
        const { data: updated, error: updateError } = await supabaseAdmin
          .from("virtual_portfolio_trades")
          .update({
            status: "closed",
            closed_at: q.received_at,
            exit_price: exit,
            gross_result: gross,
            estimated_costs: costs,
            net_result: net,
            final_value: Number(trade.capital) + net,
            result_r: (long ? exit - entry : entry - exit) / risk,
            outcome: net > 0 ? "win" : net < 0 ? "loss" : "neutral",
            ranking_details: {
              ...details,
              exit_reason: reason,
              exit_quote_at: q.quote_at,
              execution_polling: "1 minuto; IEX parcial; execução indicativa",
            },
          })
          .eq("id", trade.id)
          .eq("status", "open")
          .select("id");
        if (updateError) throw updateError;
        if (updated?.length) closed++;
        break;
      }

      const favorable = long ? price - entry : entry - price;
      if (favorable >= risk) {
        activeStop = long ? Math.max(activeStop, price - risk) : Math.min(activeStop, price + risk);
        trailing = true;
      }
    }

    // Se o IEX não tiver cotação exata no fechamento, usa o último candle 15m recebido como fallback auditável.
    if (now >= Date.parse(closeAt)) {
      const { data: stillOpen } = await supabaseAdmin
        .from("virtual_portfolio_trades")
        .select("status")
        .eq("id", trade.id)
        .maybeSingle();
      if (stillOpen?.status !== "open") continue;

      const { data: final } = await supabaseAdmin
        .from("candles")
        .select("close,ingested_at")
        .eq("asset_id", trade.asset_id)
        .eq("timeframe", "15m")
        .eq("ts", closeAt)
        .lte("ingested_at", new Date(now).toISOString())
        .maybeSingle();
      if (!final) continue;

      const exit = Number(final.close);
      const gross = Number(trade.quantity) * (long ? exit - entry : entry - exit);
      const costs = simulationCosts(Number(trade.capital), "US", trade.assets.symbol);
      const net = gross - costs;
      const { data: updated, error: updateError } = await supabaseAdmin
        .from("virtual_portfolio_trades")
        .update({
          status: "closed",
          closed_at: new Date(now).toISOString(),
          exit_price: exit,
          gross_result: gross,
          estimated_costs: costs,
          net_result: net,
          final_value: Number(trade.capital) + net,
          result_r: (long ? exit - entry : entry - exit) / risk,
          outcome: net > 0 ? "win" : net < 0 ? "loss" : "neutral",
          ranking_details: {
            ...details,
            exit_reason: "fim do pregão · fallback candle 15m atrasado",
            exit_quote_at: closeAt,
          },
        })
        .eq("id", trade.id)
        .eq("status", "open")
        .select("id");
      if (updateError) throw updateError;
      if (updated?.length) closed++;
    }
  }

  return { closed };
}

export async function runAlpacaExecution(now = Date.now()) {
  const clock = usClock(now);
  if (clock.weekday === "Sat" || clock.weekday === "Sun" || clock.minute < 570 || clock.minute > 960) {
    return { received: 0, closed: 0, selected: 0, outsideSession: true };
  }

  const ingestion = await receiveAlpacaQuotes(now);
  const settled = await settleAlpacaPositions(now);
  const { data: run, error } = await supabaseAdmin
    .from("analysis_runs")
    .select("id")
    .eq("trigger", "us_cron")
    .eq("status", "success")
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;

  const { selectUsTrades } = await import("./live.server");
  const selection = await selectUsTrades(run?.id ?? null, now);
  return { ...ingestion, ...settled, ...selection };
}
