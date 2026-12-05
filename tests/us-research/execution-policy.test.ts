import { expect, test } from "bun:test";
import {
  executionEntryPrice,
  executionExitPrice,
  executionQuoteRejections,
  validExecutionQuote,
} from "../../src/lib/us-research/execution-policy";

const now = Date.parse("2026-11-20T15:00:00Z");
const q = { bid: 100, ask: 100.02, at: "2026-11-20T14:59:58Z", receivedAt: "2026-11-20T15:00:00Z" };

test("rejects the abnormal SPY spread but accepts a normal spread", () => {
  expect(executionQuoteRejections({ ...q, bid: 704.72, ask: 748.87 }, now)).toContain("wide_spread");
  expect(executionQuoteRejections({ ...q, bid: 728.74, ask: 728.78 }, now)).not.toContain("wide_spread");
});

test("paper entry uses ask for buy and bid for short, not a delayed candle", () => {
  expect(executionEntryPrice(q, "long")).toBe(100.02);
  expect(executionEntryPrice(q, "short")).toBe(100);
});

test("paper exit uses bid for sell and ask for covering", () => {
  expect(executionExitPrice(q, "long")).toBe(100);
  expect(executionExitPrice(q, "short")).toBe(100.02);
});

test("rejects stale, excessively future, crossed and invalid quotes with explicit reasons", () => {
  expect(validExecutionQuote(q, now)).toBe(true);
  expect(executionQuoteRejections({ ...q, at: "2026-11-20T14:57:00Z" }, now)).toContain("stale_quote");
  expect(executionQuoteRejections({ ...q, at: "2026-11-20T15:01:00Z" }, now)).toContain("future_quote_timestamp");
  expect(executionQuoteRejections({ ...q, ask: 99 }, now)).toContain("crossed_or_invalid_ask");
  expect(executionQuoteRejections({ ...q, bid: 0 }, now)).toContain("invalid_bid");
});

test("accepts up to five seconds of provider clock skew without accepting older quotes", () => {
  expect(validExecutionQuote({ ...q, at: "2026-11-20T15:00:05Z" }, now)).toBe(true);
  expect(validExecutionQuote({ ...q, at: "2026-11-20T15:00:05.001Z" }, now)).toBe(false);
  expect(validExecutionQuote({ ...q, at: "2026-11-20T14:58:00Z" }, now)).toBe(true);
  expect(validExecutionQuote({ ...q, at: "2026-11-20T14:57:59.999Z" }, now)).toBe(false);
});
