import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { ScriptTarget, transpileModule } from "typescript";

const source = readFileSync(new URL("../../src/lib/outcome/engine.server.ts", import.meta.url), "utf8");
const helper = source.slice(source.indexOf("export const MAX_ENROLL_PER_CYCLE"), source.indexOf("// ============================================================================", source.indexOf("async function enrollCandidates")))
  .replace("export const MAX_ENROLL_PER_CYCLE", "const MAX_ENROLL_PER_CYCLE")
  .replace("export function capEnrollmentRows", "function capEnrollmentRows");
const js = transpileModule(helper, { compilerOptions: { target: ScriptTarget.ES2022 } }).outputText;

function fixture(fail = false) {
  const signals = Array.from({ length: 1401 }, (_, i) => ({ id: `s-${i}`, direction: "long" }));
  const rejected = Array.from({ length: 1201 }, (_, i) => ({ id: `r-${i}`, direction: "long" }));
  const batches: { column: string; ids: string[] }[] = [];
  let active = 0;
  let maxActive = 0;
  const admin = {
    from(table: string) {
      const query = {
        select() { return query; },
        neq() { return query; },
        order() { return query; },
        async limit() { return { data: table === "signals" ? signals : rejected }; },
        async in(column: string, ids: string[]) {
          batches.push({ column, ids });
          active++;
          maxActive = Math.max(maxActive, active);
          await Promise.resolve();
          active--;
          return { data: ids.map((id) => ({ [column]: id })), error: fail ? { message: "falha na leitura" } : null };
        },
        insert() { throw new Error("Candidato já inscrito não deve ser inserido"); },
      };
      return query;
    },
  };
  const enroll = new Function("supabaseAdmin", "forwardValidationStartedAt", "loadFinalUsDailyCandidates", "loadUsIntradayCandidates", "mergeById", `${js}; return enrollCandidates;`)(
    admin, async () => null, async () => ({ signals: [], rejected: [] }),
    async () => ({ signals: [], rejected: [] }),
    (base: unknown[]) => base,
  ) as (cfg: { max_bars: Record<string, number> }) => Promise<number>;
  return { enroll, batches, signals, rejected, maxActive: () => maxActive };
}

describe("consultas de inscrição em paralelo", () => {
  test("consulta todos os IDs em lotes de 200 com até seis chamadas e preserva os conjuntos", async () => {
    const f = fixture();
    expect(await f.enroll({ max_bars: {} })).toBe(0);
    expect(f.maxActive()).toBe(6);
    expect(f.batches.every((b) => b.ids.length <= 200)).toBe(true);
    expect(f.batches.filter((b) => b.column === "signal_id").flatMap((b) => b.ids)).toEqual(f.signals.map((s) => s.id));
    expect(f.batches.filter((b) => b.column === "rejected_candidate_id").flatMap((b) => b.ids)).toEqual(f.rejected.map((r) => r.id));
  });
  test("mantém a propagação dos erros de leitura", async () => {
    const f = fixture(true);
    await expect(f.enroll({ max_bars: {} })).rejects.toThrow("falha na leitura");
  });
});