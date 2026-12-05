export type ExecutionQuote = { bid: number; ask: number; at: string; receivedAt: string };

export const EXECUTION_QUOTE_MAX_AGE_MS = 120_000;
export const EXECUTION_QUOTE_FUTURE_TOLERANCE_MS = 5_000;
export const EXECUTION_QUOTE_MAX_SPREAD_BPS = 50;

export function executionQuoteSpreadBps(q: { bid: number; ask: number }) {
  const mid = (q.bid + q.ask) / 2;
  return mid > 0 ? ((q.ask - q.bid) / mid) * 10000 : Infinity;
}

export function executionQuoteRejections(q: ExecutionQuote, now: number) {
  const reasons: string[] = [];
  const quoteAt = Date.parse(q.at);
  const receivedAt = Date.parse(q.receivedAt);

  if (!Number.isFinite(q.bid) || q.bid <= 0) reasons.push("invalid_bid");
  if (!Number.isFinite(q.ask) || q.ask < q.bid) reasons.push("crossed_or_invalid_ask");
  if (Number.isFinite(q.bid) && q.bid > 0 && Number.isFinite(q.ask) && q.ask >= q.bid
    && executionQuoteSpreadBps(q) > EXECUTION_QUOTE_MAX_SPREAD_BPS) reasons.push("wide_spread");
  if (!Number.isFinite(quoteAt)) {
    reasons.push("invalid_quote_timestamp");
  } else {
    if (quoteAt > now + EXECUTION_QUOTE_FUTURE_TOLERANCE_MS) reasons.push("future_quote_timestamp");
    if (now - quoteAt > EXECUTION_QUOTE_MAX_AGE_MS) reasons.push("stale_quote");
  }
  if (!Number.isFinite(receivedAt)) reasons.push("invalid_received_timestamp");
  else if (receivedAt > now + EXECUTION_QUOTE_FUTURE_TOLERANCE_MS) reasons.push("future_received_timestamp");

  return reasons;
}

export function validExecutionQuote(q: ExecutionQuote, now: number) {
  return executionQuoteRejections(q, now).length === 0;
}

export function executionEntryPrice(q: ExecutionQuote, direction: string) {
  return direction === "short" ? q.bid : q.ask;
}

export function executionExitPrice(q: ExecutionQuote, direction: string) {
  return direction === "short" ? q.ask : q.bid;
}
