import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { ScriptTarget, transpileModule } from "typescript";
import { usClock } from "../../src/lib/us-research/live-policy";
import { executionQuoteRejections } from "../../src/lib/us-research/execution-policy";

// Executa o coletor real isolado, sem credenciais, requisições ou gravações reais.
const source = readFileSync(new URL("../../src/lib/us-research/alpaca.server.ts", import.meta.url), "utf8");
const helper = source.slice(source.indexOf("export async function receiveAlpacaQuotes"), source.indexOf("export async function settleAlpacaPositions"));
const js = transpileModule(helper.replace("export async function", "async function"), { compilerOptions: { target: ScriptTarget.ES2022 } }).outputText;
type Quote = { bp: number; ap: number; t: string };
const now = Date.parse("2026-12-16T21:00:00Z");
const regular = { bp: 100, ap: 100.02, t: "2026-12-16T20:59:59.999Z" };
const closing = { bp: 100, ap: 102, t: "2026-12-16T21:00:00.001Z" };

function fixture(quotes: Record<string, Quote>) {
  const logs: { level: string; message: string; context: Record<string, unknown> }[] = [];
  const writes: unknown[] = [];
  const admin = {
    from(table: string) {
      if (table === "assets") return {
        select() { return { eq() { return { async in() { return { data: [{ id: "spy", symbol: "SPY" }, { id: "qqq", symbol: "QQQ" }], error: null }; } }; } }; },
      };
      if (table === "us_execution_quotes") return { async upsert(rows: unknown) { writes.push(rows); return { error: null }; } };
      throw new Error(`Unexpected table: ${table}`);
    },
  };
  const receive = new Function("supabaseAdmin", "usClock", "executionQuoteRejections", "process", "alpacaCalendarSession", "fetch", "writeAlpacaLog", "ALPACA_QUOTES_ENDPOINT", "US_SYMBOLS", `${js}; return receiveAlpacaQuotes;`)(
    admin, usClock, executionQuoteRejections,
    { env: { ALPACA_API_KEY_ID: "test-only", ALPACA_API_SECRET_KEY: "test-only" } },
    async () => ({ open: true }),
    async () => ({ ok: true, status: 200, async json() { return { quotes }; } }),
    async (level: string, message: string, context: Record<string, unknown>) => { logs.push({ level, message, context }); },
    "test-only", ["SPY", "QQQ"],
  ) as (now: number) => Promise<{ received: number; issues: { symbol: string; reasons: string[] }[] }>;
  return { receive, logs, writes };
}

describe("Alpaca quote_validation no fechamento", () => {
  test("aceita cotação regular imediatamente antes das 16:00 NY", async () => {
    const f = fixture({ SPY: regular, QQQ: regular });
    expect((await f.receive(now)).received).toBe(2);
    expect(f.logs).toEqual([]);
    expect(f.writes).toHaveLength(1);
  });
  test("rejeita exatamente 16:00:00 NY e registra descarte esperado", async () => {
    const q = { ...regular, t: "2026-12-16T21:00:00.000Z" };
    const f = fixture({ SPY: q, QQQ: q });
    const result = await f.receive(now);
    expect(result.received).toBe(0);
    expect(result.issues.every((issue) => issue.reasons.includes("outside_regular_session"))).toBe(true);
    expect(f.logs[0]?.level).toBe("info");
    expect(f.writes).toEqual([]);
  });
  test("leilão com spread largo continua rejeitado, mas gera info com o mesmo contexto", async () => {
    const f = fixture({ SPY: closing, QQQ: closing });
    const result = await f.receive(now);
    expect(result.received).toBe(0);
    for (const issue of result.issues) expect(issue.reasons).toEqual(["wide_spread", "outside_regular_session"]);
    expect(f.logs).toEqual([{
      level: "info",
      message: "Cotações fora do pregão regular (fechamento/leilão) descartadas — esperado",
      context: { stage: "quote_validation", endpoint: "test-only", requestedSymbols: ["SPY", "QQQ"], returnedSymbols: ["SPY", "QQQ"], accepted: 0, issues: result.issues },
    }]);
    expect(f.writes).toEqual([]);
  });
  test("mantém error quando alguma issue não é fora do pregão", async () => {
    const f = fixture({ SPY: closing, QQQ: { ...regular, ap: 102 } });
    expect((await f.receive(now)).received).toBe(0);
    expect(f.logs[0]?.level).toBe("error");
    expect(f.logs[0]?.message).toBe("Nenhuma cotação Alpaca atendeu aos critérios de gravação");
  });
  test("mantém warn para aceitação parcial", async () => {
    const f = fixture({ SPY: regular, QQQ: closing });
    expect((await f.receive(now)).received).toBe(1);
    expect(f.logs[0]?.level).toBe("warn");
    expect(f.logs[0]?.message).toBe("Alpaca retornou cotações parciais ou inválidas");
  });
  test("resposta sem cotações mantém error e mensagem atuais", async () => {
    const f = fixture({});
    expect((await f.receive(now)).received).toBe(0);
    expect(f.logs[0]?.level).toBe("error");
    expect(f.logs[0]?.message).toBe("Alpaca retornou uma resposta sem cotações");
  });
});