import { expect, test } from "bun:test";
import { costSummary } from "../../src/lib/simulation-research";

const row = (symbol: string) => ({
  id: `trade-${symbol}`,
  asset_id: `asset-${symbol}`,
  direction: "long",
  decision_status: "APROVADO",
  selected_at: "2026-12-01T15:00:00.000Z",
  generated_at: "2026-12-01T14:45:00.000Z",
  entry_price: 100,
  stop_price: 95,
  target_price: 105,
  capital: 100,
  gross_result: 1,
  estimated_costs: null,
  net_result: null,
  status: "closed",
  signal_id: null,
  atr: null,
  decisionPrice: 100,
  symbol,
});

test("cost summary uses each US ETF official rate", () => {
  const summary = costSummary([row("SPY"), row("QQQ")], "US");
  expect(summary.closed).toBe(2);
  expect(summary.costs).toBeCloseTo(0.01948 + 0.02363, 12);
  expect(summary.net).toBeCloseTo(2 - 0.01948 - 0.02363, 12);
});
