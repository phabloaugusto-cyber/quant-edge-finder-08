import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { ScriptTarget, transpileModule } from "typescript";
import { mergeById } from "../../src/lib/us-research/daily-final";

const source = readFileSync(new URL("../../src/lib/outcome/engine.server.ts", import.meta.url), "utf8");
const intradaySource = source.slice(source.indexOf("async function loadUsIntradayCandidates"), source.indexOf("export const MAX_ENROLL_PER_CYCLE"));
const enrollmentSource = source.slice(source.indexOf("export const MAX_ENROLL_PER_CYCLE"), source.indexOf("// ============================================================================", source.indexOf("async function enrollCandidates")))
  .replace("export const MAX_ENROLL_PER_CYCLE", "const MAX_ENROLL_PER_CYCLE")
  .replace("export function capEnrollmentRows", "function capEnrollmentRows");
const compile = (text: string) => transpileModule(text, { compilerOptions: { target: ScriptTarget.ES2022 } }).outputText;

function intradayFixture(failedTable?: string) {
  const reads: Record<string, unknown>[] = [];
  let active = 0;
  let maxActive = 0;
  const rows = [
    { id: "us-15m", analysis_mode: "us_forward_validation", timeframe: "15m" },
    { id: "us-1h", analysis_mode: "us_forward_validation", timeframe: "1h" },
    { id: "us-1d", analysis_mode: "us_forward_validation", timeframe: "1d" },
    { id: "b3-15m", analysis_mode: "forward_validation", timeframe: "15m" },
  ];
  const admin = {
    from(table: string) {
      const read: Record<string, unknown> = { table };
      reads.push(read);
      const query = {
        select(columns: string) { read["columns"] = columns; return query; },
        eq(key: string, value: string) { read[key] = value; return query; },
        in(key: string, values: string[]) { read[key] = values; return query; },
        order(key: string, value: unknown) { read["order"] = { key, value }; return query; },
        async limit(value: number) {
          read["limit"] = value;
          active++;
          maxActive = Math.max(maxActive, active);
          await Promise.resolve();
          active--;
          const timeframes = read["timeframe"] as string[];
          return {
            data: rows.filter((r) => r.analysis_mode === read["analysis_mode"] && timeframes.includes(r.timeframe)),
            error: failedTable === table ? { message: `erro ${table}` } : null,
          };
        },
      };
      return query;
    },
  };
  const load = new Function("supabaseAdmin", `${compile(intradaySource)}; return loadUsIntradayCandidates;`)(admin) as () => Promise<{ signals: typeof rows; rejected: typeof rows }>;
  return { load, reads, maxActive: () => maxActive };
}

describe("candidatos intradiários americanos", () => {
  test("consulta em paralelo apenas us_forward_validation de 15m e 1h, nunca 1d", async () => {
    const f = intradayFixture();
    const result = await f.load();
    expect(result.signals.map((r) => r.id)).toEqual(["us-15m", "us-1h"]);
    expect(result.rejected.map((r) => r.id)).toEqual(["us-15m", "us-1h"]);
    expect(f.maxActive()).toBe(2);
    expect(f.reads.map(({ columns: _columns, ...read }) => read)).toEqual([
      { table: "signals", analysis_mode: "us_forward_validation", timeframe: ["15m", "1h"], order: { key: "generated_at", value: { ascending: false } }, limit: 1000 },
      { table: "rejected_candidates", analysis_mode: "us_forward_validation", timeframe: ["15m", "1h"], order: { key: "generated_at", value: { ascending: false } }, limit: 1000 },
    ]);
    const base = source.slice(source.indexOf("async function enrollCandidates"));
    const columns = [...base.matchAll(/\.select\(\s*"([^"]+)"/g)].slice(0, 2).map((m) => m[1]);
    expect(f.reads.map((r) => r["columns"])).toEqual(columns);
  });
  for (const table of ["signals", "rejected_candidates"]) {
    test(`propaga erro da consulta de ${table}`, async () => {
      await expect(intradayFixture(table).load()).rejects.toThrow(`erro ${table}`);
    });
  }
  test("enrollCandidates mescla base, diário final e intradiário sem repetir IDs", async () => {
    const candidate = (id: string, timeframe: string) => ({ id, timeframe, direction: "long", generated_at: "2026-12-18T21:00:00Z", created_at: "2026-12-18T21:00:00Z", stop_price: null, price: 100 });
    const b = candidate("base", "15m");
    const d = candidate("daily-final", "1d");
    const i = candidate("intraday", "1h");
    const inserted: Record<string, unknown>[] = [];
    const calls: string[] = [];
    const admin = {
      from() {
        const query = {
          select() { return query; }, neq() { return query; }, order() { return query; },
          async limit() { return { data: [b] }; },
          async in() { return { data: [], error: null }; },
          async insert(rows: Record<string, unknown>[]) { inserted.push(...rows); return { error: null }; },
        };
        return query;
      },
    };
    const enroll = new Function("supabaseAdmin", "forwardValidationStartedAt", "loadFinalUsDailyCandidates", "loadUsIntradayCandidates", "mergeById", "freshnessOf", "temporalFields", `${compile(enrollmentSource)}; return enrollCandidates;`)(
      admin, async () => null,
      async () => { calls.push("daily-start"); await Promise.resolve(); calls.push("daily-end"); return { signals: [b, d], rejected: [b, d] }; },
      async () => { calls.push("intraday-start"); await Promise.resolve(); calls.push("intraday-end"); return { signals: [b, i], rejected: [b, i] }; },
      mergeById, () => ({}), () => ({}),
    ) as (cfg: { max_bars: Record<string, number> }) => Promise<number>;
    expect(await enroll({ max_bars: {} })).toBe(6);
    expect(calls.slice(0, 2)).toEqual(["daily-start", "intraday-start"]);
    expect(inserted.filter((r) => r["source"] === "signal").map((r) => r["signal_id"])).toEqual(["base", "daily-final", "intraday"]);
    expect(inserted.filter((r) => r["source"] === "rejected").map((r) => r["rejected_candidate_id"])).toEqual(["base", "daily-final", "intraday"]);
    expect(inserted.filter((r) => r["timeframe"] === "1d")).toHaveLength(2);
  });
});