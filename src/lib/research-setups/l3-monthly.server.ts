// Observação ao vivo das alocações mensais pré-registradas do Lote 3.
// Lê somente dados já coletados e episódios forward; grava apenas nas tabelas research_monthly_*.
import type { Json } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { usClock as ny } from "../us-research/live-policy";
import {
  L3_FABER_CODE,
  L3_INVVOL_CODE,
  L3_SYMBOLS,
  simulateCombined7030,
  simulateMonthlyPortfolio,
  type L3Bar,
  type L3Symbol,
  type L3TacticalEpisode,
} from "./l3-monthly";

const BARS_FROM = "2025-03-01T00:00:00Z";
const STRATEGIES = [L3_FABER_CODE, L3_INVVOL_CODE] as const;
const json = (value: unknown) => value as NonNullable<Json>;

function emptyBars(): Record<L3Symbol, Record<string, L3Bar>> {
  return { SPY: {}, QQQ: {}, IWM: {}, DIA: {}, GLD: {}, TLT: {} };
}

function isL3Symbol(value: string | null): value is L3Symbol {
  return value !== null && (L3_SYMBOLS as readonly string[]).includes(value);
}

export async function runL3MonthlyObservation(nowMs = Date.now()) {
  const computedAt = new Date(nowMs).toISOString();
  const { data: assets, error: assetsError } = await supabaseAdmin
    .from("assets")
    .select("id, symbol")
    .in("symbol", [...L3_SYMBOLS]);
  if (assetsError) throw new Error(assetsError.message);
  const assetIds = new Map((assets ?? []).map((asset) => [asset.symbol, asset.id]));

  const barsBySymbol = emptyBars();
  await Promise.all(L3_SYMBOLS.map(async (symbol) => {
    const assetId = assetIds.get(symbol);
    if (!assetId) throw new Error(`Ativo ${symbol} não encontrado para a observação mensal`);
    const { data: rows, error } = await supabaseAdmin
      .from("candles")
      .select("ts, open, close")
      .eq("asset_id", assetId)
      .eq("timeframe", "1d")
      .gte("ts", BARS_FROM)
      .order("ts", { ascending: true })
      .limit(2000);
    if (error) throw new Error(error.message);
    for (const row of rows ?? []) {
      const day = ny(Date.parse(row.ts)).day;
      barsBySymbol[symbol][day] = { day, open: Number(row.open), close: Number(row.close) };
    }
  }));

  const { data: irxSeries, error: irxSeriesError } = await supabaseAdmin
    .from("external_series")
    .select("id")
    .eq("code", "IRX")
    .maybeSingle();
  if (irxSeriesError) throw new Error(irxSeriesError.message);
  if (!irxSeries) throw new Error("Série IRX não encontrada");
  const { data: irxPoints, error: irxPointsError } = await supabaseAdmin
    .from("external_series_points")
    .select("ts, value")
    .eq("series_id", irxSeries.id)
    .order("ts", { ascending: true })
    .limit(2000);
  if (irxPointsError) throw new Error(irxPointsError.message);

  const irxByDay: Record<string, number> = {};
  let lastIrxDate: string | null = null;
  let lastIrxRatePct: number | null = null;
  for (const point of irxPoints ?? []) {
    const value = Number(point.value);
    if (!Number.isFinite(value)) continue;
    const day = ny(Date.parse(point.ts)).day;
    irxByDay[day] = value;
    lastIrxDate = day;
    lastIrxRatePct = value;
  }

  const { data: episodeRows, error: episodesError } = await supabaseAdmin
    .from("v_research_forward_episodes")
    .select("setup_code, symbol, entry_ts, exit_ts")
    .in("setup_code", ["L2_03_BB2", "NS3"])
    .not("entry_ts", "is", null);
  if (episodesError) throw new Error(episodesError.message);
  const tacticalEpisodes: L3TacticalEpisode[] = (episodeRows ?? []).flatMap((row) => {
    if ((row.setup_code !== "L2_03_BB2" && row.setup_code !== "NS3") || !isL3Symbol(row.symbol) || !row.entry_ts) return [];
    return [{
      setup: row.setup_code,
      symbol: row.symbol,
      entryDay: ny(Date.parse(row.entry_ts)).day,
      exitDay: row.exit_ts ? ny(Date.parse(row.exit_ts)).day : null,
    }];
  });
  tacticalEpisodes.sort((a, b) => a.entryDay.localeCompare(b.entryDay) || a.symbol.localeCompare(b.symbol) || a.setup.localeCompare(b.setup));

  const calendar = [...new Set(L3_SYMBOLS.flatMap((symbol) => Object.keys(barsBySymbol[symbol])))].sort();
  const portfolios: Array<{
    code: string;
    asOfDate: string;
    rebalances: number;
    finalNavBase: number;
    finalNavStress: number;
    combinedFinalNavBase: number;
    combinedFinalNavStress: number;
  }> = [];

  for (const strategy of STRATEGIES) {
    const input = { strategy, calendar, barsBySymbol, irxByDay };
    const base = simulateMonthlyPortfolio({ ...input, scenario: "base" });
    const stress = simulateMonthlyPortfolio({ ...input, scenario: "stress" });
    const combinedBase = simulateCombined7030({ ...input, scenario: "base", tacticalEpisodes, wCore: 0.70, maxTacticalSlots: 6 });
    const combinedStress = simulateCombined7030({ ...input, scenario: "stress", tacticalEpisodes, wCore: 0.70, maxTacticalSlots: 6 });
    const asOfDate = base.metrics.asOfDate;
    const lastRebalance = base.rebalances[base.rebalances.length - 1];
    if (!asOfDate || !lastRebalance || !base.nextSignalPreview) {
      throw new Error(`Dados insuficientes para a observação mensal de ${strategy}`);
    }

    const baseMonths = new Map(base.monthly.map((month) => [month.monthKey, month]));
    const stressMonths = new Map(stress.monthly.map((month) => [month.monthKey, month]));
    const stressRebalances = new Map(stress.rebalances.map((rebalance) => [rebalance.monthKey, rebalance]));
    const rebalanceRows = base.rebalances.map((rebalance) => {
      const baseMonth = baseMonths.get(rebalance.monthKey);
      const stressMonth = stressMonths.get(rebalance.monthKey);
      const stressRebalance = stressRebalances.get(rebalance.monthKey);
      if (!baseMonth || !stressMonth || !stressRebalance) throw new Error(`Mês ${rebalance.monthKey} ausente na simulação de ${strategy}`);
      return {
        portfolio_code: strategy,
        month_key: rebalance.monthKey,
        signal_date: rebalance.signalDate,
        exec_date: rebalance.execDate,
        weights: json(rebalance.weights),
        asset_signals: json(rebalance.assetSignals),
        nav_base: rebalance.navOpen,
        nav_stress: stressRebalance.navOpen,
        month_return_base_pct: baseMonth.monthReturnPct,
        month_return_stress_pct: stressMonth.monthReturnPct,
        tbill_return_pct: baseMonth.tbillReturnPct,
        turnover_pct: rebalance.turnoverPct,
        is_live: rebalance.monthKey >= "2026-12",
        as_of_date: baseMonth.asOfDate,
        computed_at: computedAt,
      };
    });
    if (rebalanceRows.length) {
      const { error } = await supabaseAdmin
        .from("research_monthly_rebalances")
        .upsert(rebalanceRows, { onConflict: "portfolio_code,month_key" });
      if (error) throw new Error(error.message);
    }

    const combinedMetrics = (metrics: typeof combinedBase.metrics) => ({
      ...metrics,
      tacticalEpisodesCount: tacticalEpisodes.length,
      wCore: 0.7,
      wTactical: 0.3,
    });
    const { error: snapshotError } = await supabaseAdmin
      .from("research_monthly_snapshots")
      .upsert({
        portfolio_code: strategy,
        as_of_date: asOfDate,
        current_month: lastRebalance.monthKey,
        irx_rate_pct: lastIrxRatePct,
        irx_date: lastIrxDate,
        current_weights: json({
          weights: lastRebalance.weights,
          assetSignals: lastRebalance.assetSignals,
          signalDate: lastRebalance.signalDate,
          execDate: lastRebalance.execDate,
        }),
        next_signal_preview: json({ ...base.nextSignalPreview, signalDate: asOfDate }),
        core_metrics: json({ base: base.metrics, stress: stress.metrics }),
        combined_70_30: json({ base: combinedMetrics(combinedBase.metrics), stress: combinedMetrics(combinedStress.metrics) }),
        computed_at: computedAt,
      }, { onConflict: "portfolio_code" });
    if (snapshotError) throw new Error(snapshotError.message);

    portfolios.push({
      code: strategy,
      asOfDate,
      rebalances: rebalanceRows.length,
      finalNavBase: base.metrics.finalNav,
      finalNavStress: stress.metrics.finalNav,
      combinedFinalNavBase: combinedBase.metrics.finalNav,
      combinedFinalNavStress: combinedStress.metrics.finalNav,
    });
  }

  return {
    ok: true,
    asOfDate: portfolios[0]?.asOfDate ?? null,
    irxDate: lastIrxDate,
    irxRatePct: lastIrxRatePct,
    portfolios,
  };
}
