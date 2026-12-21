import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { ScriptTarget, transpileModule } from "typescript";

// Isola o ciclo e suas dependências: nenhuma consulta ou gravação real.
const source = readFileSync(new URL("../../src/lib/outcome/engine.server.ts", import.meta.url), "utf8");
const constant = source.match(/export const OUTCOME_EVAL_TIME_BUDGET_MS = [\d_]+;/)?.[0];
if (!constant) throw new Error("Constante de orçamento não encontrada");
const helper = source.slice(source.indexOf("export async function runOutcomeEngine"))
  .replace('await import("./paper-sync.server")', "({ syncPaperTradesFromOutcomes: async () => ({ closed: 0 }) })")
  .replace('await import("@/lib/virtual-daytrade.server")', "({ settleVirtualDayTrades: async () => ({ closed: 0 }) })");
const js = transpileModule(`${constant.replace("export ", "")}\n${helper.replace("export async function", "async function")}`, { compilerOptions: { target: ScriptTarget.ES2022 } }).outputText;

function fixture(initialElapsed = 0, perRowMs = 0, options: {
  unchanged?: boolean;
  rowCount?: number;
  separatePairs?: boolean;
  candles?: { ts: string; high: number; low: number; close: number }[];
} = {}) {
  const baseClock = Date.parse("2026-12-19T11:27:00Z");
  let clock = baseClock;
  const updates: string[] = [];
  const logs: { message: string; context: Record<string, unknown> }[] = [];
  const reads: Record<string, unknown> = {};
  const candleReads: Record<string, unknown>[] = [];
  const observedBars: { id: string; bars: { ts: string }[] }[] = [];
  let fallbackCalls = 0;
  let activeReads = 0;
  let maxReads = 0;
  let activeUpdates = 0;
  let maxUpdates = 0;
  const ids = options.rowCount ? Array.from({ length: options.rowCount }, (_, i) => `row-${i}`) : ["a", "b", "c"];
  const pending = ids.map((id) => ({ id, bars_tracked: options.unchanged ? 0 : null, asset_id: options.separatePairs ? id : "asset", timeframe: "1d", direction: "long", generated_at: "2026-12-08T21:00:00Z", entry_price: 100, stop_price: 90, target_price: 110, risk_per_unit: 10, max_bars: 20 }));
  const admin = {
    from(table: string) {
      if (table === "system_logs") return { async insert(row: typeof logs[number]) { logs.push(row); } };
      if (table === "candles") {
        const read: Record<string, unknown> = {};
        candleReads.push(read);
        const q = {
          select(columns: string) { read["columns"] = columns; return q; },
          eq(key: string, value: string) { read[key] = value; return q; },
          gt(key: string, value: string) { read[key] = value; return q; },
          order(key: string, value: unknown) { read["order"] = { key, value }; return q; },
          async limit(value: number) {
            read["limit"] = value;
            activeReads++;
            maxReads = Math.max(maxReads, activeReads);
            await Promise.resolve();
            activeReads--;
            return { data: options.candles ?? [] };
          },
        };
        return q;
      }
      return {
        select(columns: string) {
          reads["columns"] = columns;
          const q = {
            eq(key: string, value: string) { reads[key] = value; return q; },
            is(key: string, value: unknown) { reads[key] = value; return q; },
            order(key: string, value: unknown) { reads["order"] = { key, value }; return q; },
            async limit(value: number) { reads["limit"] = value; return { data: pending }; },
          };
          return q;
        },
        update() { return { async eq(_key: string, id: string) {
          updates.push(id);
          clock += perRowMs;
          activeUpdates++;
          maxUpdates = Math.max(maxUpdates, activeUpdates);
          await Promise.resolve();
          activeUpdates--;
        } }; },
      };
    },
  };
  class Clock extends Date { static override now() { return clock; } }
  const run = new Function("supabaseAdmin", "Date", "readConfig", "enrollCandidates", "assignEpisodes", "backfillFreshness", "loadForwardBars", "evaluateOutcome", "closeFinishedEpisodes", "OUTCOME_ENGINE_VERSION", "TIMEFRAME_MINUTES", `${js}; return runOutcomeEngine;`)(
    admin, Clock,
    async () => { clock = baseClock + initialElapsed; return { horizons_bars: [1] }; },
    async () => 0, async () => ({ assigned: 0, created: 0 }), async () => 0,
    async () => { fallbackCalls++; return []; },
    (c: { id: string }, bars: { ts: string }[]) => {
      observedBars.push({ id: c.id, bars });
      return { status: options.unchanged && c.id === "c" ? "closed" : "tracking", bars_tracked: options.unchanged && c.id === "b" ? 1 : 0, returns_by_horizon: {} };
    },
    async () => 0, "outcome-1.0", { "1d": 1440 },
  ) as () => Promise<{ evaluated: number; stillTracking: number; deferred?: number }>;
  return { run, updates, logs, reads, candleReads, observedBars, pending,
    stats: () => ({ fallbackCalls, maxReads, maxUpdates }),
  };
}

describe("orçamento de avaliação do Outcome Engine", () => {
  test("sem exceder orçamento avalia todas e preserva ordem, limite e log", async () => {
    const f = fixture();
    const result = await f.run();
    expect(result.evaluated).toBe(3);
    expect(result.deferred).toBe(0);
    expect(f.updates).toEqual(["a", "b", "c"]);
    expect(f.reads["columns"]).toContain("bars_tracked");
    const { columns: _columns, ...filters } = f.reads;
    expect(filters).toEqual({ status: "tracking", backtest_run_id: null, order: { key: "generated_at", value: { ascending: true } }, limit: 2000 });
    expect(f.logs[0]?.message).toBe("Outcome Engine: 0 novos candidatos, 3 avaliados, 0 encerrados");
    expect(f.logs[0]?.context["deferred"]).toBeUndefined();
  });
  test("exatamente 45 segundos ainda permite processar a linha", async () => {
    const f = fixture(45_000);
    expect((await f.run()).evaluated).toBe(3);
    expect(f.updates).toEqual(["a", "b", "c"]);
  });
  test("acima de 45 segundos adia todas sem atualizar nenhuma", async () => {
    const f = fixture(45_001);
    const result = await f.run();
    expect(result.evaluated).toBe(0);
    expect(result.deferred).toBe(3);
    expect(f.updates).toEqual([]);
    expect(f.logs[0]?.context["deferred"]).toBe(3);
  });
  test("interrompe antes da próxima linha e conta somente pendentes não processadas", async () => {
    const f = fixture(0, 45_001);
    const result = await f.run();
    expect(result.evaluated).toBe(1);
    expect(result.stillTracking).toBe(1);
    expect(result.deferred).toBe(2);
    expect(f.updates).toEqual(["a"]);
    expect(f.logs[0]?.context["deferred"]).toBe(2);
    expect(f.logs[0]?.message).toBe("Outcome Engine: 0 novos candidatos, 1 avaliados, 0 encerrados (2 adiados para o próximo ciclo por limite de tempo)");
  });
  test("tracking sem barra nova pula UPDATE; barra nova e encerramento atualizam", async () => {
    const f = fixture(0, 0, { unchanged: true });
    const result = await f.run();
    expect(f.updates).toEqual(["b", "c"]);
    expect(result.evaluated).toBe(3);
    expect(result.stillTracking).toBe(2);
    expect(result.deferred).toBe(0);
  });
  test("pré-carrega uma vez por par e respeita corte individual e candle fechado", async () => {
    const f = fixture(0, 0, { candles: [
      { ts: "2026-12-09T21:00:00Z", high: 101, low: 99, close: 100 },
      { ts: "2026-12-10T21:00:00Z", high: 102, low: 99, close: 101 },
      { ts: "2026-12-19T00:00:00Z", high: 103, low: 99, close: 102 },
    ] });
    Object.assign(f.pending[1]!, { observation_started_at: "2026-12-09T21:00:00Z" });
    await f.run();
    expect(f.candleReads).toEqual([{ columns: "ts, open, high, low, close", asset_id: "asset", timeframe: "1d", ts: "2026-12-08T21:00:00Z", order: { key: "ts", value: { ascending: true } }, limit: 2000 }]);
    expect(f.observedBars.find((r) => r.id === "a")?.bars.map((b) => b.ts)).toEqual(["2026-12-09T21:00:00Z", "2026-12-10T21:00:00Z"]);
    expect(f.observedBars.find((r) => r.id === "b")?.bars.map((b) => b.ts)).toEqual(["2026-12-10T21:00:00Z"]);
    expect(f.stats().fallbackCalls).toBe(0);
  });
  test("grupo com 2000 candles usa loadForwardBars para cada linha", async () => {
    const candle = { ts: "2026-12-09T21:00:00Z", high: 101, low: 99, close: 100 };
    const f = fixture(0, 0, { candles: Array.from({ length: 2000 }, () => candle) });
    await f.run();
    expect(f.stats().fallbackCalls).toBe(3);
  });
  test("limita pré-carga a seis consultas e updates a oito simultâneos", async () => {
    const f = fixture(0, 0, { rowCount: 19, separatePairs: true });
    expect((await f.run()).evaluated).toBe(19);
    expect(f.stats()).toEqual({ fallbackCalls: 0, maxReads: 6, maxUpdates: 8 });
    expect(f.updates).toEqual(f.pending.map((r) => r.id));
  });

});