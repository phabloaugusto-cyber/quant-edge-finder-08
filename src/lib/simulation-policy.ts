// Portfolio/execution assumptions only. Never use these in frozen Engine decisions.
export const B3_COST_RATE = 0.0005;
export const US_COST_RATE = 0.0001;
export const LEGACY_COST_RATE = 0.0026;
export function approvedC(verdict: string) { return verdict === "APROVADO"; }
export function simulationCosts(capital: number, market: string) {
  return capital * (market === "US" ? US_COST_RATE : B3_COST_RATE);
}
export function repricedTrade<T extends { capital: number; status: string; gross_result: number | null; net_result: number | null; estimated_costs: number | null; final_value?: number | null }>(trade: T, market: string): T {
  if (trade.status !== "closed" || trade.gross_result === null) return trade;
  const costs = simulationCosts(Number(trade.capital), market);
  const net = Number(trade.gross_result) - costs;
  return { ...trade, estimated_costs: costs, net_result: net, final_value: Number(trade.capital) + net };
}