import { describe, expect, test } from "bun:test";
import { mergeById, usDailyDecisionFinality } from "../../src/lib/us-research/daily-final";

const at = (iso: string) => Date.parse(iso);
const bar = at("2026-12-07T21:00:00Z");

describe("usDailyDecisionFinality", () => {
  test("aguarda a ingestão da manhã seguinte (fechamento + 18h)", () => {
    expect(usDailyDecisionFinality({ generatedAtMs: bar, nowMs: at("2026-12-08T14:59:00Z"), decisionPrice: 100, finalClose: 100 })).toBe("pending");
  });
  test("barra final e preço igual ao fechamento final → entra", () => {
    expect(usDailyDecisionFinality({ generatedAtMs: bar, nowMs: at("2026-12-08T15:00:00Z"), decisionPrice: 659.5, finalClose: 659.5 })).toBe("final");
  });
  test("preço da decisão diferente do fechamento final → fica de fora", () => {
    expect(usDailyDecisionFinality({ generatedAtMs: bar, nowMs: at("2026-12-08T16:00:00Z"), decisionPrice: 687.909973, finalClose: 689.809998 })).toBe("not_final");
  });
  test("sem candle final ou preço inválido → fica de fora", () => {
    expect(usDailyDecisionFinality({ generatedAtMs: bar, nowMs: at("2026-12-09T16:00:00Z"), decisionPrice: 100, finalClose: null })).toBe("not_final");
    expect(usDailyDecisionFinality({ generatedAtMs: bar, nowMs: at("2026-12-09T16:00:00Z"), decisionPrice: null, finalClose: 100 })).toBe("not_final");
  });
  test("horário de verão (fechamento 20:00Z) segue a mesma regra", () => {
    const edt = at("2026-07-06T20:00:00Z");
    expect(usDailyDecisionFinality({ generatedAtMs: edt, nowMs: at("2026-07-07T13:59:00Z"), decisionPrice: 1, finalClose: 1 })).toBe("pending");
    expect(usDailyDecisionFinality({ generatedAtMs: edt, nowMs: at("2026-07-07T14:00:00Z"), decisionPrice: 1, finalClose: 1 })).toBe("final");
  });
});

describe("mergeById", () => {
  test("acrescenta sem duplicar e preserva a base", () => {
    const a = [{ id: "1", v: "a" }, { id: "2", v: "a" }];
    const b = [{ id: "2", v: "b" }, { id: "3", v: "b" }];
    expect(mergeById(a, b)).toEqual([{ id: "1", v: "a" }, { id: "2", v: "a" }, { id: "3", v: "b" }]);
  });
});
