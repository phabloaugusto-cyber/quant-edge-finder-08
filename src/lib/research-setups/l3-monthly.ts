// Lote 3 — alocações mensais pré-registradas nos seis ETFs dos EUA, com caixa em ^IRX.
// Módulo puro e determinístico: não acessa banco, rede ou relógio e não altera os Motores 1.0/2.0.

export const L3_SYMBOLS = ["SPY", "QQQ", "IWM", "DIA", "GLD", "TLT"] as const;
export const L3_FABER_CODE = "L3_01_FABER_SMA200";
export const L3_INVVOL_CODE = "L3_04_INVVOL_TREND";
export const L3_PREREG_SHA256 = "15907cb134cf7de25889af8ff297c7afe34be99b202bcff7cbf8d48d36418cee";

export type L3Symbol = (typeof L3_SYMBOLS)[number];
export type L3StrategyCode = typeof L3_FABER_CODE | typeof L3_INVVOL_CODE;
export type L3CostScenario = "base" | "stress";
export type L3Bar = { day: string; open: number; close: number };
export type L3AssetSignal = {
  symbol: L3Symbol;
  close: number;
  sma200: number | null;
  aboveSma200: boolean;
  vol60: number | null;
  weight: number;
};
export type L3Weights = Record<L3Symbol, number> & { TBILL: number };
export type L3TacticalEpisode = {
  setup: "L2_03_BB2" | "NS3";
  symbol: L3Symbol;
  entryDay: string;
  exitDay: string | null;
};

export const L3_COSTS_RT: Record<L3CostScenario, Record<L3Symbol, number>> = {
  base: { SPY: 1.948e-4, QQQ: 2.363e-4, IWM: 3e-4, DIA: 3e-4, GLD: 3e-4, TLT: 3e-4 },
  stress: { SPY: 10.454e-4, QQQ: 13.449e-4, IWM: 15e-4, DIA: 15e-4, GLD: 15e-4, TLT: 15e-4 },
};

export type L3MonthlySignal = {
  weights: L3Weights;
  assetSignals: Record<L3Symbol, L3AssetSignal>;
};

export type L3MonthlyRebalance = L3MonthlySignal & {
  monthKey: string;
  signalDate: string;
  execDate: string;
  navOpen: number;
  turnoverPct: number;
};

export type L3DailyPoint = { day: string; nav: number; tbshare: number; traded: number };
export type L3TbillDailyPoint = { day: string; nav: number };
export type L3MonthlyResult = {
  monthKey: string;
  navClose: number;
  tbillNavClose: number;
  monthReturnPct: number;
  tbillReturnPct: number;
  asOfDate: string;
};
export type L3CoreMetrics = {
  totalReturnPct: number;
  currentMonthReturnPct: number;
  maxDrawdownPct: number;
  tbillTotalReturnPct: number;
  excessOverTbillPct: number;
  monthsObserved: number;
  finalNav: number;
  tbillFinalNav: number;
  asOfDate: string | null;
};
export type L3MonthlySimulation = {
  calendar: string[];
  cashFactors: number[];
  rebalances: L3MonthlyRebalance[];
  daily: L3DailyPoint[];
  tbillDaily: L3TbillDailyPoint[];
  monthly: L3MonthlyResult[];
  nextSignalPreview: L3MonthlySignal | null;
  metrics: L3CoreMetrics;
};

export type L3CombinedDailyPoint = {
  day: string;
  nav: number;
  coreNav: number;
  tacticalNav: number;
  traded: number;
};
export type L3CombinedMetrics = {
  totalReturnPct: number;
  maxDrawdownPct: number;
  finalNav: number;
  asOfDate: string | null;
};
export type L3CombinedSimulation = {
  calendar: string[];
  cashFactors: number[];
  rebalances: L3MonthlyRebalance[];
  daily: L3CombinedDailyPoint[];
  nextSignalPreview: L3MonthlySignal | null;
  metrics: L3CombinedMetrics;
};

type L3MonthlyInput = {
  strategy: L3StrategyCode;
  calendar: string[];
  barsBySymbol: Record<L3Symbol, Record<string, L3Bar>>;
  irxByDay: Record<string, number>;
  scenario: L3CostScenario;
  startDay?: string;
};

type L3CombinedInput = Omit<L3MonthlyInput, "scenario"> & {
  tacticalEpisodes: L3TacticalEpisode[];
  scenario: L3CostScenario;
  wCore?: number;
  maxTacticalSlots?: number;
};

type CoreAccount = { units: Record<L3Symbol, number>; cash: number };
type ActiveTactical = { episode: L3TacticalEpisode; shares: number };
type TacticalPositions = Partial<Record<L3Symbol, ActiveTactical>>;
type PendingSignal = L3MonthlySignal & { signalDate: string };
type PreparedInput = {
  calendar: string[];
  opens: Record<L3Symbol, number[]>;
  closes: Record<L3Symbol, number[]>;
  cashFactors: number[];
  startIndex: number;
};

function zeroWeights(): L3Weights {
  return { SPY: 0, QQQ: 0, IWM: 0, DIA: 0, GLD: 0, TLT: 0, TBILL: 0 };
}

function emptySeries(): Record<L3Symbol, number[]> {
  return { SPY: [], QQQ: [], IWM: [], DIA: [], GLD: [], TLT: [] };
}

function emptyUnits(): Record<L3Symbol, number> {
  return { SPY: 0, QQQ: 0, IWM: 0, DIA: 0, GLD: 0, TLT: 0 };
}

function opensAt(opens: Record<L3Symbol, number[]>, idx: number): Record<L3Symbol, number> {
  const out = emptyUnits();
  for (const symbol of L3_SYMBOLS) out[symbol] = opens[symbol][idx]!;
  return out;
}

function pendingAt(
  strategy: L3StrategyCode,
  closes: Record<L3Symbol, number[]>,
  idx: number,
  signalDate: string,
): PendingSignal {
  return { ...computeMonthlySignal(strategy, closes, idx), signalDate };
}

/** Fator diário do caixa a partir da taxa anualizada conhecida no pregão anterior. */
export function dailyCashFactor(prevIrxPct: number): number {
  return Math.pow(1 + prevIrxPct / 100, 1 / 252);
}

/** Carry-forward: o fator do dia i usa a última taxa conhecida até i − 1, inclusive. */
export function buildCashFactors(calendar: string[], irxByDay: Record<string, number>): number[] {
  const factors: number[] = [];
  let lastIrx = 0;
  for (let i = 0; i < calendar.length; i++) {
    if (i === 0) {
      factors.push(1);
      continue;
    }
    const previousDay = calendar[i - 1]!;
    const observed = irxByDay[previousDay];
    if (observed !== undefined) lastIrx = observed;
    factors.push(dailyCashFactor(lastIrx));
  }
  return factors;
}

export function computeSma200(closes: number[], idx: number): number | null {
  if (idx < 199 || idx >= closes.length) return null;
  let sum = 0;
  for (let k = idx - 199; k <= idx; k++) sum += closes[k]!;
  return sum / 200;
}

export function computeVol60(closes: number[], idx: number): number | null {
  if (idx < 60 || idx >= closes.length) return null;
  const returns: number[] = [];
  let sum = 0;
  for (let k = idx - 59; k <= idx; k++) {
    const value = closes[k]! / closes[k - 1]! - 1;
    returns.push(value);
    sum += value;
  }
  const mean = sum / 60;
  let squared = 0;
  for (const value of returns) squared += (value - mean) ** 2;
  const volatility = Math.sqrt(squared / 59);
  return volatility > 0 && Number.isFinite(volatility) ? volatility : null;
}

export function computeMonthlySignal(
  strategy: L3StrategyCode,
  closesBySymbol: Record<L3Symbol, number[]>,
  idx: number,
): L3MonthlySignal {
  const weights = zeroWeights();
  const assetSignals = {} as Record<L3Symbol, L3AssetSignal>;

  for (const symbol of L3_SYMBOLS) {
    const closes = closesBySymbol[symbol];
    const close = closes[idx]!;
    const sma200 = computeSma200(closes, idx);
    const vol60 = computeVol60(closes, idx);
    assetSignals[symbol] = {
      symbol,
      close,
      sma200,
      aboveSma200: sma200 !== null && close > sma200,
      vol60,
      weight: 0,
    };
  }

  if (strategy === L3_FABER_CODE) {
    for (const symbol of L3_SYMBOLS) {
      if (!assetSignals[symbol].aboveSma200) continue;
      weights[symbol] = 1 / 6;
      assetSignals[symbol].weight = weights[symbol];
    }
    weights.TBILL = 1 - L3_SYMBOLS.reduce((sum, symbol) => sum + weights[symbol], 0);
    return { weights, assetSignals };
  }

  const inverseVolatility = emptyUnits();
  let inverseVolatilitySum = 0;
  for (const symbol of L3_SYMBOLS) {
    const signal = assetSignals[symbol];
    if (!signal.aboveSma200 || signal.vol60 === null || signal.vol60 <= 0) continue;
    inverseVolatility[symbol] = 1 / signal.vol60;
    inverseVolatilitySum += inverseVolatility[symbol];
  }
  if (inverseVolatilitySum > 0) {
    for (const symbol of L3_SYMBOLS) {
      if (inverseVolatility[symbol] <= 0) continue;
      weights[symbol] = inverseVolatility[symbol] / inverseVolatilitySum;
      assetSignals[symbol].weight = weights[symbol];
    }
    weights.TBILL = 1 - L3_SYMBOLS.reduce((sum, symbol) => sum + weights[symbol], 0);
  } else {
    weights.TBILL = 1;
  }
  return { weights, assetSignals };
}

function validBar(bar: L3Bar | undefined): bar is L3Bar {
  return !!bar && Number.isFinite(bar.open) && bar.open > 0 && Number.isFinite(bar.close) && bar.close > 0;
}

function automaticStartIndex(calendar: string[]): number {
  for (let i = 1; i < calendar.length; i++) {
    if (calendar[i]!.slice(0, 7) !== calendar[i - 1]!.slice(0, 7) && i - 1 >= 199) return i;
  }
  return -1;
}

function prepareInput(input: L3MonthlyInput): PreparedInput {
  const calendar = [...new Set(input.calendar)]
    .sort()
    .filter((day) => L3_SYMBOLS.every((symbol) => validBar(input.barsBySymbol[symbol][day])));
  const opens = emptySeries();
  const closes = emptySeries();
  for (const day of calendar) {
    for (const symbol of L3_SYMBOLS) {
      const bar = input.barsBySymbol[symbol][day]!;
      opens[symbol].push(bar.open);
      closes[symbol].push(bar.close);
    }
  }
  const startIndex = input.startDay === undefined
    ? automaticStartIndex(calendar)
    : calendar.findIndex((day) => day >= input.startDay!);
  return { calendar, opens, closes, cashFactors: buildCashFactors(calendar, input.irxByDay), startIndex };
}

function coreEquityAtOpen(account: CoreAccount, opens: Record<L3Symbol, number>): number {
  return account.cash + L3_SYMBOLS.reduce((sum, symbol) => sum + account.units[symbol] * opens[symbol], 0);
}

function tacticalEquityAtOpen(
  cash: number,
  positions: TacticalPositions,
  opens: Record<L3Symbol, number>,
): number {
  return cash + L3_SYMBOLS.reduce((sum, symbol) => sum + (positions[symbol]?.shares ?? 0) * opens[symbol], 0);
}

/** Vende antes de comprar; compras são escaladas se o caixa líquido não cobrir os alvos e seus custos. */
function rebalanceCore(
  account: CoreAccount,
  weights: L3Weights,
  opens: Record<L3Symbol, number>,
  navOpen: number,
  scenario: L3CostScenario,
): number {
  const current = emptyUnits();
  const target = emptyUnits();
  for (const symbol of L3_SYMBOLS) {
    current[symbol] = account.units[symbol] * opens[symbol];
    target[symbol] = navOpen * weights[symbol];
  }

  let traded = 0;
  for (const symbol of L3_SYMBOLS) {
    if (current[symbol] <= target[symbol]) continue;
    const amount = current[symbol] - target[symbol];
    account.units[symbol] -= amount / opens[symbol];
    account.cash += amount * (1 - L3_COSTS_RT[scenario][symbol] / 2);
    traded += amount;
  }

  const purchases = emptyUnits();
  let needed = 0;
  for (const symbol of L3_SYMBOLS) {
    if (target[symbol] <= current[symbol]) continue;
    purchases[symbol] = target[symbol] - current[symbol];
    needed += purchases[symbol] * (1 + L3_COSTS_RT[scenario][symbol] / 2);
  }
  const scale = needed > 0 ? Math.min(1, account.cash / needed) : 1;
  for (const symbol of L3_SYMBOLS) {
    if (purchases[symbol] <= 0) continue;
    const amount = purchases[symbol] * scale;
    account.units[symbol] += amount / opens[symbol];
    account.cash -= amount * (1 + L3_COSTS_RT[scenario][symbol] / 2);
    traded += amount;
  }
  return traded;
}

function monthlyResults(daily: L3DailyPoint[], tbillDaily: L3TbillDailyPoint[]): L3MonthlyResult[] {
  const months: L3MonthlyResult[] = [];
  let previousNav = 100;
  let previousTbillNav = 100;
  let first = 0;
  while (first < daily.length) {
    const monthKey = daily[first]!.day.slice(0, 7);
    let last = first;
    while (last + 1 < daily.length && daily[last + 1]!.day.slice(0, 7) === monthKey) last++;
    const point = daily[last]!;
    const tbillPoint = tbillDaily[last]!;
    months.push({
      monthKey,
      navClose: point.nav,
      tbillNavClose: tbillPoint.nav,
      monthReturnPct: (point.nav / previousNav - 1) * 100,
      tbillReturnPct: (tbillPoint.nav / previousTbillNav - 1) * 100,
      asOfDate: point.day,
    });
    previousNav = point.nav;
    previousTbillNav = tbillPoint.nav;
    first = last + 1;
  }
  return months;
}

function maxDrawdownPct(values: { nav: number }[]): number {
  let peak = 100;
  let maxDrawdown = 0;
  for (const point of values) {
    peak = Math.max(peak, point.nav);
    maxDrawdown = Math.min(maxDrawdown, (point.nav / peak - 1) * 100);
  }
  return maxDrawdown;
}

function latestSignal(input: L3MonthlyInput, prepared: PreparedInput): L3MonthlySignal | null {
  if (prepared.calendar.length === 0) return null;
  return computeMonthlySignal(input.strategy, prepared.closes, prepared.calendar.length - 1);
}

export function simulateMonthlyPortfolio(input: L3MonthlyInput): L3MonthlySimulation {
  const prepared = prepareInput(input);
  const { calendar, opens, closes, cashFactors, startIndex } = prepared;
  const account: CoreAccount = { units: emptyUnits(), cash: 100 };
  const rebalances: L3MonthlyRebalance[] = [];
  const daily: L3DailyPoint[] = [];
  const tbillDaily: L3TbillDailyPoint[] = [];
  let tbillNav = 100;
  let pending: PendingSignal | null = startIndex > 0
    ? pendingAt(input.strategy, closes, startIndex - 1, calendar[startIndex - 1]!)
    : null;

  if (startIndex >= 0 && startIndex < calendar.length) {
    for (let i = startIndex, k = 0; i < calendar.length; i++, k++) {
      const day = calendar[i]!;
      const dayOpens = opensAt(opens, i);
      if (k > 0) {
        account.cash *= cashFactors[i]!;
        tbillNav *= cashFactors[i]!;
      }
      const navOpen = coreEquityAtOpen(account, dayOpens);
      let traded = 0;
      if (pending !== null) {
        traded = rebalanceCore(account, pending.weights, dayOpens, navOpen, input.scenario);
        rebalances.push({
          monthKey: day.slice(0, 7),
          signalDate: pending.signalDate,
          execDate: day,
          weights: pending.weights,
          assetSignals: pending.assetSignals,
          navOpen,
          turnoverPct: navOpen > 0 ? (traded / 2 / navOpen) * 100 : 0,
        });
        pending = null;
      }
      const navClose = account.cash + L3_SYMBOLS.reduce(
        (sum, symbol) => sum + account.units[symbol] * closes[symbol][i]!,
        0,
      );
      daily.push({ day, nav: navClose, tbshare: navClose !== 0 ? account.cash / navClose : 0, traded });
      tbillDaily.push({ day, nav: tbillNav });

      if (i + 1 < calendar.length && calendar[i + 1]!.slice(0, 7) !== day.slice(0, 7)) {
        pending = pendingAt(input.strategy, closes, i, day);
      }
    }
  }

  const monthly = monthlyResults(daily, tbillDaily);
  const finalNav = daily[daily.length - 1]?.nav ?? 100;
  const tbillFinalNav = tbillDaily[tbillDaily.length - 1]?.nav ?? 100;
  const totalReturnPct = (finalNav / 100 - 1) * 100;
  const tbillTotalReturnPct = (tbillFinalNav / 100 - 1) * 100;
  return {
    calendar,
    cashFactors,
    rebalances,
    daily,
    tbillDaily,
    monthly,
    nextSignalPreview: latestSignal(input, prepared),
    metrics: {
      totalReturnPct,
      currentMonthReturnPct: monthly[monthly.length - 1]?.monthReturnPct ?? 0,
      maxDrawdownPct: maxDrawdownPct(daily),
      tbillTotalReturnPct,
      excessOverTbillPct: totalReturnPct - tbillTotalReturnPct,
      monthsObserved: monthly.length,
      finalNav,
      tbillFinalNav,
      asOfDate: daily[daily.length - 1]?.day ?? null,
    },
  };
}

/** Equaliza as subcontas no início do mês, vendendo posições e caixa proporcionalmente no excedente. */
function rebalanceSubaccounts(
  core: CoreAccount,
  tacticalCash: { value: number },
  positions: TacticalPositions,
  opens: Record<L3Symbol, number>,
  wCore: number,
  scenario: L3CostScenario,
): number {
  const coreEquity = coreEquityAtOpen(core, opens);
  const tacticalEquity = tacticalEquityAtOpen(tacticalCash.value, positions, opens);
  const totalEquity = coreEquity + tacticalEquity;
  const coreTarget = totalEquity * wCore;
  const tacticalTarget = totalEquity * (1 - wCore);
  const coreExcess = coreEquity - coreTarget;
  const tacticalExcess = tacticalEquity - tacticalTarget;
  let traded = 0;

  if (coreExcess > 0 && coreEquity > 0) {
    const fraction = coreExcess / coreEquity;
    const cashPart = core.cash * fraction;
    let netSales = 0;
    for (const symbol of L3_SYMBOLS) {
      const amount = core.units[symbol] * opens[symbol] * fraction;
      if (amount <= 0) continue;
      core.units[symbol] -= amount / opens[symbol];
      const net = amount * (1 - L3_COSTS_RT[scenario][symbol] / 2);
      core.cash += net;
      netSales += net;
      traded += amount;
    }
    core.cash -= cashPart + netSales;
    tacticalCash.value += cashPart + netSales;
  } else if (tacticalExcess > 0 && tacticalEquity > 0) {
    const fraction = tacticalExcess / tacticalEquity;
    const cashPart = tacticalCash.value * fraction;
    let netSales = 0;
    for (const symbol of L3_SYMBOLS) {
      const position = positions[symbol];
      if (!position) continue;
      const amount = position.shares * opens[symbol] * fraction;
      if (amount <= 0) continue;
      position.shares -= amount / opens[symbol];
      const net = amount * (1 - L3_COSTS_RT[scenario][symbol] / 2);
      tacticalCash.value += net;
      netSales += net;
      traded += amount;
    }
    tacticalCash.value -= cashPart + netSales;
    core.cash += cashPart + netSales;
  }
  return traded;
}

export function simulateCombined7030(input: L3CombinedInput): L3CombinedSimulation {
  const prepared = prepareInput(input);
  const { calendar, opens, closes, cashFactors, startIndex } = prepared;
  const wCore = input.wCore ?? 0.7;
  const maxTacticalSlots = input.maxTacticalSlots ?? 6;
  const core: CoreAccount = { units: emptyUnits(), cash: 100 * wCore };
  const tacticalCash = { value: 100 * (1 - wCore) };
  const positions: TacticalPositions = {};
  const rebalances: L3MonthlyRebalance[] = [];
  const daily: L3CombinedDailyPoint[] = [];
  let pending: PendingSignal | null = startIndex > 0
    ? pendingAt(input.strategy, closes, startIndex - 1, calendar[startIndex - 1]!)
    : null;

  if (startIndex >= 0 && startIndex < calendar.length) {
    for (let i = startIndex, k = 0; i < calendar.length; i++, k++) {
      const day = calendar[i]!;
      const dayOpens = opensAt(opens, i);
      if (k > 0) {
        core.cash *= cashFactors[i]!;
        tacticalCash.value *= cashFactors[i]!;
      }
      let traded = 0;

      // 1) Saídas táticas na abertura.
      for (const symbol of L3_SYMBOLS) {
        const position = positions[symbol];
        if (!position || position.episode.exitDay !== day) continue;
        tacticalCash.value += position.shares * dayOpens[symbol] * (1 - L3_COSTS_RT[input.scenario][symbol] / 2);
        delete positions[symbol];
      }

      // 2) Transferência mensal entre subcontas, antes dos novos rebalanceamentos e entradas.
      if (k > 0 && calendar[i - 1]!.slice(0, 7) !== day.slice(0, 7)) {
        traded += rebalanceSubaccounts(core, tacticalCash, positions, dayOpens, wCore, input.scenario);
      }

      // 3) Rebalanceamento do núcleo na abertura.
      const coreNavOpen = coreEquityAtOpen(core, dayOpens);
      if (pending !== null) {
        traded += rebalanceCore(core, pending.weights, dayOpens, coreNavOpen, input.scenario);
        rebalances.push({
          monthKey: day.slice(0, 7),
          signalDate: pending.signalDate,
          execDate: day,
          weights: pending.weights,
          assetSignals: pending.assetSignals,
          navOpen: coreNavOpen,
          turnoverPct: coreNavOpen > 0 ? (traded / 2 / coreNavOpen) * 100 : 0,
        });
        pending = null;
      }

      // 4) Entradas táticas: símbolo na ordem fixa e L2_03_BB2 antes de NS3 no mesmo ativo.
      const tacticalNavOpen = tacticalEquityAtOpen(tacticalCash.value, positions, dayOpens);
      const symbolOrder = new Map<L3Symbol, number>(L3_SYMBOLS.map((symbol, index) => [symbol, index]));
      const candidates = input.tacticalEpisodes
        .map((episode, index) => ({ episode, index }))
        .filter(({ episode }) => episode.entryDay === day)
        .sort((a, b) =>
          (symbolOrder.get(a.episode.symbol)! - symbolOrder.get(b.episode.symbol)!)
          || (a.episode.setup === b.episode.setup ? 0 : a.episode.setup === "L2_03_BB2" ? -1 : 1)
          || a.index - b.index
        );
      for (const { episode } of candidates) {
        const activeCount = L3_SYMBOLS.reduce((count, symbol) => count + (positions[symbol] ? 1 : 0), 0);
        if (positions[episode.symbol] || activeCount >= maxTacticalSlots || maxTacticalSlots <= 0) continue;
        const allocation = Math.min(tacticalNavOpen / maxTacticalSlots, tacticalCash.value);
        if (allocation <= 0) continue;
        const shares = (allocation * (1 - L3_COSTS_RT[input.scenario][episode.symbol] / 2)) / dayOpens[episode.symbol];
        positions[episode.symbol] = { episode, shares };
        tacticalCash.value -= allocation;
      }

      // 5) Marcação a mercado no fechamento.
      const coreNav = core.cash + L3_SYMBOLS.reduce(
        (sum, symbol) => sum + core.units[symbol] * closes[symbol][i]!,
        0,
      );
      const tacticalNav = tacticalCash.value + L3_SYMBOLS.reduce(
        (sum, symbol) => sum + (positions[symbol]?.shares ?? 0) * closes[symbol][i]!,
        0,
      );
      daily.push({ day, nav: coreNav + tacticalNav, coreNav, tacticalNav, traded });

      if (i + 1 < calendar.length && calendar[i + 1]!.slice(0, 7) !== day.slice(0, 7)) {
        pending = pendingAt(input.strategy, closes, i, day);
      }
    }
  }

  const finalNav = daily[daily.length - 1]?.nav ?? 100;
  return {
    calendar,
    cashFactors,
    rebalances,
    daily,
    nextSignalPreview: latestSignal(input, prepared),
    metrics: {
      totalReturnPct: (finalNav / 100 - 1) * 100,
      maxDrawdownPct: maxDrawdownPct(daily),
      finalNav,
      asOfDate: daily[daily.length - 1]?.day ?? null,
    },
  };
}
