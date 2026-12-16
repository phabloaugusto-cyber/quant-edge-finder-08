import { describe, expect, test } from "bun:test";
import { classifyUsDailyBar, countNewerBars, mergeById, usDailyBarIsFinal, usDailyBarWasEvaluated, usDailyDecisionFinality } from "../../src/lib/us-research/daily-final";

const at = (iso: string) => Date.parse(iso);
const bar = at("2026-12-07T21:00:00Z");

describe("usDailyBarIsFinal", () => {
  test("antes de fechamento + 18h nunca é final", () => {
    expect(usDailyBarIsFinal({ barMs: bar, nowMs: at("2026-12-08T14:59:00Z"), newerBars: 5 })).toBe(false);
  });
  test("ainda entre as 2 últimas barras (pode ser reescrita) → não é final", () => {
    expect(usDailyBarIsFinal({ barMs: bar, nowMs: at("2026-12-08T16:00:00Z"), newerBars: 0 })).toBe(false);
    expect(usDailyBarIsFinal({ barMs: bar, nowMs: at("2026-12-09T22:00:00Z"), newerBars: 1 })).toBe(false);
  });
  test("com 2 barras mais novas gravadas → final", () => {
    expect(usDailyBarIsFinal({ barMs: bar, nowMs: at("2026-12-09T21:30:00Z"), newerBars: 2 })).toBe(true);
  });
  test("caso da sexta 03/12 reescrita na segunda: com só 1 barra mais nova ainda não era final", () => {
    const fri = at("2026-12-03T21:00:00Z");
    expect(usDailyBarIsFinal({ barMs: fri, nowMs: at("2026-12-05T15:00:00Z"), newerBars: 1 })).toBe(false);
  });
  test("série parada: depois de 5 dias vira final mesmo sem barras novas", () => {
    expect(usDailyBarIsFinal({ barMs: bar, nowMs: at("2026-12-12T21:00:00Z"), newerBars: 0 })).toBe(true);
  });
});

describe("usDailyDecisionFinality", () => {
  test("barra ainda não final → pending", () => {
    expect(usDailyDecisionFinality({ generatedAtMs: bar, nowMs: at("2026-12-08T15:00:00Z"), newerBars: 0, decisionPrice: 100, finalClose: 100 })).toBe("pending");
  });
  test("barra final e preço igual ao fechamento final → final", () => {
    expect(usDailyDecisionFinality({ generatedAtMs: bar, nowMs: at("2026-12-09T22:00:00Z"), newerBars: 2, decisionPrice: 659.5, finalClose: 659.5 })).toBe("final");
  });
  test("revisão de último negócio dentro da tolerância → final", () => {
    expect(usDailyDecisionFinality({ generatedAtMs: bar, nowMs: at("2026-12-09T22:00:00Z"), newerBars: 2, decisionPrice: 739.27002, finalClose: 739.179993 })).toBe("final");
  });
  test("diferença de 1,74 bps → final", () => {
    expect(usDailyDecisionFinality({ generatedAtMs: bar, nowMs: at("2026-12-09T22:00:00Z"), newerBars: 2, decisionPrice: 10001.74, finalClose: 10000 })).toBe("final");
  });
  test("diferença de 4,70 bps → not_final", () => {
    expect(usDailyDecisionFinality({ generatedAtMs: bar, nowMs: at("2026-12-09T22:00:00Z"), newerBars: 2, decisionPrice: 10004.70, finalClose: 10000 })).toBe("not_final");
  });
  test("diferença exatamente de 2 bps → final", () => {
    expect(usDailyDecisionFinality({ generatedAtMs: bar, nowMs: at("2026-12-09T22:00:00Z"), newerBars: 2, decisionPrice: 10002, finalClose: 10000 })).toBe("final");
  });
  test("horário de verão (fechamento 20:00Z) segue a mesma regra", () => {
    const edt = at("2026-07-06T20:00:00Z");
    expect(usDailyDecisionFinality({ generatedAtMs: edt, nowMs: at("2026-07-07T13:59:00Z"), newerBars: 2, decisionPrice: 1, finalClose: 1 })).toBe("pending");
    expect(usDailyDecisionFinality({ generatedAtMs: edt, nowMs: at("2026-07-07T14:00:00Z"), newerBars: 2, decisionPrice: 1, finalClose: 1 })).toBe("final");
  });
  test("sem candle final ou preço inválido → not_final", () => {
    expect(usDailyDecisionFinality({ generatedAtMs: bar, nowMs: at("2026-12-09T22:00:00Z"), newerBars: 2, decisionPrice: 100, finalClose: null })).toBe("not_final");
    expect(usDailyDecisionFinality({ generatedAtMs: bar, nowMs: at("2026-12-09T22:00:00Z"), newerBars: 2, decisionPrice: null, finalClose: 100 })).toBe("not_final");
  });
});

describe("countNewerBars", () => {
  test("conta só as barras posteriores", () => {
    expect(countNewerBars([1, 2, 3, 4], 2)).toBe(2);
    expect(countNewerBars([], 2)).toBe(0);
  });
});

describe("usDailyBarWasEvaluated", () => {
  test("ciclo dentro da janela → true", () => {
    expect(usDailyBarWasEvaluated({ barMs: bar, nextBarMs: bar + 86400_000, nowMs: bar + 2 * 86400_000, runStartsMs: [bar + 3600_000] })).toBe(true);
  });
  test("nenhum ciclo entre barra e barra seguinte → false", () => {
    expect(usDailyBarWasEvaluated({ barMs: bar, nextBarMs: bar + 86400_000, nowMs: bar + 2 * 86400_000, runStartsMs: [bar - 1, bar + 86400_000 + 1] })).toBe(false);
  });
  test("barra mais recente com ciclo depois do fechamento → true", () => {
    expect(usDailyBarWasEvaluated({ barMs: bar, nextBarMs: null, nowMs: bar + 2 * 3600_000, runStartsMs: [bar + 3600_000] })).toBe(true);
  });
  test("ciclo exatamente no nextBarMs → false", () => {
    expect(usDailyBarWasEvaluated({ barMs: bar, nextBarMs: bar + 86400_000, nowMs: bar + 2 * 86400_000, runStartsMs: [bar + 86400_000] })).toBe(false);
  });
});

describe("classifyUsDailyBar", () => {
  test("avaliada sem decisão → sem_candidato; sem avaliação → nao_avaliado", () => {
    expect(classifyUsDailyBar({ evaluated: true, decisions: [] })).toBe("sem_candidato");
    expect(classifyUsDailyBar({ evaluated: false, decisions: [] })).toBe("nao_avaliado");
  });
  test("decisão inscrita → registrado", () => {
    expect(classifyUsDailyBar({ evaluated: true, decisions: [{ finality: "final", enrolled: true }] })).toBe("registrado");
  });
  test("todas as decisões em barra revisada → excluido_barra_revisada", () => {
    expect(classifyUsDailyBar({ evaluated: true, decisions: [{ finality: "not_final", enrolled: false }] })).toBe("excluido_barra_revisada");
  });
  test("decisão final ainda não inscrita → aguardando_inscricao", () => {
    expect(classifyUsDailyBar({ evaluated: true, decisions: [{ finality: "final", enrolled: false }] })).toBe("aguardando_inscricao");
  });
});

describe("mergeById", () => {
  test("acrescenta sem duplicar e preserva a base", () => {
    const a = [{ id: "1", v: "a" }, { id: "2", v: "a" }];
    const b = [{ id: "2", v: "b" }, { id: "3", v: "b" }];
    expect(mergeById(a, b)).toEqual([{ id: "1", v: "a" }, { id: "2", v: "a" }, { id: "3", v: "b" }]);
  });
});
