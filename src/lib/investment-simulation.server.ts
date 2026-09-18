import { supabaseAdmin } from "@/integrations/supabase/client.server";

interface OutcomeRecord {
  id: string;
  asset_id: string;
  decision_status: string;
  direction: string;
  timeframe: string;
  generated_at: string;
  exit_ts: string | null;
  entry_price: number | string;
  exit_price: number | string | null;
  target_price: number | string | null;
  episode_role: string;
  status: string;
  details: unknown;
}

interface CandlePoint {
  ts: string;
  close: number | string;
}

const numberOrNull = (value: unknown) => {
  const parsed = Number(value);
  return value === null || value === undefined || !Number.isFinite(parsed) ? null : parsed;
};

async function paged<T>(query: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const output: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await query(from, from + 999);
    if (error) throw new Error(error.message);
    output.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return output;
}

async function candleHistory(assetId: string, timeframe: string, start: string, end: string) {
  return paged<CandlePoint>((from, to) => supabaseAdmin
    .from("candles")
    .select("ts, close")
    .eq("asset_id", assetId)
    .eq("timeframe", timeframe as "15m" | "1h" | "1d")
    .gte("ts", start)
    .lte("ts", end)
    .order("ts", { ascending: true })
    .range(from, to) as unknown as PromiseLike<{ data: CandlePoint[] | null; error: { message: string } | null }>);
}

async function candleHistoryThrough(assetId: string, timeframe: string, end: string) {
  return paged<CandlePoint>((from, to) => supabaseAdmin
    .from("candles")
    .select("ts, close")
    .eq("asset_id", assetId)
    .eq("timeframe", timeframe as "15m" | "1h" | "1d")
    .lte("ts", end)
    .order("ts", { ascending: true })
    .range(from, to) as unknown as PromiseLike<{ data: CandlePoint[] | null; error: { message: string } | null }>);
}

function closeAt(points: CandlePoint[], iso: string | null) {
  if (!iso) return null;
  const target = new Date(iso).getTime();
  let low = 0;
  let high = points.length - 1;
  let found: number | null = null;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const point = points[middle];
    if (!point) break;
    if (new Date(point.ts).getTime() <= target) {
      found = numberOrNull(point.close);
      low = middle + 1;
    } else high = middle - 1;
  }
  return found;
}

function passiveReturn(points: CandlePoint[], start: string, end: string | null) {
  const entry = closeAt(points, start);
  const exit = closeAt(points, end);
  return entry !== null && exit !== null && entry > 0 ? ((exit - entry) / entry) * 100 : null;
}

function causalReturn(points: CandlePoint[], iso: string, lookbackBars = 20) {
  const target = new Date(iso).getTime();
  let low = 0;
  let high = points.length - 1;
  let index = -1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const point = points[middle];
    if (!point) break;
    if (new Date(point.ts).getTime() <= target) {
      index = middle;
      low = middle + 1;
    } else high = middle - 1;
  }
  if (index < lookbackBars) return null;
  const current = numberOrNull(points[index]?.close);
  const prior = numberOrNull(points[index - lookbackBars]?.close);
  return current !== null && prior !== null && prior > 0 ? ((current - prior) / prior) * 100 : null;
}

function indicatorSnapshot(details: unknown) {
  if (!details || typeof details !== "object" || Array.isArray(details)) return {} as Record<string, unknown>;
  const snapshot = (details as Record<string, unknown>)["indicators_snapshot"];
  return snapshot && typeof snapshot === "object" && !Array.isArray(snapshot) ? snapshot as Record<string, unknown> : {} as Record<string, unknown>;
}

export async function loadInvestmentSimulation(runId?: string) {
  const { data: runs, error: runsError } = await supabaseAdmin
    .from("backtest_runs")
    .select("id, label, engine_version, period_start, period_end, oos_start, created_at")
    .eq("status", "done")
    .order("created_at", { ascending: false })
    .limit(20);
  if (runsError) throw new Error(runsError.message);

  const selected = (runId ? runs?.find((run) => run.id === runId) : runs?.[0]) ?? null;
  if (!selected) return { runs: [], selectedRun: null, operations: [] };

  const outcomes = await paged<OutcomeRecord>((from, to) => supabaseAdmin
    .from("candidate_outcomes")
    .select("id, asset_id, decision_status, direction, timeframe, generated_at, exit_ts, entry_price, exit_price, target_price, episode_role, status, details")
    .eq("backtest_run_id", selected.id)
    .eq("episode_role", "primary")
    .eq("status", "closed")
    .not("exit_price", "is", null)
    .order("generated_at", { ascending: true })
    .range(from, to) as unknown as PromiseLike<{ data: OutcomeRecord[] | null; error: { message: string } | null }>);

  const assetIds = [...new Set(outcomes.map((row) => row.asset_id))];
  const { data: assets, error: assetsError } = await supabaseAdmin
    .from("assets")
    .select("id, symbol")
    .in("id", assetIds);
  if (assetsError) throw new Error(assetsError.message);
  const assetMap = new Map((assets ?? []).map((asset) => [asset.id, asset.symbol]));
  const { data: bova, error: bovaError } = await supabaseAdmin
    .from("assets")
    .select("id, symbol")
    .eq("symbol", "BOVA11")
    .maybeSingle();
  if (bovaError) throw new Error(bovaError.message);

  const timeframes = [...new Set(outcomes.map((row) => row.timeframe))];
  const earliest = outcomes[0]?.generated_at ?? selected.period_start;
  const latest = outcomes.reduce((value, row) => row.exit_ts && row.exit_ts > value ? row.exit_ts : value, selected.period_end);
  const bovaSeries = new Map<string, CandlePoint[]>();
  const ownSeries = new Map<string, CandlePoint[]>();
  const ownHistory = new Map<string, CandlePoint[]>();
  const bovaHistory = new Map<string, CandlePoint[]>();
  const combinations = [...new Set(outcomes.map((row) => `${row.asset_id}|${row.timeframe}`))];
  await Promise.all(combinations.map(async (key) => {
    const [assetId, timeframe] = key.split("|");
    if (assetId && timeframe) {
      const [window, history] = await Promise.all([
        candleHistory(assetId, timeframe, earliest, latest),
        candleHistoryThrough(assetId, timeframe, latest),
      ]);
      ownSeries.set(key, window);
      ownHistory.set(key, history);
    }
  }));
  if (bova) {
    await Promise.all(timeframes.map(async (timeframe) => {
      const [window, history] = await Promise.all([
        candleHistory(bova.id, timeframe, earliest, latest),
        candleHistoryThrough(bova.id, timeframe, latest),
      ]);
      bovaSeries.set(timeframe, window);
      bovaHistory.set(timeframe, history);
    }));
  }

  const oosAt = selected.oos_start ? new Date(selected.oos_start).getTime() : null;
  const operations = outcomes.flatMap((row) => {
    const entryPrice = numberOrNull(row.entry_price);
    const exitPrice = numberOrNull(row.exit_price);
    if (entryPrice === null || exitPrice === null || entryPrice <= 0) return [];
    const targetPrice = numberOrNull(row.target_price);
    const rawReturnPct = ((row.direction === "short" ? entryPrice - exitPrice : exitPrice - entryPrice) / entryPrice) * 100;
    const ownAssetReturnPct = passiveReturn(ownSeries.get(`${row.asset_id}|${row.timeframe}`) ?? [], row.generated_at, row.exit_ts);
    const ownMomentum = causalReturn(ownHistory.get(`${row.asset_id}|${row.timeframe}`) ?? [], row.generated_at);
    const bovaMomentum = bova ? causalReturn(bovaHistory.get(row.timeframe) ?? [], row.generated_at) : null;
    const directionalOwn = ownMomentum === null ? null : row.direction === "short" ? -ownMomentum : ownMomentum;
    const directionalBova = bovaMomentum === null ? null : row.direction === "short" ? -bovaMomentum : bovaMomentum;
    const snapshot = indicatorSnapshot(row.details);
    return [{
      id: row.id,
      symbol: assetMap.get(row.asset_id) ?? "—",
      decisionStatus: row.decision_status,
      direction: row.direction,
      timeframe: row.timeframe,
      generatedAt: row.generated_at,
      exitAt: row.exit_ts,
      entryPrice,
      exitPrice,
      targetMovePct: targetPrice === null ? null : Math.abs(targetPrice - entryPrice) / entryPrice * 100,
      relativeStrength20: directionalOwn === null || directionalBova === null ? null : directionalOwn - directionalBova,
      relativeVolume: numberOrNull(snapshot["relative_volume"]),
      rawReturnPct,
      ownAssetReturnPct: ownAssetReturnPct ?? ((exitPrice - entryPrice) / entryPrice) * 100,
      bovaReturnPct: bova ? passiveReturn(bovaSeries.get(row.timeframe) ?? [], row.generated_at, row.exit_ts) : null,
      split: oosAt !== null && new Date(row.generated_at).getTime() >= oosAt ? "oos" as const : "development" as const,
    }];
  });

  return { runs: runs ?? [], selectedRun: selected, operations };
}