import { describe, expect, test } from "bun:test";
import { MAX_STORED_AGE_MIN, OVERWRITE_LAST_BARS, barChanged, planRecentOverwrite, recentTail, tsKey } from "../../src/lib/market-data/recent-overwrite";

type X = Partial<{ open: number; high: number; low: number; volume: number }>;
const NOW = Date.parse("2026-12-04T15:20:00Z");
const bar = (ts: string, close = 10, extra: X = {}) => ({ ts, open: 10, high: 11, low: 9, close, volume: 100, ...extra });
const stored = (ts: string, close = 10, provider: string | null = "yahoo_finance", ingestedAt = "2026-12-04T15:00:00Z", extra: X = {}) => ({ ...bar(ts, close, extra), provider, ingested_at: ingestedAt });
const P = "yahoo_finance";

describe("janela de reescrita", () => {
  test("K por timeframe: intradiário reescreve, diário não; idade máxima 6 h", () => {
    expect(OVERWRITE_LAST_BARS["15m"]).toBe(4);
    expect(OVERWRITE_LAST_BARS["1h"]).toBe(3);
    expect(OVERWRITE_LAST_BARS["1d"]).toBe(0);
    expect(MAX_STORED_AGE_MIN).toBe(360);
  });
  test("recentTail pega as K últimas por ts, mesmo fora de ordem; K=0 => nada", () => {
    const bars = [bar("2026-12-04T15:00:00.000Z"), bar("2026-12-04T13:00:00.000Z"), bar("2026-12-04T14:00:00.000Z"), bar("2026-12-04T16:00:00.000Z")];
    expect(recentTail(bars, 2).map((b) => b.ts)).toEqual(["2026-12-04T15:00:00.000Z", "2026-12-04T16:00:00.000Z"]);
    expect(recentTail(bars, 0)).toEqual([]);
    expect(recentTail(bars, 10).length).toBe(4);
  });
});

describe("planRecentOverwrite", () => {
  test("barra 1h gravada parcial (ciclo de 60 min) é corrigida no ciclo seguinte (75 min)", () => {
    // barra 14:00Z gravada às 15:00Z sem os últimos ~15 min; às 15:15Z o provedor devolve a versão completa.
    const fetched = [bar("2026-12-04T13:00:00.000Z"), bar("2026-12-04T14:00:00.000Z", 10.5, { high: 11.2 })];
    const db = [stored("2026-12-04T13:00:00+00:00", 10, P, "2026-12-04T14:00:30Z"), stored("2026-12-04T14:00:00+00:00", 10.3, P, "2026-12-04T15:00:30Z")];
    const out = planRecentOverwrite(fetched, db, 3, P, Date.parse("2026-12-04T15:15:30Z"));
    expect(out.map((b) => b.ts)).toEqual(["2026-12-04T14:00:00.000Z"]);
    expect(out[0]!.close).toBe(10.5);
    expect(out[0]!.high).toBe(11.2);
  });
  test("formatos de ts diferentes (Z vs +00:00) casam", () => {
    expect(tsKey("2026-12-04T14:00:00.000Z")).toBe(tsKey("2026-12-04T14:00:00+00:00"));
  });
  test("sem mudança => nada a escrever (ingested_at não se move)", () => {
    expect(planRecentOverwrite([bar("2026-12-04T14:00:00.000Z")], [stored("2026-12-04T14:00:00+00:00")], 3, P, NOW)).toEqual([]);
  });
  test("diferença só de volume conta; numeric do Postgres em string compara por valor", () => {
    expect(barChanged(bar("t", 10, { volume: 150 }), stored("t"))).toBe(true);
    expect(barChanged(bar("t", 10), { ts: "t", open: "10", high: "11.000", low: "9", close: "10.0", volume: "100", provider: P, ingested_at: "2026-12-04T15:00:00Z" })).toBe(false);
  });
  test("fora da cauda K nunca é reescrita", () => {
    const fetched = [bar("2026-12-04T13:00:00.000Z", 12), bar("2026-12-04T14:00:00.000Z"), bar("2026-12-04T15:00:00.000Z")];
    const db = [stored("2026-12-04T13:00:00Z", 10), stored("2026-12-04T14:00:00Z"), stored("2026-12-04T15:00:00Z")];
    expect(planRecentOverwrite(fetched, db, 2, P, NOW)).toEqual([]);
  });
  test("barra ausente do banco não entra (inserção é do insert normal) e nada é apagado", () => {
    expect(planRecentOverwrite([bar("2026-12-04T15:00:00.000Z", 11)], [], 3, P, NOW)).toEqual([]);
  });
  test("barra de outro provedor (ex.: importação) não é reescrita", () => {
    expect(planRecentOverwrite([bar("2026-12-04T15:00:00.000Z", 11)], [stored("2026-12-04T15:00:00Z", 10, "firstrate_csv")], 3, P, NOW)).toEqual([]);
  });
  test("K=0 (diário) => nunca reescreve", () => {
    expect(planRecentOverwrite([bar("2026-12-03T13:00:00.000Z", 11)], [stored("2026-12-03T13:00:00Z", 10)], OVERWRITE_LAST_BARS["1d"]!, P, NOW)).toEqual([]);
  });
  test("barra gravada há mais de 6 h (ex.: parcial de sexta no 1º ciclo de segunda) NÃO é reparada", () => {
    const friday = stored("2026-12-04T19:00:00Z", 10, P, "2026-12-04T20:00:30Z");
    const mondayFirstTick = Date.parse("2026-12-07T13:00:00Z");
    expect(planRecentOverwrite([bar("2026-12-04T19:00:00.000Z", 10.4)], [friday], 3, P, mondayFirstTick)).toEqual([]);
  });
  test("limite de idade: 6 h exatas ainda corrige, 6 h + 1 min não; ingested_at no futuro não corrige", () => {
    const s = stored("2026-12-04T14:00:00Z", 10, P, "2026-12-04T09:20:00Z");
    const f = [bar("2026-12-04T14:00:00.000Z", 10.2)];
    expect(planRecentOverwrite(f, [s], 3, P, NOW).length).toBe(1);
    expect(planRecentOverwrite(f, [s], 3, P, NOW + 60_000).length).toBe(0);
    expect(planRecentOverwrite(f, [{ ...s, ingested_at: "2026-12-04T16:00:00Z" }], 3, P, NOW).length).toBe(0);
  });
  test("15m: barra continua corrigível por 4 ciclos (cauda K=4)", () => {
    const fetched = ["13:00", "13:15", "13:30", "13:45", "14:00"].map((t, i) => bar(`2026-12-04T${t}:00.000Z`, i === 1 ? 10.1 : 10));
    const db = fetched.map((b) => stored(b.ts, 10, P, "2026-12-04T14:20:00Z"));
    expect(planRecentOverwrite(fetched, db, OVERWRITE_LAST_BARS["15m"]!, P, Date.parse("2026-12-04T14:20:00Z")).map((b) => b.ts)).toEqual(["2026-12-04T13:15:00.000Z"]);
  });
});
