import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { ScriptTarget, transpileModule } from "typescript";

const source = readFileSync(new URL("../../src/lib/outcome/engine.server.ts", import.meta.url), "utf8");
const helper = source.slice(source.indexOf("export const MAX_ENROLL_PER_CYCLE"), source.indexOf("/** Cria o registro", source.indexOf("export const MAX_ENROLL_PER_CYCLE")))
  .replace("export const MAX_ENROLL_PER_CYCLE", "const MAX_ENROLL_PER_CYCLE")
  .replace("export function capEnrollmentRows", "function capEnrollmentRows");
const js = transpileModule(helper, { compilerOptions: { target: ScriptTarget.ES2022 } }).outputText;
const { capEnrollmentRows, MAX_ENROLL_PER_CYCLE } = new Function(`${js}; return { capEnrollmentRows, MAX_ENROLL_PER_CYCLE };`)() as {
  capEnrollmentRows: <T extends { source?: unknown; generated_at?: unknown }>(rows: T[], limit?: number) => { selected: T[]; deferred: number };
  MAX_ENROLL_PER_CYCLE: number;
};

const candidate = (source: "signal" | "rejected", index: number) => ({
  id: `${source}-${index}`,
  source,
  generated_at: new Date(Date.UTC(2026, 11, 21, 0, index)).toISOString(),
});

describe("teto de inscrição por ciclo", () => {
  test("lote abaixo do limite retorna todos sem adiamentos", () => {
    const rows = [candidate("rejected", 0), candidate("signal", 0), candidate("rejected", 1)];
    const result = capEnrollmentRows(rows);
    expect(MAX_ENROLL_PER_CYCLE).toBe(150);
    expect(result.selected).toHaveLength(3);
    expect(result.deferred).toBe(0);
  });

  test("300 candidatos preservam os 100 sinais e os 50 rejeitados mais recentes", () => {
    const signals = Array.from({ length: 100 }, (_, i) => candidate("signal", i));
    const rejected = Array.from({ length: 200 }, (_, i) => candidate("rejected", i));
    const result = capEnrollmentRows([...rejected, ...signals]);

    expect(result.selected).toHaveLength(150);
    expect(result.deferred).toBe(150);
    expect(result.selected.slice(0, 100).map((row) => row.id)).toEqual([...signals].reverse().map((row) => row.id));
    expect(result.selected.slice(100).map((row) => row.id)).toEqual([...rejected].reverse().slice(0, 50).map((row) => row.id));
  });

  test("limite customizado controla o corte e os adiamentos", () => {
    const rows = [
      ...Array.from({ length: 2 }, (_, i) => candidate("signal", i)),
      ...Array.from({ length: 4 }, (_, i) => candidate("rejected", i)),
    ];
    const result = capEnrollmentRows(rows, 4);

    expect(result.selected.map((row) => row.id)).toEqual(["signal-1", "signal-0", "rejected-3", "rejected-2"]);
    expect(result.deferred).toBe(2);
  });
});
