import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { ScriptTarget, transpileModule } from "typescript";

// Exercita o helper real, sem importar provedores ou acessar o banco.
const source = readFileSync(new URL("../../src/lib/market-data/ingest.server.ts", import.meta.url), "utf8");
const constant = source.match(/export const INGEST_CONCURRENCY = \d+;/)?.[0];
if (!constant) throw new Error("INGEST_CONCURRENCY não encontrada");
const helper = source.slice(source.indexOf("export async function mapIngestTasks"), source.indexOf("export async function expireStaleIngestionRuns"));
const js = transpileModule(`${constant}\n${helper}`.replaceAll("export ", ""), { compilerOptions: { target: ScriptTarget.ES2022 } }).outputText;
const { mapIngestTasks, concurrency } = new Function(`${js}; return { mapIngestTasks, concurrency: INGEST_CONCURRENCY };`)() as {
  mapIngestTasks: <T, R>(tasks: readonly T[], process: (task: T) => Promise<R>) => Promise<R[]>;
  concurrency: number;
};

function gate() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

describe("pool de ingestão", () => {
  test("limita a quatro tarefas simultâneas e mantém resultados na ordem original", async () => {
    const tasks = [0, 1, 2, 3, 4, 5];
    const entered = tasks.map(() => gate());
    const released = tasks.map(() => gate());
    const completed: number[] = [];
    let active = 0;
    let maxActive = 0;
    const pending = mapIngestTasks(tasks, async (index) => {
      active++;
      maxActive = Math.max(maxActive, active);
      entered[index]!.resolve();
      await released[index]!.promise;
      completed.push(index);
      active--;
      return `resultado-${index}`;
    });
    await Promise.all(entered.slice(0, 4).map((g) => g.promise));
    expect(active).toBe(4);
    released[3]!.resolve();
    await entered[4]!.promise;
    released[4]!.resolve();
    await entered[5]!.promise;
    for (const index of [5, 2, 1, 0]) released[index]!.resolve();
    expect(await pending).toEqual(tasks.map((index) => `resultado-${index}`));
    expect(concurrency).toBe(4);
    expect(maxActive).toBe(4);
    expect(active).toBe(0);
    expect(completed.slice(0, 2)).toEqual([3, 4]);
  });
});