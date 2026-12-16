import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { ScriptTarget, transpileModule } from "typescript";

// Isola o helper sem importar provedores nem acessar o banco real.
const source = readFileSync(new URL("../../src/lib/market-data/ingest.server.ts", import.meta.url), "utf8");
const helper = source.slice(source.indexOf("export async function expireStaleIngestionRuns"), source.indexOf("export async function runIngestion"));
const js = transpileModule(helper.replace("export async function", "async function"), { compilerOptions: { target: ScriptTarget.ES2022 } }).outputText;
const now = Date.parse("2026-12-16T22:00:00Z");

function fixture(rows: { id: string; details: unknown }[], raced: readonly string[] = [], readError = false) {
  const updates: { patch: Record<string, unknown>; filters: Record<string, string> }[] = [];
  const logs: Record<string, unknown>[] = [];
  const reads: Record<string, unknown> = {};
  const admin = {
    from(table: string) {
      if (table === "system_logs") return { async insert(row: Record<string, unknown>) { logs.push(row); return { error: null }; } };
      return {
        select(columns: string) {
          reads["columns"] = columns;
          const query = {
            eq(key: string, value: string) { reads[key] = value; return query; },
            lt(key: string, value: string) { reads[key] = value; return query; },
            async limit(n: number) { reads["limit"] = n; return { data: rows, error: readError ? { message: "read failed" } : null }; },
          };
          return query;
        },
        update(patch: Record<string, unknown>) {
          const filters: Record<string, string> = {};
          updates.push({ patch, filters });
          const query = {
            eq(key: string, value: string) { filters[key] = value; return query; },
            async select() { return { data: raced.includes(filters["id"] ?? "") ? [] : [{ id: filters["id"] }], error: null }; },
          };
          return query;
        },
      };
    },
  };
  const expire = new Function("supabaseAdmin", `${js}; return expireStaleIngestionRuns;`)(admin) as (nowMs: number, maxAgeMinutes?: number) => Promise<number>;
  return { expire, updates, logs, reads };
}

describe("expireStaleIngestionRuns", () => {
  test("expira running antigos, preserva detalhes e grava um único aviso", async () => {
    const f = fixture([{ id: "a", details: { provider: "yahoo" } }, { id: "b", details: null }]);
    expect(await f.expire(now)).toBe(2);
    expect(f.reads).toEqual({ columns: "id, details", status: "running", started_at: "2026-12-16T21:30:00.000Z", limit: 200 });
    expect(f.updates[0]?.filters).toEqual({ id: "a", status: "running" });
    expect(f.updates[0]?.patch).toEqual({ status: "error", finished_at: "2026-12-16T22:00:00.000Z", error: "abandonada: ficou em running por mais de 30 min sem terminar (processo interrompido)", details: { provider: "yahoo", abandoned: true, abandoned_by: "expireStaleIngestionRuns" } });
    expect(f.logs).toEqual([{ level: "warn", source: "ingest:watchdog", message: "2 runs de ingestão travadas marcadas como abandonadas", context: { ids: ["a", "b"] } }]);
  });
  test("não conta execução concluída concorrente nem registra aviso", async () => {
    const f = fixture([{ id: "a", details: {} }], ["a"]);
    expect(await f.expire(now)).toBe(0);
    expect(f.updates[0]?.filters).toEqual({ id: "a", status: "running" });
    expect(f.logs).toEqual([]);
  });
  test("sem running antigos não atualiza e respeita prazo configurado", async () => {
    const f = fixture([]);
    expect(await f.expire(now, 60)).toBe(0);
    expect(f.reads["started_at"]).toBe("2026-12-16T21:00:00.000Z");
    expect(f.updates).toEqual([]);
    expect(f.logs).toEqual([]);
  });
  test("propaga falha de leitura para o try/catch isolado da ingestão", async () => {
    const f = fixture([], [], true);
    await expect(f.expire(now)).rejects.toThrow("read failed");
    expect(f.updates).toEqual([]);
  });
});