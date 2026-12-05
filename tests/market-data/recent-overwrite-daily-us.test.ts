import { describe, expect, test } from "bun:test";
import { DAILY_OVERWRITE_BY_PROVIDER, MAX_STORED_AGE_MIN, overwritePolicy, planRecentOverwrite } from "../../src/lib/market-data/recent-overwrite";

const US = "yahoo_finance_us", B3 = "yahoo_finance";
const bar = (ts: string, close: number, volume = 100) => ({ ts, open: 600, high: 610, low: 595, close, volume });
const stored = (ts: string, close: number, ingestedAt: string, provider = US, volume = 100) => ({ ...bar(ts, close, volume), provider, ingested_at: ingestedAt });

describe("diário US: reescrita da barra gravada no fechamento", () => {
  test("política: US 1d K=2 por 4 dias; B3 1d e outros provedores não reescrevem; intradiário inalterado", () => {
    expect(overwritePolicy("1d", US)).toEqual({ k: 2, maxAgeMin: 4 * 24 * 60 });
    expect(overwritePolicy("1d", B3)).toEqual({ k: 0, maxAgeMin: MAX_STORED_AGE_MIN });
    expect(overwritePolicy("1d", "firstrate_csv").k).toBe(0);
    expect(overwritePolicy("15m", US)).toEqual({ k: 4, maxAgeMin: MAX_STORED_AGE_MIN });
    expect(overwritePolicy("1h", B3)).toEqual({ k: 3, maxAgeMin: MAX_STORED_AGE_MIN });
    expect(Object.keys(DAILY_OVERWRITE_BY_PROVIDER)).toEqual([US]);
  });
  test("barra de 24/11 gravada às 21:00Z parcial é corrigida no ciclo da manhã seguinte", () => {
    const p = overwritePolicy("1d", US);
    const db = [stored("2026-11-23T21:00:00+00:00", 600, "2026-11-23T21:00:05Z"), stored("2026-11-24T21:00:00+00:00", 601, "2026-11-24T21:00:05Z", US, 80)];
    const fetched = [bar("2026-11-23T21:00:00.000Z", 600), bar("2026-11-24T21:00:00.000Z", 601.5, 100)];
    const out = planRecentOverwrite(fetched, db, p.k, US, Date.parse("2026-11-25T14:30:00Z"), p.maxAgeMin);
    expect(out.map((b) => b.ts)).toEqual(["2026-11-24T21:00:00.000Z"]);
    const first = out[0];
    if (!first) throw new Error("Esperada uma barra corrigida");
    expect(first.close).toBe(601.5);
  });
  test("sexta gravada parcial é corrigida na segunda (64 h depois)", () => {
    const p = overwritePolicy("1d", US);
    const out = planRecentOverwrite([bar("2026-12-04T21:00:00.000Z", 682.4)], [stored("2026-12-04T21:00:00Z", 682, "2026-12-04T21:00:10Z")], p.k, US, Date.parse("2026-12-07T13:00:00Z"), p.maxAgeMin);
    expect(out.length).toBe(1);
  });
  test("limites: fora da cauda K=2, mais de 4 dias, outro provedor, sem mudança => não reescreve", () => {
    const p = overwritePolicy("1d", US);
    const now = Date.parse("2026-12-07T13:00:00Z");
    const fetched = [bar("2026-12-02T21:00:00.000Z", 1), bar("2026-12-03T21:00:00.000Z", 600), bar("2026-12-04T21:00:00.000Z", 600)];
    const db = [stored("2026-12-02T21:00:00Z", 2, "2026-12-06T21:00:00Z"), stored("2026-12-03T21:00:00Z", 600, "2026-12-03T21:00:00Z"), stored("2026-12-04T21:00:00Z", 600, "2026-12-04T21:00:00Z")];
    expect(planRecentOverwrite(fetched, db, p.k, US, now, p.maxAgeMin)).toEqual([]);
    expect(planRecentOverwrite([bar("2026-11-27T21:00:00.000Z", 9)], [stored("2026-11-27T21:00:00Z", 8, "2026-11-27T21:00:00Z")], p.k, US, now, p.maxAgeMin)).toEqual([]);
    expect(planRecentOverwrite([bar("2026-12-04T21:00:00.000Z", 9)], [stored("2026-12-04T21:00:00Z", 8, "2026-12-04T21:00:00Z", "firstrate_csv")], p.k, US, now, p.maxAgeMin)).toEqual([]);
  });
  test("B3 1d continua sem reescrita (K=0)", () => {
    const p = overwritePolicy("1d", B3);
    expect(planRecentOverwrite([bar("2026-12-03T13:00:00.000Z", 11)], [stored("2026-12-03T13:00:00Z", 10, "2026-12-04T13:00:00Z", B3)], p.k, B3, Date.parse("2026-12-04T14:00:00Z"), p.maxAgeMin)).toEqual([]);
  });
});