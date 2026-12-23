import { describe, expect, test } from "bun:test";
import {
  buildCashFactors,
  computeMonthlySignal,
  computeSma200,
  computeVol60,
  dailyCashFactor,
  L3_COSTS_RT,
  L3_FABER_CODE,
  L3_INVVOL_CODE,
  L3_SYMBOLS,
  simulateCombined7030,
  simulateMonthlyPortfolio,
  type L3Bar,
  type L3StrategyCode,
  type L3Symbol,
  type L3TacticalEpisode,
} from "../../src/lib/research-setups/l3-monthly";

const sumWeights = (weights: Record<L3Symbol, number> & { TBILL: number }) =>
  [...L3_SYMBOLS, "TBILL" as const].reduce((sum, symbol) => sum + weights[symbol], 0);

function businessCalendar(start: string, end: string): string[] {
  const days: string[] = [];
  for (let time = Date.parse(`${start}T00:00:00Z`); time <= Date.parse(`${end}T00:00:00Z`); time += 86_400_000) {
    const date = new Date(time);
    if (date.getUTCDay() !== 0 && date.getUTCDay() !== 6) days.push(date.toISOString().slice(0, 10));
  }
  return days;
}

function flatBars(calendar: string[]): Record<L3Symbol, Record<string, L3Bar>> {
  const bars = {} as Record<L3Symbol, Record<string, L3Bar>>;
  for (const symbol of L3_SYMBOLS) {
    bars[symbol] = {};
    for (const day of calendar) bars[symbol][day] = { day, open: 100, close: 100 };
  }
  return bars;
}

function automaticStart(calendar: string[]): number {
  for (let i = 1; i < calendar.length; i++) {
    if (calendar[i]!.slice(0, 7) !== calendar[i - 1]!.slice(0, 7) && i - 1 >= 199) return i;
  }
  throw new Error("Calendário de teste sem início automático");
}

function simulationInput(strategy: L3StrategyCode = L3_FABER_CODE) {
  const calendar = businessCalendar("2025-01-01", "2026-06-15");
  const startIndex = automaticStart(calendar);
  const signalDay = calendar[startIndex - 1]!;
  const execDay = calendar[startIndex]!;
  return { strategy, calendar, barsBySymbol: flatBars(calendar), irxByDay: {}, scenario: "base" as const, startIndex, signalDay, execDay };
}

describe("caixa em títulos curtos", () => {
  test("dailyCashFactor aplica a taxa anual em 252 pregões e aceita taxa negativa", () => {
    expect(dailyCashFactor(0)).toBe(1);
    expect(dailyCashFactor(5)).toBe(Math.pow(1.05, 1 / 252));
    expect(dailyCashFactor(-2)).toBe(Math.pow(0.98, 1 / 252));
    expect(dailyCashFactor(-2)).toBeLessThan(1);
  });

  test("buildCashFactors usa apenas taxas anteriores e carrega feriados e dias ausentes", () => {
    const calendar = ["2026-01-02", "2026-01-05", "2026-01-06", "2026-01-07", "2026-01-08"];
    const irx = { "2026-01-02": 4, "2026-01-06": -2 };
    expect(buildCashFactors(calendar, irx)).toEqual([
      1,
      dailyCashFactor(4),
      dailyCashFactor(4),
      dailyCashFactor(-2),
      dailyCashFactor(-2),
    ]);
    expect(buildCashFactors(["2026-01-02", "2026-01-05"], {})).toEqual([1, 1]);
  });
});

describe("indicadores mensais", () => {
  test("SMA200 usa exatamente 200 preços e respeita a borda", () => {
    const closes = Array.from({ length: 200 }, (_, index) => index + 1);
    expect(computeSma200(closes, 198)).toBeNull();
    expect(computeSma200(closes, 199)).toBeCloseTo(100.5, 12);
  });

  test("vol60 é o desvio-padrão amostral de 60 retornos e respeita a borda", () => {
    const closes = [100];
    for (let k = 1; k <= 60; k++) closes.push(closes[k - 1]! * (1 + (k % 2 === 1 ? 0.01 : -0.01)));
    expect(computeVol60(closes, 59)).toBeNull();
    expect(computeVol60(closes, 60)).toBeCloseTo(0.01 * Math.sqrt(60 / 59), 12);
    expect(computeVol60(Array(61).fill(100), 60)).toBeNull();
  });
});

describe("sinais pré-registrados", () => {
  test("Faber dá 1/6 a cada ETF acima da SMA200 e deixa o restante em TBILL", () => {
    const closes = {} as Record<L3Symbol, number[]>;
    for (const symbol of L3_SYMBOLS) closes[symbol] = Array(200).fill(100);
    closes.SPY[199] = 110;
    closes.QQQ[199] = 120;
    const signal = computeMonthlySignal(L3_FABER_CODE, closes, 199);
    expect(signal.weights.SPY).toBe(1 / 6);
    expect(signal.weights.QQQ).toBe(1 / 6);
    expect(signal.weights.IWM).toBe(0);
    expect(signal.weights.TBILL).toBeCloseTo(4 / 6, 12);
    expect(sumWeights(signal.weights)).toBeCloseTo(1, 12);
    expect(signal.assetSignals.SPY.aboveSma200).toBe(true);
    expect(signal.assetSignals.IWM.aboveSma200).toBe(false);
  });

  test("Inverso da Oscilação pondera somente elegíveis pelo inverso da vol60", () => {
    const closes = {} as Record<L3Symbol, number[]>;
    for (const symbol of L3_SYMBOLS) closes[symbol] = Array(200).fill(100);
    for (const [symbol, rate] of [["SPY", 0.01], ["QQQ", 0.02]] as const) {
      const series = Array(139).fill(90);
      let price = 100;
      series.push(price);
      for (let k = 1; k <= 60; k++) {
        price *= 1 + (k % 2 === 1 ? rate : -rate);
        series.push(price);
      }
      closes[symbol] = series;
    }
    const signal = computeMonthlySignal(L3_INVVOL_CODE, closes, 199);
    expect(signal.assetSignals.SPY.aboveSma200).toBe(true);
    expect(signal.assetSignals.QQQ.aboveSma200).toBe(true);
    expect(signal.weights.SPY).toBeCloseTo(2 / 3, 10);
    expect(signal.weights.QQQ).toBeCloseTo(1 / 3, 10);
    expect(signal.weights.TBILL).toBeCloseTo(0, 12);
    expect(sumWeights(signal.weights)).toBeCloseTo(1, 12);
  });

  test("Inverso da Oscilação fica 100% em TBILL quando nenhum ativo está acima da SMA200", () => {
    const closes = {} as Record<L3Symbol, number[]>;
    for (const symbol of L3_SYMBOLS) closes[symbol] = Array(200).fill(100);
    const signal = computeMonthlySignal(L3_INVVOL_CODE, closes, 199);
    for (const symbol of L3_SYMBOLS) expect(signal.weights[symbol]).toBe(0);
    expect(signal.weights.TBILL).toBe(1);
  });
});

describe("simulação mensal", () => {
  test("executa no 1º pregão do mês com sinal do fechamento anterior e sem vazamento futuro", () => {
    const input = simulationInput();
    input.barsBySymbol.SPY[input.signalDay] = { day: input.signalDay, open: 100, close: 110 };
    input.barsBySymbol.SPY[input.execDay] = { day: input.execDay, open: 80, close: 120 };
    const result = simulateMonthlyPortfolio(input);
    const first = result.rebalances[0]!;
    expect(first.signalDate).toBe(input.signalDay);
    expect(first.execDate).toBe(input.execDay);
    expect(first.monthKey).toBe(input.execDay.slice(0, 7));
    expect(first.weights.SPY).toBe(1 / 6);
    expect(first.assetSignals.SPY.close).toBe(110);

    const changedFuture = simulateMonthlyPortfolio({
      ...input,
      barsBySymbol: {
        ...input.barsBySymbol,
        SPY: { ...input.barsBySymbol.SPY, [input.execDay]: { day: input.execDay, open: 80, close: 5000 } },
      },
    });
    expect(changedFuture.rebalances[0]!.weights).toEqual(first.weights);
    expect(changedFuture.rebalances[0]!.assetSignals).toEqual(first.assetSignals);

    const allocation = 100 / 6;
    const sideCost = L3_COSTS_RT.base.SPY / 2;
    const expectedNav = 100 - allocation * (1 + sideCost) + (allocation / 80) * 120;
    expect(result.daily[0]!.nav).toBeCloseTo(expectedNav, 10);
    expect(first.turnoverPct).toBeCloseTo((allocation / 2 / 100) * 100, 10);
  });

  test("custo estressado reduz o NAV em relação ao custo base", () => {
    const input = simulationInput();
    for (const symbol of L3_SYMBOLS) {
      input.barsBySymbol[symbol][input.signalDay] = { day: input.signalDay, open: 100, close: 110 };
    }
    const base = simulateMonthlyPortfolio(input);
    const stress = simulateMonthlyPortfolio({ ...input, scenario: "stress" });
    expect(base.daily.length).toBeGreaterThan(0);
    expect(stress.daily[0]!.nav).toBeLessThan(base.daily[0]!.nav);
    expect(base.rebalances[0]!.execDate).toBe(input.execDay);
    expect(base.monthly[0]!.asOfDate).toBe(base.daily.findLast((point) => point.day.slice(0, 7) === input.execDay.slice(0, 7))!.day);
    expect(base.metrics.monthsObserved).toBe(base.monthly.length);
    expect(base.nextSignalPreview).not.toBeNull();
  });

  test("o calendário comum exclui dias sem preços válidos dos seis ETFs", () => {
    const input = simulationInput();
    delete input.barsBySymbol.TLT[input.execDay];
    const result = simulateMonthlyPortfolio(input);
    expect(result.calendar).not.toContain(input.execDay);
    expect(result.rebalances[0]!.execDay).toBeUndefined();
    expect(result.rebalances[0]!.execDate).not.toBe(input.execDay);
  });
});

describe("combinação 70/30", () => {
  test("controle wCore = 1 sem episódios reproduz o núcleo isolado com erro < 1e-10", () => {
    const input = simulationInput();
    input.barsBySymbol.SPY[input.signalDay] = { day: input.signalDay, open: 100, close: 110 };
    input.irxByDay = { [input.calendar[0]!]: 5 };
    const core = simulateMonthlyPortfolio(input);
    const combined = simulateCombined7030({ ...input, tacticalEpisodes: [], wCore: 1 });
    expect(combined.daily).toHaveLength(core.daily.length);
    for (let i = 0; i < core.daily.length; i++) {
      expect(Math.abs(combined.daily[i]!.nav - core.daily[i]!.nav)).toBeLessThan(1e-10);
      expect(combined.daily[i]!.day).toBe(core.daily[i]!.day);
    }
  });

  test("carteira 70/30 executa episódio tático e rende o caixa por ^IRX", () => {
    const input = simulationInput();
    const nextDay = input.calendar[input.startIndex + 1]!;
    input.barsBySymbol.SPY[input.execDay] = { day: input.execDay, open: 100, close: 110 };
    input.barsBySymbol.SPY[nextDay] = { day: nextDay, open: 120, close: 120 };
    const episodes: L3TacticalEpisode[] = [{ setup: "L2_03_BB2", symbol: "SPY", entryDay: input.execDay, exitDay: nextDay }];
    const withoutYield = simulateCombined7030({ ...input, tacticalEpisodes: episodes });
    const withYield = simulateCombined7030({
      ...input,
      irxByDay: { [input.calendar[0]!]: 12 },
      tacticalEpisodes: episodes,
    });
    const sideCost = L3_COSTS_RT.base.SPY / 2;
    expect(withoutYield.daily[0]!.coreNav).toBeCloseTo(70, 10);
    expect(withoutYield.daily[0]!.tacticalNav).toBeCloseTo(25 + 5 * (1 - sideCost) * 1.1, 10);
    expect(withoutYield.daily[0]!.nav).toBeCloseTo(95 + 5 * (1 - sideCost) * 1.1, 10);
    expect(withoutYield.daily[1]!.tacticalNav).toBeGreaterThan(30);
    expect(withYield.metrics.finalNav).toBeGreaterThan(withoutYield.metrics.finalNav);
    expect(withYield.daily[1]!.coreNav).toBeGreaterThan(withoutYield.daily[1]!.coreNav);
  });

  test("L2_03_BB2 tem prioridade sobre NS3 no mesmo ativo e dia", () => {
    const input = simulationInput();
    const episodes: L3TacticalEpisode[] = [
      { setup: "NS3", symbol: "SPY", entryDay: input.execDay, exitDay: null },
      { setup: "L2_03_BB2", symbol: "SPY", entryDay: input.execDay, exitDay: null },
    ];
    const result = simulateCombined7030({ ...input, tacticalEpisodes: episodes });
    const expectedShares = 5 * (1 - L3_COSTS_RT.base.SPY / 2) / 100;
    expect(result.daily[0]!.tacticalNav).toBeCloseTo(25 + expectedShares * 100, 10);
  });
});
