// Portfolio/execution assumptions only. Never use these in frozen Engine decisions.
export const B3_COST_RATE = 0.00252;
export const US_COST_RATE = 0.0002156;
export const US_COST_RATES_BY_SYMBOL: Record<string, number> = {
  SPY: 0.0001948,
  QQQ: 0.0002363,
  IWM: 0.0003,
  DIA: 0.0003,
  GLD: 0.0003,
  TLT: 0.0003,
};
export const LEGACY_COST_RATE = 0.0026;
export function approvedC(verdict: string) { return verdict === "APROVADO"; }
export function officialCostRate(market: string, symbol?: string | null): number {
  if (market !== "US") return B3_COST_RATE;
  if (!symbol) return US_COST_RATE;
  return US_COST_RATES_BY_SYMBOL[symbol.toUpperCase()] ?? 0.0003;
}
export function simulationCosts(capital: number, market: string, symbol?: string | null) {
  return capital * officialCostRate(market, symbol);
}
export function repricedTrade<T extends { capital: number; status: string; gross_result: number | null; net_result: number | null; estimated_costs: number | null; final_value?: number | null }>(trade: T, market: string, symbol?: string | null): T {
  if (trade.status !== "closed" || trade.gross_result === null) return trade;
  const costs = simulationCosts(Number(trade.capital), market, symbol);
  const net = Number(trade.gross_result) - costs;
  return { ...trade, estimated_costs: costs, net_result: net, final_value: Number(trade.capital) + net };
}