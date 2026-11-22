import { describe, expect, test } from "bun:test";
import { approvedC, B3_COST_RATE, US_COST_RATE, repricedTrade, simulationCosts } from "../../src/lib/simulation-policy";
describe("requested simulator policies", () => {
  test("B3 costs 0.05% round trip", () => { expect(B3_COST_RATE).toBe(0.0005); expect(simulationCosts(100, "B3")).toBe(0.05); });
  test("US costs 0.01% round trip", () => { expect(US_COST_RATE).toBe(0.0001); expect(simulationCosts(100, "US")).toBe(0.01); });
  test("C only accepts full approval", () => { expect(approvedC("APROVADO")).toBe(true); for (const s of ["APROVADO COM RESSALVAS", "OBSERVAR", "REJEITADO", "DADOS INSUFICIENTES"]) expect(approvedC(s)).toBe(false); });
  test("repricing preserves original recorded trade and gross result", () => {
    const original = { capital: 100, status: "closed", gross_result: 1, estimated_costs: 0.26, net_result: 0.74 };
    expect(repricedTrade(original, "B3").net_result).toBe(0.95);
    expect(repricedTrade(original, "US").net_result).toBe(0.99);
    expect(original.net_result).toBe(0.74); expect(original.estimated_costs).toBe(0.26);
    expect(repricedTrade(original, "B3").gross_result).toBe(1);
  });
});