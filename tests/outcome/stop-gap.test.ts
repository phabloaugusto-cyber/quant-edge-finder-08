import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { ScriptTarget, transpileModule } from "typescript";

const source = readFileSync(new URL("../../src/lib/outcome/engine.server.ts", import.meta.url), "utf8");
const helper = source
  .slice(source.indexOf("export function evaluateOutcome"), source.indexOf("/** Ciclo completo"))
  .replace("export function evaluateOutcome", "function evaluateOutcome");
const js = transpileModule(helper, { compilerOptions: { target: ScriptTarget.ES2022 } }).outputText;

type Candidate = {
  id: string;
  asset_id: string;
  timeframe: string;
  direction: "long" | "short";
  generated_at: string;
  entry_price: number;
  stop_price: number | null;
  target_price: number | null;
  risk_per_unit: number | null;
  max_bars: number;
};

type Bar = { ts: string; open: number; high: number; low: number; close: number };
type Evaluation = {
  first_hit: string | null;
  exit_price: number | null;
  result_r: number | null;
};

const evaluateOutcome = new Function("TIMEFRAME_MINUTES", `${js}; return evaluateOutcome;`)(
  { "15m": 15 },
) as (candidate: Candidate, bars: Bar[], horizons: number[]) => Evaluation;

const candidate = (direction: "long" | "short"): Candidate => ({
  id: `candidate-${direction}`,
  asset_id: "asset-1",
  timeframe: "15m",
  direction,
  generated_at: "2026-12-21T12:00:00.000Z",
  entry_price: 100,
  stop_price: direction === "long" ? 95 : 105,
  target_price: direction === "long" ? 110 : 90,
  risk_per_unit: 5,
  max_bars: 5,
});

const bar = (open: number, high: number, low: number, close = open): Bar => ({
  ts: "2026-12-21T12:15:00.000Z",
  open,
  high,
  low,
  close,
});

describe("saída realista no stop em abertura com salto", () => {
  test("long com abertura abaixo do stop sai na abertura e perde mais de 1 R", () => {
    const result = evaluateOutcome(candidate("long"), [bar(92, 94, 90, 93)], []);

    expect(result.first_hit).toBe("stop");
    expect(result.exit_price).toBe(92);
    expect(result.result_r).toBe(-1.6);
    expect(result.result_r!).toBeLessThan(-1);
  });

  test("short com abertura acima do stop sai na abertura e perde mais de 1 R", () => {
    const result = evaluateOutcome(candidate("short"), [bar(108, 109, 106, 107)], []);

    expect(result.first_hit).toBe("stop");
    expect(result.exit_price).toBe(108);
    expect(result.result_r).toBe(-1.6);
    expect(result.result_r!).toBeLessThan(-1);
  });

  test("long sem salto na abertura sai no preço do stop com -1 R", () => {
    const result = evaluateOutcome(candidate("long"), [bar(100, 101, 94, 99)], []);

    expect(result.first_hit).toBe("stop");
    expect(result.exit_price).toBe(95);
    expect(result.result_r).toBe(-1);
  });

  test("short sem salto na abertura sai no preço do stop com -1 R", () => {
    const result = evaluateOutcome(candidate("short"), [bar(100, 106, 99, 101)], []);

    expect(result.first_hit).toBe("stop");
    expect(result.exit_price).toBe(105);
    expect(result.result_r).toBe(-1);
  });

  test("long com abertura além do alvo mantém a saída conservadora no alvo", () => {
    const result = evaluateOutcome(candidate("long"), [bar(112, 114, 111, 113)], []);

    expect(result.first_hit).toBe("target");
    expect(result.exit_price).toBe(110);
  });

  test("short com abertura além do alvo mantém a saída conservadora no alvo", () => {
    const result = evaluateOutcome(candidate("short"), [bar(88, 89, 87, 86)], []);

    expect(result.first_hit).toBe("target");
    expect(result.exit_price).toBe(90);
  });
});
