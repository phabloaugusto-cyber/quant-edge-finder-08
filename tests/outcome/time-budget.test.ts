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

function fixture(initialElapsed = 0, perRowMs = 0) {
  let clock = 0;
  const updates: string[] = [];
  const logs: { message: string; context: Record<string, unknown> }[] = [];
  const reads: Record<string, unknown> = {};
  const pending = ["a", "b", "c"].map((id) => ({ id, asset_id: "asset", timeframe: "1d", direction: "long", generated_at: "2026-12-08T21:00:00Z", entry_price: 100, stop_price: 90, target_price: 110, risk_per_unit: 10, max_bars: 20 }));
  const admin = {
    from(table: string) {
      if (table === "system_logs") return { async insert(row: typeof logs[number]) { logs.push(row); } };
      return {
        select() {
          const q = {
            eq(key: string, value: string) { reads[key] = value; return q; },
            is(key: string, value: unknown) { reads[key] = value; return q; },
            order(key: string, value: unknown) { reads["order"] = { key, value }; return q; },
            async limit(value: number) { reads["limit"] = value; return { data: pending }; },
          };
          return q;
        },
        update() { return { async eq(_key: string, id: string) { updates.push(id); clock += perRowMs; } }; },
      };
    },
  };
  class Clock extends Date { static override now() { return clock; } }
  const run = new Function("supabaseAdmin", "Date", "readConfig", "enrollCandidates", "assignEpisodes", "backfillFreshness", "loadForwardBars", "evaluateOutcome", "closeFinishedEpisodes", "OUTCOME_ENGINE_VERSION", `${js}; return runOutcomeEngine;`)(
    admin, Clock,
    async () => { clock = initialElapsed; return { horizons_bars: [1] }; },
    async () => 0, async () => ({ assigned: 0, created: 0 }), async () => 0,
    async () => [], () => ({ status: "tracking", returns_by_horizon: {} }),
    async () => 0, "outcome-1.0",
  ) as () => Promise<{ evaluated: number; stillTracking: number; deferred?: number }>;
  return { run, updates, logs, reads };
}

describe("orçamento de avaliação do Outcome Engine", () => {
  test("sem exceder orçamento avalia todas e preserva ordem, limite e log", async () => {
    const f = fixture();
    const result = await f.run();
    expect(result.evaluated).toBe(3);
    expect(result.deferred).toBe(0);
    expect(f.updates).toEqual(["a", "b", "c"]);
    expect(f.reads).toEqual({ status: "tracking", backtest_run_id: null, order: { key: "generated_at", value: { ascending: true } }, limit: 2000 });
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
});