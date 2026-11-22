import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { B3_COST_RATE } from "@/lib/simulation-policy";
import type {
  DiagnosticGroup,
  DiagnosticMetrics,
  DiagnosticSection,
  DiscriminationReport,
  EvidenceLabel,
  IntradayPatternMetrics,
  IntradayPatternSection,
  IntradayTimeframeStudy,
  ReplicationLabel,
  ScoreRelationship,
} from "@/lib/discrimination.types";

const RUN_ID = "4623b899-01e0-477e-9d52-f0c0898c19ae";
const MIN_INTERPRETABLE_N = 30;
const RESEARCH_LOOKBACK_BARS = 20;
const RESEARCH_REGISTERED_AT = "2026-09-18T01:31:00.000Z";
const INTRADAY_COST_PCT = B3_COST_RATE * 100;
const CAPITAL_PER_OCCURRENCE = 100;

type JsonObject = Record<string, unknown>;
type Split = "development" | "oos";

interface SourceRow {
  id: string;
  backtest_run_id: string | null;
  asset_id: string;
  setup_id: string | null;
  decision_status: string;
  direction: string;
  timeframe: string;
  regime: string | null;
  opportunity_score: number | string | null;
  protection_score: number | string | null;
  generated_at: string;
  signal_candle_at: string | null;
  decision_created_at: string | null;
  observation_started_at: string | null;
  exit_ts: string | null;
  entry_price: number | string;
  exit_price: number | string | null;
  result_r: number | string | null;
  mfe_r: number | string | null;
  mae_r: number | string | null;
  episode_role: string;
  status: string;
  details: unknown;
}

interface Observation extends SourceRow {
  symbol: string;
  setup: string;
  split: Split;
  opportunityReturn: number | null;
  assetReturn: number | null;
  incrementalAsset: number | null;
  bovaReturn: number | null;
  incrementalBova: number | null;
  snapshot: JsonObject;
  divergence: number | null;
  relativeStrength20: number | null;
}

interface CandlePoint { ts: string; close: number | string }

const num = (value: unknown): number | null => {
  const parsed = Number(value);
  return value === null || value === undefined || !Number.isFinite(parsed) ? null : parsed;
};

const mean = (values: number[]) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;

function correlation(xs: (number | null)[], ys: (number | null)[]) {
  const pairs = xs.map((x, index) => [x, ys[index]] as const).filter((pair): pair is readonly [number, number] => pair[0] !== null && pair[1] !== null);
  if (pairs.length < MIN_INTERPRETABLE_N) return null;
  const mx = mean(pairs.map(([x]) => x));
  const my = mean(pairs.map(([, y]) => y));
  if (mx === null || my === null) return null;
  const numerator = pairs.reduce((sum, [x, y]) => sum + (x - mx) * (y - my), 0);
  const dx = Math.sqrt(pairs.reduce((sum, [x]) => sum + (x - mx) ** 2, 0));
  const dy = Math.sqrt(pairs.reduce((sum, [, y]) => sum + (y - my) ** 2, 0));
  return dx && dy ? numerator / (dx * dy) : null;
}

function signedReturn(direction: string, from: number, to: number) {
  if (from <= 0) return null;
  return ((direction === "short" ? from - to : to - from) / from) * 100;
}

function confidenceInterval(values: number[]) {
  if (values.length < 2) return { low: null, high: null };
  const avg = mean(values);
  if (avg === null) return { low: null, high: null };
  const variance = values.reduce((sum, value) => sum + (value - avg) ** 2, 0) / (values.length - 1);
  const margin = 1.96 * Math.sqrt(variance / values.length);
  return { low: avg - margin, high: avg + margin };
}

function causalReturn(points: CandlePoint[], iso: string, lookbackBars: number) {
  const target = new Date(iso).getTime();
  let low = 0;
  let high = points.length - 1;
  let index = -1;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const point = points[mid];
    if (!point) break;
    if (new Date(point.ts).getTime() <= target) {
      index = mid;
      low = mid + 1;
    } else high = mid - 1;
  }
  if (index < lookbackBars) return null;
  const current = num(points[index]?.close);
  const prior = num(points[index - lookbackBars]?.close);
  return current !== null && prior !== null && prior > 0 ? ((current - prior) / prior) * 100 : null;
}

function metrics(rows: Observation[]): DiagnosticMetrics {
  const rs = rows.map((row) => num(row.result_r)).filter((value): value is number => value !== null);
  const opportunity = rows.map((row) => row.opportunityReturn).filter((value): value is number => value !== null);
  const asset = rows.map((row) => row.assetReturn).filter((value): value is number => value !== null);
  const incrementalAsset = rows.map((row) => row.incrementalAsset).filter((value): value is number => value !== null);
  const bova = rows.map((row) => row.bovaReturn).filter((value): value is number => value !== null);
  const incrementalBova = rows.map((row) => row.incrementalBova).filter((value): value is number => value !== null);
  const ci = confidenceInterval(incrementalAsset);
  const bovaCi = confidenceInterval(incrementalBova);
  return {
    n: rows.length,
    avgR: mean(rs),
    expectancy: mean(rs),
    winRate: rs.length ? (rs.filter((value) => value > 0).length / rs.length) * 100 : null,
    opportunityReturn: mean(opportunity),
    assetReturn: mean(asset),
    incrementalAsset: mean(incrementalAsset),
    bovaReturn: mean(bova),
    incrementalBova: mean(incrementalBova),
    mae: mean(rows.map((row) => num(row.mae_r)).filter((value): value is number => value !== null)),
    mfe: mean(rows.map((row) => num(row.mfe_r)).filter((value): value is number => value !== null)),
    benchmarkN: incrementalAsset.length,
    bovaN: incrementalBova.length,
    incrementalAssetCiLow: ci.low,
    incrementalAssetCiHigh: ci.high,
    incrementalBovaCiLow: bovaCi.low,
    incrementalBovaCiHigh: bovaCi.high,
    smallSample: rows.length < MIN_INTERPRETABLE_N,
  };
}

function excludesZero(metric: DiagnosticMetrics) {
  return metric.incrementalAssetCiLow !== null && metric.incrementalAssetCiHigh !== null &&
    (metric.incrementalAssetCiLow > 0 || metric.incrementalAssetCiHigh < 0);
}

function classify(groups: DiagnosticGroup[]): { classification: EvidenceLabel; replication: ReplicationLabel } {
  const eligible = groups.filter((group) => group.development.n >= MIN_INTERPRETABLE_N);
  if (!eligible.length) return { classification: "DADOS INSUFICIENTES", replication: "insuficiente no OOS" };
  const devSignal = eligible.find((group) => excludesZero(group.development));
  if (!devSignal) return { classification: "SEM EVIDÊNCIA CLARA", replication: "não replicado no OOS" };
  if (devSignal.oos.n < MIN_INTERPRETABLE_N) return { classification: "DADOS INSUFICIENTES", replication: "insuficiente no OOS" };
  const dev = devSignal.development.incrementalAsset ?? 0;
  const oos = devSignal.oos.incrementalAsset ?? 0;
  if (Math.sign(dev) !== Math.sign(oos) && excludesZero(devSignal.oos)) {
    return { classification: "EVIDÊNCIA EM SENTIDO OPOSTO", replication: "sinal contrário no OOS" };
  }
  if (Math.sign(dev) === Math.sign(oos) && excludesZero(devSignal.oos)) {
    return { classification: "EVIDÊNCIA PROMISSORA", replication: "replicado no OOS" };
  }
  if (Math.sign(dev) === Math.sign(oos)) return { classification: "EVIDÊNCIA FRACA", replication: "não replicado no OOS" };
  return { classification: "SEM EVIDÊNCIA CLARA", replication: "sinal contrário no OOS" };
}

function section(
  key: string,
  title: string,
  description: string,
  rows: Observation[],
  pick: (row: Observation) => string | null,
  minimumCombined = 1,
): DiagnosticSection {
  const keys = [...new Set(rows.map(pick).filter((value): value is string => Boolean(value)))].sort();
  const allGroups = keys.map((groupKey) => ({
    key: groupKey,
    development: metrics(rows.filter((row) => row.split === "development" && pick(row) === groupKey)),
    oos: metrics(rows.filter((row) => row.split === "oos" && pick(row) === groupKey)),
  }));
  const groups = allGroups.filter((group) => group.development.n + group.oos.n >= minimumCombined);
  return { key, title, description, ...classify(groups), groups, omittedSmallGroups: allGroups.length - groups.length };
}

function hypothesisSection(
  key: string,
  title: string,
  description: string,
  rows: Observation[],
  condition: (row: Observation) => boolean | null,
): DiagnosticSection {
  const groups: DiagnosticGroup[] = [
    {
      key: "Condição presente",
      development: metrics(rows.filter((row) => row.split === "development" && condition(row) === true)),
      oos: metrics(rows.filter((row) => row.split === "oos" && condition(row) === true)),
    },
    {
      key: "Condição ausente",
      development: metrics(rows.filter((row) => row.split === "development" && condition(row) === false)),
      oos: metrics(rows.filter((row) => row.split === "oos" && condition(row) === false)),
    },
  ];
  const present = groups[0];
  if (!present) return { key, title, description, classification: "DADOS INSUFICIENTES", replication: "insuficiente no OOS", groups };
  const verdict = classify([present]);
  return { key, title, description, ...verdict, groups };
}

function jsonObject(value: unknown): JsonObject {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : {};
}

function snapshotOf(row: SourceRow) {
  return jsonObject(jsonObject(row.details)["indicators_snapshot"]);
}

function band(value: unknown) {
  const n = num(value);
  if (n === null) return "Indisponível";
  if (n < 50) return "0–49";
  if (n < 60) return "50–59";
  if (n < 70) return "60–69";
  if (n < 80) return "70–79";
  if (n < 90) return "80–89";
  return "90–100";
}

function bucket(value: unknown, cuts: [number, string][], last: string) {
  const n = num(value);
  if (n === null) return "Indisponível";
  for (const [max, label] of cuts) if (n < max) return label;
  return last;
}

function extractDivergence(details: unknown) {
  const adverse = jsonObject(details)["adverse"];
  if (!Array.isArray(adverse)) return null;
  for (const item of adverse) {
    const row = jsonObject(item);
    if (row["label"] !== "Divergência entre modelos") continue;
    const match = String(row["detail"] ?? "").match(/([0-9]+(?:[.,][0-9]+)?)/);
    return match ? Number(match[1]?.replace(",", ".")) : null;
  }
  return 20;
}

function intradayPatternMetrics(rows: Observation[]): IntradayPatternMetrics {
  const results = rows.map((row) => num(row.result_r)).filter((value): value is number => value !== null);
  const returns = rows.map((row) => row.opportunityReturn).filter((value): value is number => value !== null);
  const ownReturns = rows.map((row) => row.assetReturn).filter((value): value is number => value !== null);
  const bovaReturns = rows.map((row) => row.bovaReturn).filter((value): value is number => value !== null);
  const grossProfit = returns.reduce((sum, value) => sum + CAPITAL_PER_OCCURRENCE * value / 100, 0);
  const estimatedCosts = rows.length * CAPITAL_PER_OCCURRENCE * INTRADAY_COST_PCT / 100;
  const netProfit = grossProfit - estimatedCosts;
  const ownAssetProfit = ownReturns.length === rows.length
    ? ownReturns.reduce((sum, value) => sum + CAPITAL_PER_OCCURRENCE * value / 100, 0)
    : null;
  const bovaProfit = bovaReturns.length === rows.length
    ? bovaReturns.reduce((sum, value) => sum + CAPITAL_PER_OCCURRENCE * value / 100, 0)
    : null;
  const assets = new Map<string, number>();
  for (const row of rows) assets.set(row.symbol, (assets.get(row.symbol) ?? 0) + 1);
  const dominant = [...assets.entries()].sort((a, b) => b[1] - a[1])[0] ?? null;
  const hasMinimum = rows.length >= MIN_INTERPRETABLE_N;
  const beatsOwn = ownAssetProfit !== null && netProfit > ownAssetProfit;
  const beatsBova = bovaProfit !== null && netProfit > bovaProfit;
  return {
    n: rows.length,
    wins: results.filter((value) => value > 0).length,
    losses: results.filter((value) => value <= 0).length,
    winRate: results.length ? results.filter((value) => value > 0).length / results.length * 100 : null,
    avgR: mean(results),
    grossProfit,
    estimatedCosts,
    netProfit,
    ownAssetProfit,
    bovaProfit,
    incrementalOwnAsset: ownAssetProfit === null ? null : netProfit - ownAssetProfit,
    incrementalBova: bovaProfit === null ? null : netProfit - bovaProfit,
    dominantAsset: dominant?.[0] ?? null,
    dominantAssetShare: dominant && rows.length ? dominant[1] / rows.length * 100 : null,
    smallSample: !hasMinimum,
    status: hasMinimum && netProfit > 0 && beatsOwn && beatsBova
      ? "CANDIDATO PARA ACOMPANHAMENTO FUTURO"
      : hasMinimum && netProfit <= 0 ? "SEM EVIDÊNCIA" : "DESCRITIVO",
  };
}

function intradayPatternSection(
  key: string,
  title: string,
  description: string,
  rows: Observation[],
  pick: (row: Observation) => string | null,
): IntradayPatternSection {
  const keys = [...new Set(rows.map(pick).filter((value): value is string => Boolean(value)))].sort();
  return {
    key,
    title,
    description,
    groups: keys.map((groupKey) => ({
      key: groupKey,
      metrics: intradayPatternMetrics(rows.filter((row) => pick(row) === groupKey)),
    })).sort((a, b) => b.metrics.n - a.metrics.n),
  };
}

async function paged<T>(queryFactory: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const output: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await queryFactory(from, from + 999);
    if (error) throw new Error(error.message);
    output.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return output;
}

async function candleSeries(assetId: string, timeframe: string, timestamps: string[]) {
  const unique = [...new Set(timestamps)];
  const chunks: string[][] = [];
  for (let index = 0; index < unique.length; index += 200) chunks.push(unique.slice(index, index + 200));
  const responses = await Promise.all(chunks.map((chunk) => supabaseAdmin
    .from("candles")
    .select("ts, close")
    .eq("asset_id", assetId)
    .eq("timeframe", timeframe as "15m" | "1h" | "1d")
    .in("ts", chunk)
    .order("ts", { ascending: true })));
  const points: CandlePoint[] = [];
  for (const response of responses) {
    if (response.error) throw new Error(response.error.message);
    points.push(...(response.data ?? []));
  }
  return points.sort((a, b) => new Date(a.ts).getTime() - new Date(b.ts).getTime());
}

async function completeCandleSeries(assetId: string, timeframe: string, through: string) {
  return paged<CandlePoint>((from, to) => supabaseAdmin
    .from("candles")
    .select("ts, close")
    .eq("asset_id", assetId)
    .eq("timeframe", timeframe as "15m" | "1h" | "1d")
    .lte("ts", through)
    .order("ts", { ascending: true })
    .range(from, to) as unknown as PromiseLike<{ data: CandlePoint[] | null; error: { message: string } | null }>);
}

function closeAt(points: CandlePoint[], iso: string | null) {
  if (!iso) return null;
  const target = new Date(iso).getTime();
  let low = 0;
  let high = points.length - 1;
  let found: CandlePoint | null = null;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const point = points[mid];
    if (!point) break;
    const time = new Date(point.ts).getTime();
    if (time <= target) {
      found = point;
      low = mid + 1;
    } else high = mid - 1;
  }
  return found ? num(found.close) : null;
}

export async function buildDiscriminationReport(): Promise<DiscriminationReport> {
  const { data: run, error: runError } = await supabaseAdmin
    .from("backtest_runs")
    .select("id, label, engine_version, period_start, period_end, oos_start")
    .eq("id", RUN_ID)
    .single();
  if (runError || !run || !run.oos_start) throw new Error("A execução histórica auditada não está disponível.");
  const oosStart = run.oos_start;

  const rawRows = await paged<SourceRow>((from, to) => supabaseAdmin
    .from("candidate_outcomes")
    .select("id, backtest_run_id, asset_id, setup_id, decision_status, direction, timeframe, regime, opportunity_score, protection_score, generated_at, signal_candle_at, decision_created_at, observation_started_at, exit_ts, entry_price, exit_price, result_r, mfe_r, mae_r, episode_role, status, details")
    .eq("backtest_run_id", RUN_ID)
    .order("generated_at", { ascending: true })
    .range(from, to) as unknown as PromiseLike<{ data: SourceRow[] | null; error: { message: string } | null }>);

  const primaryClosed = rawRows.filter((row) => row.episode_role === "primary" && row.status === "closed" && num(row.result_r) !== null);
  const assetIds = [...new Set(primaryClosed.map((row) => row.asset_id))];
  const setupIds = [...new Set(primaryClosed.map((row) => row.setup_id).filter((id): id is string => Boolean(id)))];
  const [{ data: assets }, { data: setups }] = await Promise.all([
    supabaseAdmin.from("assets").select("id, symbol").in("id", assetIds),
    setupIds.length ? supabaseAdmin.from("setups").select("id, code").in("id", setupIds) : Promise.resolve({ data: [], error: null }),
  ]);
  const assetMap = new Map((assets ?? []).map((asset) => [asset.id, asset.symbol]));
  const setupMap = new Map((setups ?? []).map((setup) => [setup.id, setup.code]));
  const bova = (assets ?? []).find((asset) => asset.symbol === "BOVA11") ?? null;
  const ibov = (assets ?? []).find((asset) => asset.symbol === "IBOV") ?? null;
  const series = new Map<string, CandlePoint[]>();
  const historySeries = new Map<string, CandlePoint[]>();
  const combinations = [...new Set(primaryClosed.map((row) => `${row.asset_id}|${row.timeframe}`))];
  await Promise.all(combinations.map(async (key) => {
    const [assetId, timeframe] = key.split("|");
    if (!assetId || !timeframe) return;
    const relevant = primaryClosed
      .filter((row) => row.asset_id === assetId && row.timeframe === timeframe)
      .flatMap((row) => row.exit_ts ? [row.generated_at, row.exit_ts] : [row.generated_at]);
    series.set(key, await candleSeries(assetId, timeframe, relevant));
    historySeries.set(key, await completeCandleSeries(assetId, timeframe, run.period_end));
  }));
  if (bova) {
    await Promise.all([...new Set(primaryClosed.map((row) => row.timeframe))].map(async (timeframe) => {
      const key = `${bova.id}|${timeframe}`;
      if (!series.has(key)) {
        const relevant = primaryClosed
          .filter((row) => row.timeframe === timeframe)
          .flatMap((row) => row.exit_ts ? [row.generated_at, row.exit_ts] : [row.generated_at]);
        series.set(key, await candleSeries(bova.id, timeframe, relevant));
      }
      if (!historySeries.has(key)) historySeries.set(key, await completeCandleSeries(bova.id, timeframe, run.period_end));
    }));
  }
  let ibovAvailable = false;
  if (ibov) {
    const { count } = await supabaseAdmin.from("candles").select("id", { count: "exact", head: true }).eq("asset_id", ibov.id);
    ibovAvailable = (count ?? 0) > 0;
  }

  const observations: Observation[] = primaryClosed.map((row) => {
    const entry = num(row.entry_price);
    const exit = num(row.exit_price);
    const opportunityReturn = entry !== null && exit !== null ? signedReturn(row.direction, entry, exit) : null;
    const own = series.get(`${row.asset_id}|${row.timeframe}`) ?? [];
    const ownStart = closeAt(own, row.generated_at);
    const ownEnd = closeAt(own, row.exit_ts);
    const assetReturn = ownStart !== null && ownEnd !== null ? signedReturn(row.direction, ownStart, ownEnd) : null;
    const bench = bova ? series.get(`${bova.id}|${row.timeframe}`) ?? [] : [];
    const bovaStart = closeAt(bench, row.generated_at);
    const bovaEnd = closeAt(bench, row.exit_ts);
    const bovaReturn = bovaStart !== null && bovaEnd !== null ? signedReturn(row.direction, bovaStart, bovaEnd) : null;
    const details = jsonObject(row.details);
    const ownMomentum = causalReturn(historySeries.get(`${row.asset_id}|${row.timeframe}`) ?? [], row.generated_at, RESEARCH_LOOKBACK_BARS);
    const bovaMomentum = bova ? causalReturn(historySeries.get(`${bova.id}|${row.timeframe}`) ?? [], row.generated_at, RESEARCH_LOOKBACK_BARS) : null;
    const directionalOwnMomentum = ownMomentum === null ? null : row.direction === "short" ? -ownMomentum : ownMomentum;
    const directionalBovaMomentum = bovaMomentum === null ? null : row.direction === "short" ? -bovaMomentum : bovaMomentum;
    return {
      ...row,
      symbol: assetMap.get(row.asset_id) ?? "Sem vínculo",
      setup: row.setup_id ? setupMap.get(row.setup_id) ?? "Sem vínculo" : "Sem setup",
      split: new Date(row.generated_at).getTime() >= new Date(oosStart).getTime() ? "oos" : "development",
      opportunityReturn,
      assetReturn,
      incrementalAsset: opportunityReturn !== null && assetReturn !== null ? opportunityReturn - assetReturn : null,
      bovaReturn,
      incrementalBova: opportunityReturn !== null && bovaReturn !== null ? opportunityReturn - bovaReturn : null,
      snapshot: snapshotOf(row),
      divergence: extractDivergence(details),
      relativeStrength20: directionalOwnMomentum !== null && directionalBovaMomentum !== null ? directionalOwnMomentum - directionalBovaMomentum : null,
    };
  });

  const factorSpecs: [string, string, string, (row: Observation) => string | null][] = [
    ["direction", "Direção", "Compra ou venda.", (row) => row.direction === "long" ? "Compra" : "Venda"],
    ["asset", "Ativo", "Cada ativo, sem escolher símbolos pelo resultado.", (row) => row.symbol],
    ["timeframe", "Timeframe", "Horizonte original da decisão.", (row) => row.timeframe],
    ["regime", "Regime", "Regime registrado no momento da decisão.", (row) => row.regime ?? "Indisponível"],
    ["setup", "Setup", "Setup registrado na oportunidade.", (row) => row.setup],
    ["opportunity", "Opportunity Score", "Bandas existentes do terminal.", (row) => band(row.opportunity_score)],
    ["protection", "Protection Score", "Mesmas bandas fixas usadas para o Opportunity Score.", (row) => band(row.protection_score)],
    ["adx", "ADX", "Faixas pré-especificadas: abaixo de 20, 20–24,99 e 25 ou mais.", (row) => bucket(row.snapshot["adx14"], [[20, "< 20"], [25, "20–24,99"]], "≥ 25")],
    ["rsi", "RSI", "Faixas técnicas naturais: sobrevenda, neutra inferior, neutra superior e sobrecompra.", (row) => bucket(row.snapshot["rsi14"], [[30, "< 30"], [50, "30–49,99"], [70, "50–69,99"]], "≥ 70")],
    ["macd", "MACD", "Sinal do histograma MACD, sem novo corte otimizado.", (row) => (num(row.snapshot["macd_hist"]) ?? 0) >= 0 ? "Histograma ≥ 0" : "Histograma < 0"],
    ["atr", "ATR percentual", "Faixas fixas coerentes com o limite de risco já existente.", (row) => bucket(row.snapshot["atr_pct"], [[1, "< 1%"], [3, "1–2,99%"], [6, "3–5,99%"]], "≥ 6%")],
    ["volatility", "Volatilidade anual", "Faixas descritivas fixas, sem otimização.", (row) => bucket(row.snapshot["volatility_annual_pct"], [[20, "< 20%"], [40, "20–39,99%"]], "≥ 40%")],
    ["relative-volume", "Volume relativo", "Volume contra a própria média de 20 períodos.", (row) => bucket(row.snapshot["relative_volume"], [[1, "< 1x"], [2, "1–1,99x"]], "≥ 2x")],
    ["momentum", "Momentum", "Sinal do momentum de 10 períodos.", (row) => (num(row.snapshot["momentum10_pct"]) ?? 0) >= 0 ? "Momentum ≥ 0" : "Momentum < 0"],
    ["trend", "Tendência de preço", "Preço acima ou abaixo da SMA50 registrada.", (row) => {
      const close = num(row.snapshot["close"]); const sma = num(row.snapshot["sma50"]);
      return close === null || sma === null ? "Indisponível" : close >= sma ? "Acima da SMA50" : "Abaixo da SMA50";
    }],
    ["structure", "Estrutura de preço", "Estrutura ascendente, descendente ou mista registrada.", (row) => row.snapshot["higher_highs"] && row.snapshot["higher_lows"] ? "Ascendente" : row.snapshot["lower_highs"] && row.snapshot["lower_lows"] ? "Descendente" : "Mista"],
    ["support", "Distância de suporte", "Distância até a mínima de 20 períodos em ATR.", (row) => {
      const close = num(row.snapshot["close"]); const low = num(row.snapshot["low20"]); const atr = num(row.snapshot["atr14"]);
      return close === null || low === null || !atr ? "Indisponível" : bucket(Math.abs(close - low) / atr, [[1, "< 1 ATR"], [2, "1–1,99 ATR"]], "≥ 2 ATR");
    }],
    ["resistance", "Distância de resistência", "Distância até a máxima de 20 períodos em ATR.", (row) => {
      const close = num(row.snapshot["close"]); const high = num(row.snapshot["high20"]); const atr = num(row.snapshot["atr14"]);
      return close === null || high === null || !atr ? "Indisponível" : bucket(Math.abs(high - close) / atr, [[1, "< 1 ATR"], [2, "1–1,99 ATR"]], "≥ 2 ATR");
    }],
    ["divergence", "Divergência", "O Engine 1.0 só persistiu o valor quando a dispersão superou 20; os demais ficam como até 20.", (row) => row.divergence === null ? "Indisponível" : row.divergence > 20 ? "> 20" : "≤ 20"],
    ["context", "Contexto", "Presença do subscore de contexto entre os fatores favoráveis persistidos.", (row) => {
      const favorable = jsonObject(row.details)["favorable"];
      return Array.isArray(favorable) && favorable.some((item) => jsonObject(item)["label"] === "context") ? "Contexto favorável (≥65)" : "Sem contexto favorável persistido";
    }],
  ];
  const factors = factorSpecs.map(([key, title, description, pick]) => section(key, title, description, observations, pick));

  const interactionSpecs: [string, string, (row: Observation) => string][] = [
    ["direction-regime", "Direção × Regime", (row) => `${row.direction === "long" ? "Compra" : "Venda"} · ${row.regime ?? "Indisponível"}`],
    ["direction-adx", "Direção × ADX", (row) => `${row.direction === "long" ? "Compra" : "Venda"} · ${bucket(row.snapshot["adx14"], [[20, "ADX <20"], [25, "ADX 20–24,99"]], "ADX ≥25")}`],
    ["direction-setup", "Direção × Setup", (row) => `${row.direction === "long" ? "Compra" : "Venda"} · ${row.setup}`],
    ["regime-setup", "Regime × Setup", (row) => `${row.regime ?? "Indisponível"} · ${row.setup}`],
    ["setup-adx", "Setup × ADX", (row) => `${row.setup} · ${bucket(row.snapshot["adx14"], [[20, "ADX <20"], [25, "ADX 20–24,99"]], "ADX ≥25")}`],
    ["direction-timeframe", "Direção × Timeframe", (row) => `${row.direction === "long" ? "Compra" : "Venda"} · ${row.timeframe}`],
    ["regime-timeframe", "Regime × Timeframe", (row) => `${row.regime ?? "Indisponível"} · ${row.timeframe}`],
    ["direction-setup-regime", "Direção × Setup × Regime", (row) => `${row.direction === "long" ? "Compra" : "Venda"} · ${row.setup} · ${row.regime ?? "Indisponível"}`],
  ];
  const interactions = interactionSpecs.map(([key, title, pick]) => section(key, title, "Interação pré-especificada por justificativa mecânica; grupos com menos de 10 casos totais são omitidos da tabela.", observations, pick, 10));

  const priorityGroups = [
    section("priority-uptrend", "Compra + Strong Uptrend", "Grupo destacado antes desta análise.", observations.filter((row) => row.direction === "long" && row.regime === "strong_uptrend"), () => "Grupo completo"),
    section("priority-adx", "ADX ≥ 25 + Compra", "Grupo destacado antes desta análise.", observations.filter((row) => row.direction === "long" && (num(row.snapshot["adx14"]) ?? -Infinity) >= 25), () => "Grupo completo"),
    section("priority-setup", "SETUP01 + Compra", "Grupo destacado antes desta análise.", observations.filter((row) => row.direction === "long" && row.setup === "SETUP01"), () => "Grupo completo"),
  ];
  const hasRelativeStrength = (row: Observation) => row.relativeStrength20 === null ? null : row.relativeStrength20 > 0;
  const hasAbnormalVolume = (row: Observation) => {
    const value = num(row.snapshot["relative_volume"]);
    return value === null ? null : value >= 2;
  };
  const hasCombinedSignal = (row: Observation) => {
    const strength = hasRelativeStrength(row);
    const volume = hasAbnormalVolume(row);
    return strength === null || volume === null ? null : strength && volume;
  };
  const signalHypotheses = [
    hypothesisSection(
      "research-relative-strength",
      "Força relativa contra o BOVA11",
      "Nos 20 candles anteriores à decisão, o ativo avançava mais que o BOVA11 na direção da operação. Janela e corte foram fixados antes da leitura do OOS.",
      observations,
      hasRelativeStrength,
    ),
    hypothesisSection(
      "research-abnormal-volume",
      "Volume anormal",
      "Volume no candle da decisão igual ou superior a 2 vezes a média móvel causal de 20 candles encerrada na decisão.",
      observations,
      hasAbnormalVolume,
    ),
    hypothesisSection(
      "research-strength-volume",
      "Força relativa + volume anormal",
      "Interação conservadora: as duas condições anteriores precisam estar presentes ao mesmo tempo; nenhum outro corte foi procurado.",
      observations,
      hasCombinedSignal,
    ),
  ];
  const replicated = signalHypotheses.filter((item) => item.classification === "EVIDÊNCIA PROMISSORA");
  const enough = signalHypotheses.filter((item) => item.classification !== "DADOS INSUFICIENTES");
  const researchSummary = replicated.length
    ? `${replicated.map((item) => item.title).join(" e ")} apresentou valor incremental positivo e preciso no Desenvolvimento e no OOS. Isso justifica validação prospectiva, não uso financeiro automático.`
    : enough.length
      ? "Nenhuma das três hipóteses apresentou valor incremental positivo e preciso nos dois períodos. Elas não justificam uma nova versão do motor neste momento."
      : "As três hipóteses ainda têm amostra insuficiente para uma conclusão confiável.";
  const approvals = section("approval", "Aprovadas × Rejeitadas", "Categorias registradas pelo Engine 1.0, sem recálculo.", observations, (row) => {
    if (row.decision_status === "APROVADO") return "Aprovadas";
    if (row.decision_status === "APROVADO COM RESSALVAS") return "Aprovadas com ressalvas";
    if (row.decision_status === "OBSERVAR") return "Observar";
    return "Rejeitadas";
  });

  const buildIntradayStudy = (timeframe: "1h" | "15m"): IntradayTimeframeStudy => {
    const all = observations.filter((row) => row.timeframe === timeframe);
    const rows = all.filter((row) => row.split === "oos");
    const sections: IntradayPatternSection[] = [
      intradayPatternSection("direction", "Direção", "Compra e venda, definidas antes da entrada.", rows, (row) => row.direction === "long" ? "Compra" : "Venda"),
      intradayPatternSection("asset", "Ativo", "Todos os ativos são mostrados; nenhum símbolo foi escolhido pelo resultado.", rows, (row) => row.symbol),
      intradayPatternSection("regime", "Regime", "Regime registrado no instante da decisão.", rows, (row) => row.regime ?? "Indisponível"),
      intradayPatternSection("setup", "Setup", "Setup identificado antes da entrada.", rows, (row) => row.setup),
      intradayPatternSection("adx", "Força da tendência", "Faixas fixas de ADX: abaixo de 20, entre 20 e 24,99 e 25 ou mais.", rows, (row) => bucket(row.snapshot["adx14"], [[20, "ADX < 20"], [25, "ADX 20–24,99"]], "ADX ≥ 25")),
      intradayPatternSection("relative-strength", "Força relativa contra BOVA11", "Desempenho nos 20 candles anteriores, sem usar o resultado futuro.", rows, (row) => row.relativeStrength20 === null ? "Indisponível" : row.relativeStrength20 > 0 ? "Mais forte que BOVA11" : "Igual ou mais fraco que BOVA11"),
      intradayPatternSection("relative-volume", "Volume relativo", "Volume do candle da decisão contra a média causal de 20 candles.", rows, (row) => bucket(row.snapshot["relative_volume"], [[1, "< 1x"], [2, "1–1,99x"]], "≥ 2x")),
      intradayPatternSection("momentum", "Momentum de 10 candles", "Sinal do momentum já registrado no instante da decisão.", rows, (row) => (num(row.snapshot["momentum10_pct"]) ?? 0) >= 0 ? "Momentum positivo" : "Momentum negativo"),
      intradayPatternSection("structure", "Estrutura de preço", "Estrutura ascendente, descendente ou mista antes da entrada.", rows, (row) => row.snapshot["higher_highs"] && row.snapshot["higher_lows"] ? "Ascendente" : row.snapshot["lower_highs"] && row.snapshot["lower_lows"] ? "Descendente" : "Mista"),
      intradayPatternSection("direction-adx", "Direção + força da tendência", "Interação única pré-especificada entre direção e ADX.", rows, (row) => `${row.direction === "long" ? "Compra" : "Venda"} · ${bucket(row.snapshot["adx14"], [[20, "ADX < 20"], [25, "ADX 20–24,99"]], "ADX ≥ 25")}`),
      intradayPatternSection("strength-volume", "Força relativa + volume", "Interação pré-especificada: força contra BOVA11 e volume relativo de pelo menos 2 vezes.", rows, (row) => {
        const volume = num(row.snapshot["relative_volume"]);
        if (row.relativeStrength20 === null || volume === null) return "Indisponível";
        return row.relativeStrength20 > 0 && volume >= 2 ? "Condição conjunta presente" : "Condição conjunta ausente";
      }),
    ];
    return {
      timeframe,
      developmentN: all.filter((row) => row.split === "development").length,
      oosN: rows.length,
      winners: rows.filter((row) => (num(row.result_r) ?? 0) > 0).length,
      losses: rows.filter((row) => (num(row.result_r) ?? 0) <= 0).length,
      sections,
    };
  };

  const scoreRelationship = (label: string, pick: (row: Observation) => number | null): ScoreRelationship => {
    const dev = observations.filter((row) => row.split === "development");
    const oos = observations.filter((row) => row.split === "oos");
    const relation = (rows: Observation[], outcome: (row: Observation) => number | null) => correlation(rows.map(pick), rows.map(outcome));
    return {
      label,
      developmentCorrelationR: relation(dev, (row) => num(row.result_r)),
      developmentCorrelationIncrementalAsset: relation(dev, (row) => row.incrementalAsset),
      developmentCorrelationIncrementalBova: relation(dev, (row) => row.incrementalBova),
      oosCorrelationR: relation(oos, (row) => num(row.result_r)),
      oosCorrelationIncrementalAsset: relation(oos, (row) => row.incrementalAsset),
      oosCorrelationIncrementalBova: relation(oos, (row) => row.incrementalBova),
    };
  };

  const sortedIntervals = [...observations].sort((a, b) => new Date(a.generated_at).getTime() - new Date(b.generated_at).getTime());
  let latestExit = -Infinity;
  let overlapping = 0;
  for (const row of sortedIntervals) {
    const start = new Date(row.generated_at).getTime();
    const end = row.exit_ts ? new Date(row.exit_ts).getTime() : start;
    if (start < latestExit) overlapping += 1;
    latestExit = Math.max(latestExit, end);
  }
  const concentration = (pick: (row: Observation) => string) => {
    const counts = new Map<string, number>();
    for (const row of observations) counts.set(pick(row), (counts.get(pick(row)) ?? 0) + 1);
    return observations.length ? Math.max(...counts.values()) / observations.length * 100 : 0;
  };
  const signalTime = (row: SourceRow) => new Date(row.signal_candle_at ?? row.generated_at).getTime();
  const decisionTime = (row: SourceRow) => new Date(row.decision_created_at ?? row.generated_at).getTime();
  const audit = {
    decisionsBeforeCandle: primaryClosed.filter((row) => decisionTime(row) < signalTime(row)).length,
    observationsBeforeDecision: primaryClosed.filter((row) => new Date(row.observation_started_at ?? row.generated_at).getTime() < decisionTime(row)).length,
    outcomesBeforeSignal: primaryClosed.filter((row) => row.exit_ts && new Date(row.exit_ts).getTime() < signalTime(row)).length,
    indicatorsAfterSignal: primaryClosed.filter((row) => {
      const ts = snapshotOf(row)["ts"];
      return typeof ts === "string" && new Date(ts).getTime() > signalTime(row);
    }).length,
    unlinkedRecords: primaryClosed.filter((row) => !row.backtest_run_id || !row.asset_id).length,
    passed: false,
  };
  audit.passed = Object.entries(audit).filter(([key]) => key !== "passed").every(([, value]) => value === 0);

  return {
    generatedAt: new Date().toISOString(),
    run: { id: run.id, label: run.label, engineVersion: run.engine_version, periodStart: run.period_start, periodEnd: run.period_end, oosStart },
    sample: {
      rawSignals: rawRows.length,
      independent: rawRows.filter((row) => row.episode_role === "primary").length,
      completed: observations.length,
      development: observations.filter((row) => row.split === "development").length,
      oos: observations.filter((row) => row.split === "oos").length,
      continuations: rawRows.filter((row) => row.episode_role !== "primary").length,
      overlapping,
      benchmarkCoverage: observations.filter((row) => row.incrementalAsset !== null).length,
      bovaCoverage: observations.filter((row) => row.incrementalBova !== null).length,
      ibovAvailable,
      largestAssetShare: concentration((row) => row.symbol),
      largestTimeframeShare: concentration((row) => row.timeframe),
    },
    audit,
    factors,
    interactions,
    priorityGroups,
    signalResearch: {
      registeredAt: RESEARCH_REGISTERED_AT,
      lookbackBars: RESEARCH_LOOKBACK_BARS,
      summary: researchSummary,
      relativeStrengthCoverage: observations.filter((row) => row.relativeStrength20 !== null).length,
      hypotheses: signalHypotheses,
    },
    winningPatterns: {
      costPct: INTRADAY_COST_PCT,
      capitalPerOccurrence: CAPITAL_PER_OCCURRENCE,
      summary: "O histórico intradiário atual existe apenas no OOS. Estes resultados servem para descobrir hipóteses; qualquer candidato precisa repetir o desempenho em novos sinais futuros antes de ser considerado confirmado.",
      studies: [buildIntradayStudy("1h"), buildIntradayStudy("15m")],
    },
    approvals,
    scores: [
      scoreRelationship("Opportunity Score", (row) => num(row.opportunity_score)),
      scoreRelationship("Protection Score", (row) => num(row.protection_score)),
    ],
    unavailableFactors: [
      "Volume bruto: disponível, mas não agrupado porque valores absolutos não são comparáveis entre ativos; volume relativo é apresentado.",
      "Subscores numéricos de tendência, momentum, volume, volatilidade, estrutura e contexto não foram persistidos integralmente no replay 1.0; os indicadores-base disponíveis são apresentados sem reconstrução retroativa.",
      "Divergência exata só foi persistida quando superou 20; abaixo disso, o relatório mostra apenas ‘≤ 20’.",
      "IBOV: cadastrado, mas sem candles armazenados para esta amostra; não foi substituído pelo BOVA11.",
      "Liquidez financeira não foi persistida de forma comparável no replay; volume relativo foi testado sozinho, sem usar uma aproximação silenciosa de liquidez.",
    ],
    criteria: [
      "As faixas foram definidas antes da leitura do resultado e não são otimizadas.",
      "Uma associação é promissora somente quando o intervalo de 95% do valor incremental exclui zero no Desenvolvimento e no OOS, na mesma direção, com N mínimo de 30 em ambos.",
      "Sinal apenas no Desenvolvimento ou sem precisão no OOS é evidência fraca ou sem evidência clara; inversão material no OOS é evidência em sentido oposto.",
      "N abaixo de 30 é destacado como dados insuficientes. O corte é o mínimo convencional para estabilidade aproximada da média, não uma garantia estatística.",
    ],
    limitations: [
      "As oportunidades se sobrepõem; somas de retornos não representam retorno de uma carteira.",
      "A cobertura intradiária é curta e concentra o OOS, enquanto o histórico diário é mais longo.",
      "R e percentual são unidades diferentes e não são convertidos entre si.",
      "O benchmark usa fechamento do candle de saída; stop ou alvo da oportunidade pode ocorrer intrabar.",
      "Resultados são brutos, sem custos, spread ou slippage.",
      "Calendário econômico histórico não estava disponível no replay.",
      "As comparações são diagnósticas, sem correção ampla para múltiplos testes; associação histórica não prova causalidade.",
    ],
  };
}