import { describe, test, expect } from "bun:test";
import {
  barAvailableAtMs,
  fetchAllPages,
  lastAvailableIndex,
  mergeCandleSources,
  nextSaoPauloMidnightMs,
  summarizeOutcomeRows,
  windowedTradeRange,
} from "../../src/lib/backtest/replay-v2";

const bar = (ts: string, close = 10) => ({ ts, open: close, high: close, low: close, close, volume: 1 });

describe("replay-v2 · sem look-ahead no contexto B3 (fim da barra)", () => {
  // Diário B3 grava ts = abertura do pregão (13:00Z = 10:00 BRT).
  const daily = [bar("2026-03-06T13:00:00Z", 1), bar("2026-03-09T13:00:00Z", 2), bar("2026-03-10T13:00:00Z", 3)];

  test("barra 15m das 10:00 BRT usa só o diário ANTERIOR já encerrado", () => {
    const decisionMs = barAvailableAtMs("2026-03-10T13:00:00Z", "15m", "B3"); // fim = 10:15 BRT
    expect(new Date(decisionMs).toISOString()).toBe("2026-03-10T13:15:00.000Z");
    const i = lastAvailableIndex(daily, "1d", "B3", decisionMs);
    expect(daily[i]!.ts).toBe("2026-03-09T13:00:00Z");
    // regra antiga (ts <= início da barra) pegava o diário do PRÓPRIO dia, com o fechamento futuro
    const old = daily.map((c) => Date.parse(c.ts)).filter((ms) => ms <= Date.parse("2026-03-10T13:00:00Z")).length - 1;
    expect(daily[old]!.ts).toBe("2026-03-10T13:00:00Z");
  });

  test("barra 1h das 10:00 BRT também não vê o diário do dia", () => {
    const decisionMs = barAvailableAtMs("2026-03-10T13:00:00Z", "1h", "B3");
    expect(daily[lastAvailableIndex(daily, "1d", "B3", decisionMs)]!.ts).toBe("2026-03-09T13:00:00Z");
  });

  test("diário só fica disponível na meia-noite local seguinte; Quarta de Cinzas (abre 13:00 BRT) idem", () => {
    expect(new Date(barAvailableAtMs("2026-03-09T13:00:00Z", "1d", "B3")).toISOString()).toBe("2026-03-10T03:00:00.000Z");
    expect(new Date(barAvailableAtMs("2026-02-18T16:00:00Z", "1d", "B3")).toISOString()).toBe("2026-02-19T03:00:00.000Z");
    // antigo horário de verão (BRST, UTC−2): abertura 12:00Z, meia-noite local = 02:00Z
    expect(new Date(nextSaoPauloMidnightMs(Date.parse("2018-12-10T12:00:00Z"))).toISOString()).toBe("2018-12-11T02:00:00.000Z");
  });

  test("15m de contexto numa decisão 1h: só as 4 barras já encerradas", () => {
    const m15 = ["13:00", "13:15", "13:30", "13:45", "14:00"].map((h) => bar(`2026-03-10T${h}:00Z`));
    const decisionMs = barAvailableAtMs("2026-03-10T13:00:00Z", "1h", "B3"); // 14:00Z
    expect(m15[lastAvailableIndex(m15, "15m", "B3", decisionMs)]!.ts).toBe("2026-03-10T13:45:00Z");
  });

  test("US grava ts = fim da barra: disponível no próprio ts", () => {
    const usDaily = [bar("2026-03-09T20:00:00Z"), bar("2026-03-10T20:00:00Z")];
    const decisionMs = barAvailableAtMs("2026-03-10T14:30:00Z", "15m", "US"); // barra 10:15–10:30 NY
    expect(usDaily[lastAvailableIndex(usDaily, "1d", "US", decisionMs)]!.ts).toBe("2026-03-09T20:00:00Z");
  });
});

describe("replay-v2 · precedência candles × candles_history", () => {
  test("no mesmo instante prevalece candles; barras só do histórico entram; ordem cronológica", () => {
    const candles = [bar("2026-01-05T13:00:00Z", 101), bar("2026-01-06T13:00:00Z", 102)];
    const history = [bar("2026-01-02T13:00:00+00:00", 90), bar("2026-01-05T13:00:00.000Z", 95), bar("2026-01-06T13:00:00Z", 96)];
    const merged = mergeCandleSources(candles, history);
    expect(merged.map((c) => c.close)).toEqual([90, 101, 102]);
  });
  test("sem histórico, a série é exatamente candles", () => {
    const candles = [bar("2026-01-05T13:00:00Z", 1), bar("2026-01-06T13:00:00Z", 2)];
    expect(mergeCandleSources(candles, [])).toEqual(candles);
  });
});

describe("replay-v2 · estatística sem teto de 1000 linhas", () => {
  test("fetchAllPages lê todas as páginas (2.345 linhas)", async () => {
    const all = Array.from({ length: 2345 }, (_, k) => ({ is_shadow: k % 3 === 0, episode_role: k % 2 === 0 ? "primary" : "continuation", status: "closed" }));
    let calls = 0;
    const rows = await fetchAllPages((from, to) => {
      calls += 1;
      return Promise.resolve({ data: all.slice(from, Math.min(to, from + 999) + 1), error: null });
    });
    expect(rows.length).toBe(2345);
    expect(calls).toBe(3);
    const s = summarizeOutcomeRows(rows);
    expect(s.raw_signals).toBe(2345);
    expect(s.independent_opportunities).toBe(1173);
    expect(s.raw_signals).toBeGreaterThan(1000);
  });
  test("erro de página é propagado", async () => {
    await expect(fetchAllPages(() => Promise.resolve({ data: null, error: { message: "boom" } }))).rejects.toThrow("boom");
  });
});

describe("replay-v2 · janela de 900 barras da estatística de setup", () => {
  const trades = Array.from({ length: 3000 }, (_, k) => ({ entryIndex: k }));
  test("série curta (< 900 barras): igual à regra cumulativa (MIN_CANDLES ≤ entrada < i − horizonte)", () => {
    const [lo, hi] = windowedTradeRange(trades, 500, 10, 60);
    expect(trades[lo]!.entryIndex).toBe(60);
    expect(trades[hi - 1]!.entryIndex).toBe(489);
  });
  test("série longa: só entradas dentro das últimas 900 barras", () => {
    const [lo, hi] = windowedTradeRange(trades, 2000, 10, 60);
    expect(trades[lo]!.entryIndex).toBe(2000 + 1 - 900 + 60);
    expect(trades[hi - 1]!.entryIndex).toBe(1989);
  });
});
