import { describe, expect, test } from "bun:test";
import { costShareOfMove, displayVerdict, riskPlan } from "../../src/lib/consulta/consulta";
import type { FeatureState } from "../../src/lib/consulta/features";

const st = { atr: 1.5 } as FeatureState;

describe("riskPlan", () => {
  test("quantidade respeita a perda máxima (stop 2×ATR + custo por ação)", () => {
    const r = riskPlan(st, 40, "compra", 25, { kind: "valor", amount: 500 });
    expect(r.stopDistance).toBe(3);
    expect(r.stopPrice).toBe(37);
    expect(r.costPerShare).toBeCloseTo(0.1, 12);
    expect(r.quantity).toBe(161); // 500 / 3,1 = 161,29
    expect(r.lossAtStop!).toBeLessThanOrEqual(500);
  });
  test("venda: stop acima; % do capital", () => {
    const r = riskPlan(st, 40, "venda", 25, { kind: "pct", pct: 1, capital: 50_000 });
    expect(r.stopPrice).toBe(43);
    expect(r.maxLoss).toBe(500);
  });
  test("sem perda máxima ou inválida → sem quantidade", () => {
    expect(riskPlan(st, 40, "compra", 25, null).quantity).toBeNull();
    expect(riskPlan(st, 40, "compra", 25, { kind: "valor", amount: Number.NaN }).quantity).toBeNull();
  });
});

describe("displayVerdict", () => {
  test("sem poder comprovado esconde o veredito", () => {
    expect(displayVerdict("a_favor", "amostra adequada", "sem_poder").key).toBe("sem_poder");
    expect(displayVerdict("contra", "amostra adequada", null).key).toBe("sem_poder");
  });
  test("só risco comprovado: contra = alerta; a favor vira 'sem alerta'", () => {
    expect(displayVerdict("contra", "amostra adequada", "comprovado_risco").key).toBe("contra");
    expect(displayVerdict("a_favor", "amostra adequada", "comprovado_risco").key).toBe("sem_alerta");
    expect(displayVerdict("neutro", "amostra fraca", "comprovado_risco").key).toBe("sem_alerta");
  });
  test("amostra insuficiente → neutro", () => {
    expect(displayVerdict("neutro", "amostra insuficiente", "comprovado_risco").key).toBe("neutro");
  });
  test("custo como fração do movimento típico", () => {
    expect(costShareOfMove(25, 0.05)).toBeCloseTo(0.05, 12);
    expect(costShareOfMove(25, null)).toBeNull();
  });
});
