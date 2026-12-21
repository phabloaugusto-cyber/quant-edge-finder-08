import { describe, expect, test } from "bun:test";
import { approvedC, B3_COST_RATE, US_COST_RATE, US_COST_RATES_BY_SYMBOL, officialCostRate, repricedTrade, simulationCosts } from "../../src/lib/simulation-policy";

describe("requested simulator policies", () => {
  test("B3 costs 0.252% round trip", () => {
    expect(B3_COST_RATE).toBe(0.00252);
    expect(simulationCosts(100, "B3")).toBeCloseTo(0.252, 12);
    expect(officialCostRate("B3", "PETR4")).toBe(0.00252);
  });
  test("US fallback is the SPY/QQQ average", () => {
    expect(US_COST_RATE).toBe(0.0002156);
    expect(simulationCosts(100, "US")).toBeCloseTo(0.02156, 12);
    expect(officialCostRate("US")).toBe(0.0002156);
    expect(officialCostRate("US", null)).toBe(0.0002156);
  });
  test("official US rates use the ETF symbol and safe fallbacks", () => {
    expect(officialCostRate("US", "SPY")).toBe(0.0001948);
    expect(officialCostRate("US", "spy")).toBe(0.0001948);
    expect(officialCostRate("US", "QQQ")).toBe(0.0002363);
    expect(officialCostRate("US", "IWM")).toBe(0.0003);
    expect(officialCostRate("US", "UNKNOWN")).toBe(0.0003);
    expect(US_COST_RATES_BY_SYMBOL).toEqual({ SPY: 0.0001948, QQQ: 0.0002363, IWM: 0.0003, DIA: 0.0003, GLD: 0.0003, TLT: 0.0003 });
    expect(simulationCosts(100, "US", "SPY")).toBeCloseTo(0.01948, 12);
    expect(simulationCosts(100, "US", "QQQ")).toBeCloseTo(0.02363, 12);
  });
  test("C only accepts full approval", () => { expect(approvedC("APROVADO")).toBe(true); for (const s of ["APROVADO COM RESSALVAS", "OBSERVAR", "REJEITADO", "DADOS INSUFICIENTES"]) expect(approvedC(s)).toBe(false); });
  test("repricing preserves the original trade and uses the symbol rate", () => {
    const original = { capital: 100, status: "closed", gross_result: 1, estimated_costs: 0.26, net_result: 0.74 };
    expect(repricedTrade(original, "B3").net_result).toBeCloseTo(0.748, 12);
    expect(repricedTrade(original, "US").net_result).toBeCloseTo(0.97844, 12);
    expect(repricedTrade(original, "US", "SPY").net_result).toBeCloseTo(0.98052, 12);
    expect(repricedTrade(original, "US", "QQQ").net_result).toBeCloseTo(0.97637, 12);
    expect(original.net_result).toBe(0.74);
    expect(original.estimated_costs).toBe(0.26);
    expect(repricedTrade(original, "B3").gross_result).toBe(1);
  });
});
