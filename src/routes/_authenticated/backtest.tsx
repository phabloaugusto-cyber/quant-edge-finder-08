import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { AppShell, PageHeader, Panel, Stat } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import {
  computeGroupStats,
  bucketBy,
  groupByKey,
  isApproved,
  isRejected,
  primaryOnly,
  type OutcomeRow,
} from "@/lib/validation";
import {
  createBacktestRunFn,
  createComparisonRunFn,
  estimateBacktestFn,
  stepBacktestFn,
} from "@/lib/backtest.functions";

export const Route = createFileRoute("/_authenticated/backtest")({
  head: () => ({
    meta: [
      { title: "Teste Histórico — Quant Terminal" },
      {
        name: "description",
        content:
          "Replay do Engine 1.0 congelado sobre o passado, sem look-ahead: aprovados versus rejeitados, expectancy, regimes e amostra.",
      },
      { property: "og:title", content: "Teste Histórico — Quant Terminal" },
      {
        property: "og:description",
        content: "Descubra se o Engine 1.0 teria filtrado bem no passado — inclusive se a resposta for não.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: BacktestPage,
});

const TIMEFRAMES = ["15m", "1h", "1d"];
const PRESETS = [
  { key: "3m", label: "Últimos 3 meses", months: 3 },
  { key: "6m", label: "Últimos 6 meses", months: 6 },
  { key: "12m", label: "Últimos 12 meses", months: 12 },
  { key: "all", label: "Todo histórico disponível", months: 0 },
] as const;

const fmt = (v: number | null | undefined, d = 2, suffix = "") =>
  v === null || v === undefined || !Number.isFinite(v) ? "—" : `${v.toFixed(d)}${suffix}`;

function monthsAgo(m: number) {
  const d = new Date();
  d.setMonth(d.getMonth() - m);
  return d.toISOString();
}

interface Row extends OutcomeRow {
  id: string;
  generated_at: string;
  direction: string;
  entry_price: number | string | null;
  stop_price: number | string | null;
  target_price: number | string | null;
  exit_price: number | string | null;
  exit_ts: string | null;
  minutes_to_outcome: number | null;
  assets?: { symbol?: string } | null;
  setups?: { code?: string; name?: string } | null;
}

const US_FIRST_RUN = "c7a0f9ad-ba63-47f8-bd13-51d0036c2c31";
const US_STATUSES = ["APROVADO", "APROVADO COM RESSALVAS", "OBSERVAR", "REJEITADO", "DADOS INSUFICIENTES"] as const;
const US_SERIES = [{ symbol: "SPY", timeframe: "15m" }, { symbol: "SPY", timeframe: "1h" }, { symbol: "QQQ", timeframe: "15m" }, { symbol: "QQQ", timeframe: "1h" }] as const;

type ReferenceCandle = { asset_id: string; timeframe: string; ts: string; close: number | string };
function asNumber(value: number | string | null | undefined) {
  if (value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function closeAt(candles: ReferenceCandle[], timestamp: string | null) {
  if (!timestamp) return null;
  const time = new Date(timestamp).getTime();
  let lo = 0, hi = candles.length - 1, found: number | null = null;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const candle = candles[mid];
    if (!candle) break;
    if (new Date(candle.ts).getTime() <= time) { found = asNumber(candle.close); lo = mid + 1; }
    else hi = mid - 1;
  }
  return found;
}

function usGroup(rows: Row[], candles: ReferenceCandle[]) {
  const closed = rows.filter((r) => r.status === "closed" && asNumber(r.result_r) !== null);
  const stats = computeGroupStats(closed);
  const sums = { trade: 0, etf: 0, diff: 0, count: 0 };
  for (const row of closed) {
    const entry = asNumber(row.entry_price), exit = asNumber(row.exit_price);
    const start = closeAt(candles, row.generated_at), end = closeAt(candles, row.exit_ts);
    if (entry === null || entry <= 0 || exit === null || start === null || start <= 0 || end === null) continue;
    const sign = row.direction === "short" ? -1 : 1;
    const trade = sign * (exit - entry) / entry * 100;
    const etf = sign * (end - start) / start * 100;
    sums.trade += trade; sums.etf += etf; sums.diff += trade - etf; sums.count++;
  }
  const durations = closed.map((r) => asNumber(r.minutes_to_outcome)).filter((v): v is number => v !== null);
  return {
    ...stats,
    n: rows.length,
    neutral: stats.closed - stats.wins - stats.losses,
    minutes: durations.length ? durations.reduce((a, b) => a + b, 0) / durations.length : null,
    benchmarkN: sums.count,
    tradePct: sums.count ? sums.trade / sums.count : null,
    etfPct: sums.count ? sums.etf / sums.count : null,
    differencePct: sums.count ? sums.diff / sums.count : null,
  };
}

function BacktestPage() {
  const qc = useQueryClient();
  const estimate = useServerFn(estimateBacktestFn);
  const createRun = useServerFn(createBacktestRunFn);
  const createComparison = useServerFn(createComparisonRunFn);
  const step = useServerFn(stepBacktestFn);

  const [preset, setPreset] = useState<string>("12m");
  const [symbols, setSymbols] = useState<string[]>([]);
  const [timeframes, setTimeframes] = useState<string[]>(["1d"]);
  const [qualityMode, setQualityMode] = useState<"all" | "good_only">("all");
  const [reserveOos, setReserveOos] = useState(true);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<string>("");
  const [selectedRun, setSelectedRun] = useState<string | null>(null);
  const [auditId, setAuditId] = useState<string | null>(null);
  const [comparison, setComparison] = useState(false);
  const [market, setMarket] = useState<"B3" | "US">("B3");
  const [auditPage, setAuditPage] = useState(0);

  const { data: assets } = useQuery({
    queryKey: ["bt-assets"],
    queryFn: async () => {
       const { data } = await supabase.from("assets").select("id, symbol, market").order("symbol");
       return data ?? [];
    },
  });

  const marketAssets = (assets ?? []).filter((a) => a.market === market && (market === "US" || !["SPY", "QQQ"].includes(a.symbol))).map((a) => a.symbol);
  const chosenSymbols = symbols.length ? symbols : marketAssets;
  const periodStart = preset === "all" ? new Date(0).toISOString() : monthsAgo(PRESETS.find((p) => p.key === preset)?.months ?? 12);
  const periodEnd = new Date().toISOString();

  const { data: plan } = useQuery({
    queryKey: ["bt-estimate", market, chosenSymbols.join(","), timeframes.join(","), preset],
    enabled: chosenSymbols.length > 0 && timeframes.length > 0,
    queryFn: () => estimate({ data: { market, symbols: chosenSymbols, timeframes, periodStart, periodEnd } }),
  });

  const { data: runs } = useQuery({
    queryKey: ["bt-runs"],
    refetchInterval: running ? 3000 : false,
    queryFn: async () => {
      const { data } = await supabase
        .from("backtest_runs")
        .select("id, label, engine_version, comparison_id, comparison_role, status, stage, cells_done, cells_total, period_start, period_end, oos_start, quality_mode, totals, error, created_at")
        .order("created_at", { ascending: false })
        .limit(20);
      return data ?? [];
    },
  });

  const visibleRuns = (runs ?? []).filter((r) => market === "US" ? r.label.startsWith("US_ETF_RESEARCH · ") : !r.label.startsWith("US_ETF_RESEARCH · "));
  const activeRunId = visibleRuns.find((r) => r.id === selectedRun)?.id ?? visibleRuns[0]?.id ?? null;
  const activeRun = runs?.find((r) => r.id === activeRunId) ?? null;
  const comparisonPeer = activeRun?.comparison_id
    ? runs?.find((r) => r.comparison_id === activeRun.comparison_id && r.id !== activeRun.id) ?? null
    : null;

  const { data: rows } = useQuery({
    queryKey: ["bt-rows", activeRunId],
    enabled: !!activeRunId && activeRun?.status === "done",
    queryFn: async () => {
      if (!activeRunId) return [];
      const output: Row[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase
          .from("candidate_outcomes")
          .select("id, decision_status, is_shadow, gate_decision, opportunity_score, protection_score, confidence_grade, regime, timeframe, direction, status, first_hit, outcome, result_r, mfe_r, mae_r, minutes_to_outcome, sample_size, sample_cohort, episode_role, episode_seq, generated_at, entry_price, stop_price, target_price, exit_price, exit_ts, details, assets(symbol), setups(code, name)")
          .eq("backtest_run_id", activeRunId)
          .order("generated_at", { ascending: false })
          .order("id", { ascending: false })
          .range(from, from + 999);
        if (error) throw error;
        output.push(...(data ?? []) as unknown as Row[]);
        if (!data || data.length < 1000) break;
      }
      return output;
    },
  });

  const { data: peerRows } = useQuery({
    queryKey: ["bt-peer-rows", comparisonPeer?.id],
    enabled: !!comparisonPeer?.id && comparisonPeer.status === "done",
    queryFn: async () => {
      if (!comparisonPeer) return [];
      const output: OutcomeRow[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase
          .from("candidate_outcomes")
          .select("id, generated_at, decision_status, is_shadow, status, result_r, mfe_r, mae_r, episode_role, timeframe, regime, confidence_grade, opportunity_score, protection_score, details")
          .eq("backtest_run_id", comparisonPeer.id)
          .order("generated_at", { ascending: false })
          .order("id", { ascending: false })
          .range(from, from + 999);
        if (error) throw error;
        output.push(...(data ?? []) as unknown as OutcomeRow[]);
        if (!data || data.length < 1000) break;
      }
      return output;
    },
  });

  const { data: usCandles, error: usCandlesError } = useQuery({
    queryKey: ["bt-us-reference", activeRunId],
    enabled: activeRunId === US_FIRST_RUN && activeRun?.status === "done",
    queryFn: async () => {
      const { data: usAssets, error: assetError } = await supabase.from("assets").select("id, symbol").eq("market", "US").in("symbol", ["SPY", "QQQ"]);
      if (assetError) throw assetError;
      const output: ReferenceCandle[] = [];
      for (const asset of usAssets ?? []) {
        for (const timeframe of ["15m", "1h"] as const) {
          for (let from = 0; ; from += 1000) {
            const { data, error } = await supabase.from("candles")
              .select("asset_id, timeframe, ts, close").eq("asset_id", asset.id).eq("timeframe", timeframe)
              .gte("ts", "2022-09-30").lte("ts", "2023-09-30")
              .order("ts", { ascending: true }).range(from, from + 999);
            if (error) throw error;
            output.push(...(data ?? []));
            if (!data || data.length < 1000) break;
          }
        }
      }
      return output;
    },
  });

  const start = useMutation({
    mutationFn: async () => {
      setRunning(true);
      setProgress("Carregando candles");
      const label = `${PRESETS.find((p) => p.key === preset)?.label ?? preset} · ${timeframes.join("/")}`;
      const input = {
          label,
          market,
          symbols: chosenSymbols,
          timeframes,
          periodStart,
          periodEnd,
          qualityMode,
          oosStart: reserveOos ? monthsAgo(3) : null,
      };
      let runIds: string[];
      if (comparison) {
        const pair = await createComparison({ data: input });
        runIds = [pair.baselineRunId, pair.experimentalRunId];
      } else {
        runIds = [(await createRun({ data: input })).runId];
      }
      setSelectedRun(runIds[0] ?? null);
      for (const [runIndex, runId] of runIds.entries()) {
        for (let i = 0; i < 200; i++) {
          const res = await step({ data: { runId } });
          setProgress(comparison ? `Engine ${runIndex === 0 ? "1.0" : "1.1"}: ${res.stage}` : res.stage);
          await qc.invalidateQueries({ queryKey: ["bt-runs"] });
          if (res.finished) break;
        }
      }
      setRunning(false);
      await qc.invalidateQueries({ queryKey: ["bt-runs"] });
      await qc.invalidateQueries({ queryKey: ["bt-rows"] });
    },
    onError: (e) => {
      setRunning(false);
      setProgress(`Não foi possível concluir: ${e instanceof Error ? e.message : String(e)}`);
    },
  });

  const report = useMemo(() => {
    const all = (rows ?? []) as Row[];
    const primaries = primaryOnly(all) as Row[];
    const approved = primaries.filter(isApproved);
    const rejected = primaries.filter((r) => market === "US" ? r.decision_status === "REJEITADO" : isRejected(r));
    const ap = computeGroupStats(approved);
    const rj = computeGroupStats(rejected);
    const diff = ap.expectancy !== null && rj.expectancy !== null ? ap.expectancy - rj.expectancy : null;

    let headline: { text: string; tone: string; detail: string };
    if (ap.closed < 30) {
      headline = {
        text: "AMOSTRA INSUFICIENTE",
        tone: "text-muted-foreground",
        detail: `Apenas ${ap.closed} oportunidades independentes aprovadas concluíram no período. Abaixo de 30 nenhuma conclusão é confiável.`,
      };
    } else if ((ap.expectancy ?? 0) <= 0) {
      headline = {
        text: "NÃO — resultado médio das aprovadas foi negativo ou nulo",
        tone: "text-destructive",
        detail: `Expectancy de ${fmt(ap.expectancy)}R nas aprovadas com N=${ap.closed}.`,
      };
    } else if (diff === null || diff <= 0) {
      headline = {
        text: "NÃO — as aprovadas não superaram as rejeitadas",
        tone: "text-destructive",
        detail: `Aprovadas ${fmt(ap.expectancy)}R contra ${fmt(rj.expectancy)}R das rejeitadas (shadow trades).`,
      };
    } else if (diff < 0.3) {
      headline = {
        text: "INDEFINIDO — vantagem pequena",
        tone: "text-warning",
        detail: `Diferença de apenas ${fmt(diff)}R entre aprovadas e rejeitadas. Não é suficiente para afirmar vantagem.`,
      };
    } else {
      headline = {
        text: "SIM — no histórico testado as aprovadas foram melhores",
        tone: "text-success",
        detail: `Aprovadas ${fmt(ap.expectancy)}R contra ${fmt(rj.expectancy)}R das rejeitadas, diferença de ${fmt(diff)}R com N=${ap.closed}. Resultado bruto, sem custos, e não garante o futuro.`,
      };
    }

    return { all, primaries, approved, rejected, ap, rj, diff, headline };
  }, [rows, market]);

  const usAnalysis = useMemo(() => {
    if (activeRunId !== US_FIRST_RUN || !rows || !usCandles) return null;
    return US_SERIES.map(({ symbol, timeframe }) => {
      const all = rows.filter((r) => r.assets?.symbol === symbol && r.timeframe === timeframe);
      const primaries = all.filter((r) => (r.episode_role ?? "primary") === "primary");
      const reference = usCandles.filter((r) => r.timeframe === timeframe &&
        (assets ?? []).some((asset) => asset.symbol === symbol && asset.id === r.asset_id));
      return {
        symbol, timeframe, decisions: all.length, independent: primaries.length,
        continuations: all.length - primaries.length,
        groups: US_STATUSES.map((status) => ({ status, stats: usGroup(primaries.filter((r) => r.decision_status === status), reference) })),
      };
    });
  }, [activeRunId, rows, usCandles, assets]);

  const auditRow = (rows ?? []).find((r) => r.id === auditId) ?? null;
  const peerReport = useMemo(() => {
    const primaries = primaryOnly(peerRows ?? []);
    return {
      approved: computeGroupStats(primaries.filter(isApproved)),
      rejected: computeGroupStats(primaries.filter(isRejected)),
    };
  }, [peerRows]);

  return (
    <AppShell>
      <PageHeader
        title="Teste Histórico (Backtest)"
        subtitle="Replay causal do Engine 1.0 congelado, com opção de comparação pareada ao Engine 1.1 experimental."
      />

      <Panel title="1. Escolher o teste">
        <div className="space-y-4 text-sm">
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant={market === "B3" ? "default" : "outline"} onClick={() => { setMarket("B3"); setSymbols([]); setTimeframes(["1d"]); }}>Mercado: B3</Button>
            <Button size="sm" variant={market === "US" ? "default" : "outline"} onClick={() => { setMarket("US"); setSymbols([]); setTimeframes(["15m", "1h"]); setComparison(false); }}>Universo Experimental — US ETFs</Button>
          </div>
           {market === "US" && <p className="text-xs text-muted-foreground">Somente SPY/QQQ. Pesquisa separada da B3. Sem arquivo importado, não haverá resultados. Contexto diário é derivado dos mesmos dados de 1 minuto, quando completo; SPY nunca é substituído por BOVA11. Feriados e pregões curtos ainda exigem verificação.</p>}
          <div>
            <p className="mb-2 text-muted-foreground">Período</p>
            <div className="flex flex-wrap gap-2">
              {PRESETS.map((p) => (
                <Button key={p.key} size="sm" variant={preset === p.key ? "default" : "outline"} onClick={() => setPreset(p.key)}>
                  {p.label}
                </Button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-2 text-muted-foreground">Timeframes</p>
            <div className="flex flex-wrap gap-2">
               {(market === "US" ? ["15m", "1h"] : TIMEFRAMES).map((tf) => (
                <Button
                  key={tf}
                  size="sm"
                  variant={timeframes.includes(tf) ? "default" : "outline"}
                  onClick={() => setTimeframes((v) => (v.includes(tf) ? v.filter((x) => x !== tf) : [...v, tf]))}
                >
                  {tf}
                </Button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-2 text-muted-foreground">Ativos (nenhum selecionado = todos)</p>
            <div className="flex flex-wrap gap-2">
               {marketAssets.map((s) => (
                <Button
                  key={s}
                  size="sm"
                  variant={symbols.includes(s) ? "default" : "outline"}
                  onClick={() => setSymbols((v) => (v.includes(s) ? v.filter((x) => x !== s) : [...v, s]))}
                >
                  {s}
                </Button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant={qualityMode === "all" ? "default" : "outline"} onClick={() => setQualityMode("all")}>
              Todos os dados históricos válidos
            </Button>
            <Button size="sm" variant={qualityMode === "good_only" ? "default" : "outline"} onClick={() => setQualityMode("good_only")}>
              Somente dados de boa qualidade
            </Button>
            <Button size="sm" variant={reserveOos ? "default" : "outline"} onClick={() => setReserveOos((v) => !v)}>
              {reserveOos ? "Reservando os últimos 3 meses como fora da amostra" : "Sem separação fora da amostra"}
            </Button>
             {market === "B3" && <Button size="sm" variant={comparison ? "default" : "outline"} onClick={() => setComparison((value) => !value)}>
              {comparison ? "Comparar Engine 1.0 × 1.1" : "Somente Engine 1.0"}
             </Button>}
          </div>

          {plan && (
            <p className="text-xs text-muted-foreground">
              Serão processados aproximadamente <span className="num text-foreground">{plan.totalCandles}</span> candles em{" "}
              <span className="num text-foreground">{plan.cells.length}</span> combinações de ativo e timeframe. Os candles
              anteriores ao período servem apenas de aquecimento dos indicadores e não contam como oportunidades.
            </p>
          )}

          <div className="flex items-center gap-3">
             <Button disabled={running || !timeframes.length || !chosenSymbols.length || (market === "US" && !plan?.totalCandles)} onClick={() => start.mutate()}>
              {running ? "Executando…" : comparison ? "Executar comparação" : "Executar Backtest"}
            </Button>
            {running && <span className="text-xs text-muted-foreground">{progress}</span>}
          </div>
          <p className="text-xs text-muted-foreground">
            O teste histórico é uma coorte separada: nada aqui entra na Validação prospectiva, no Placar de Prontidão nem no
            Painel. Nenhuma regra, peso ou limiar do Engine 1.0 é alterado. O Engine 1.1 é experimental e não participa da
            Validação prospectiva.
          </p>
        </div>
      </Panel>

      <Panel title="2. Execuções">
        <div className="space-y-2 text-sm">
           {visibleRuns.length === 0 && <p className="text-muted-foreground">Nenhum teste histórico executado ainda.</p>}
           {visibleRuns.map((r) => (
            <button
              key={r.id}
               onClick={() => { setSelectedRun(r.id); setAuditPage(0); setAuditId(null); }}
              className={`flex w-full flex-wrap items-center gap-3 rounded-md border px-3 py-2 text-left ${
                r.id === activeRunId ? "border-primary" : "border-border"
              }`}
            >
              <span className="font-medium">{r.label}</span>
              <span className="num text-xs text-muted-foreground">Engine {r.engine_version}</span>
              <span className="num text-xs text-muted-foreground">
                {new Date(r.period_start).toLocaleDateString("pt-BR")} → {new Date(r.period_end).toLocaleDateString("pt-BR")}
              </span>
              <span className="text-xs text-muted-foreground">
                {r.status === "done" ? "concluído" : r.status === "error" ? "erro" : `${r.stage} (${r.cells_done}/${r.cells_total})`}
              </span>
              {r.quality_mode === "good_only" && <span className="text-xs text-warning">somente dados de boa qualidade</span>}
              {r.error && <span className="text-xs text-destructive">{r.error}</span>}
            </button>
          ))}
        </div>
      </Panel>

      {activeRun?.status === "done" && (
        <>
          {comparisonPeer?.status === "done" && peerRows && (
            <Panel title="Comparação pareada — mesma oportunidade e mesmo período">
              <p className="mb-3 text-xs text-muted-foreground">
                Engine {activeRun.engine_version} versus Engine {comparisonPeer.engine_version}. Ambos usam os mesmos candles,
                aquecimento, resultados futuros e corte fora da amostra.
              </p>
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr><th className="py-1">Métrica</th><th>Engine {activeRun.engine_version}</th><th>Engine {comparisonPeer.engine_version}</th></tr>
                </thead>
                <tbody className="num">
                  {[
                    ["Aprovadas concluídas", report.ap.closed, peerReport.approved.closed],
                    ["Expectancy aprovadas (R)", fmt(report.ap.expectancy), fmt(peerReport.approved.expectancy)],
                    ["Win rate aprovadas", fmt(report.ap.winRate, 1, "%"), fmt(peerReport.approved.winRate, 1, "%")],
                    ["Rejeitadas concluídas", report.rj.closed, peerReport.rejected.closed],
                    ["Expectancy rejeitadas (R)", fmt(report.rj.expectancy), fmt(peerReport.rejected.expectancy)],
                  ].map(([label, current, peer]) => (
                    <tr key={String(label)} className="border-t border-border"><td className="py-1.5 pr-4 font-sans text-muted-foreground">{label}</td><td>{String(current)}</td><td>{String(peer)}</td></tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-3 text-xs text-warning">Comparação exploratória, não otimizada. Resultado bruto e sem custos.</p>
            </Panel>
          )}
          <Panel title={`3. O Engine ${activeRun.engine_version} apresentou vantagem histórica?`}>
            <p className={`text-lg font-semibold ${report.headline.tone}`}>{report.headline.text}</p>
            <p className="mt-1 text-sm text-muted-foreground">{report.headline.detail}</p>
            <p className="mt-3 text-xs text-warning">RESULTADO BRUTO — SEM CUSTOS DE EXECUÇÃO (corretagem, spread e slippage não incluídos).</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Componentes não avaliados no replay: calendário econômico histórico (dado inexistente na base). Nada foi
              aproximado no lugar dele.
            </p>
          </Panel>

          <Panel title="Aprovadas versus rejeitadas (oportunidades independentes)">
            {market === "US" && <p className="mb-3 text-xs text-muted-foreground">Dados insuficientes e Observar não entram na coluna Rejeitadas; seus resultados aparecem separadamente abaixo no primeiro teste US.</p>}
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="py-2">Métrica</th>
                    <th>Aprovadas</th>
                    <th>Rejeitadas (shadow)</th>
                  </tr>
                </thead>
                <tbody className="num">
                  {[
                    ["Oportunidades independentes", report.ap.n, report.rj.n],
                    ["Concluídas", report.ap.closed, report.rj.closed],
                    ["Win rate", fmt(report.ap.winRate, 1, "%"), fmt(report.rj.winRate, 1, "%")],
                    ["Expectancy (R)", fmt(report.ap.expectancy), fmt(report.rj.expectancy)],
                    ["Profit factor", fmt(report.ap.profitFactor), fmt(report.rj.profitFactor)],
                    ["Resultado médio (R)", fmt(report.ap.avgR), fmt(report.rj.avgR)],
                    ["MFE médio (R)", fmt(report.ap.avgMFE), fmt(report.rj.avgMFE)],
                    ["MAE médio (R)", fmt(report.ap.avgMAE), fmt(report.rj.avgMAE)],
                    ["Drawdown máximo (R)", fmt(report.ap.maxDrawdown), fmt(report.rj.maxDrawdown)],
                  ].map(([k, a, b]) => (
                    <tr key={String(k)} className="border-t border-border">
                      <td className="py-1.5 pr-4 font-sans text-muted-foreground">{k}</td>
                      <td>{String(a)}</td>
                      <td>{String(b)}</td>
                    </tr>
                  ))}
                  <tr className="border-t border-border">
                    <td className="py-1.5 pr-4 font-sans text-muted-foreground">Protected R (aprovadas − rejeitadas)</td>
                    <td colSpan={2}>{fmt(report.diff)}R</td>
                  </tr>
                  <tr className="border-t border-border">
                    <td className="py-1.5 pr-4 font-sans text-muted-foreground">Sinais brutos (com reforços)</td>
                    <td colSpan={2}>{report.all.length}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Panel>

          {activeRunId === US_FIRST_RUN && (
            <section className="space-y-4" aria-label="Análise do primeiro teste US">
              <div>
                <h2 className="text-lg font-semibold">Primeiro teste US — análise dos registros existentes</h2>
                <p className="text-xs text-muted-foreground">Somente oportunidades independentes entram nas métricas. Reforços são contados à parte. Resultado bruto sem custos; comparação com o próprio ETF apenas informativa, não usada nas decisões.</p>
                {usCandlesError && <p className="text-sm text-destructive">Não foi possível carregar as barras do ETF para a comparação.</p>}
                {!usAnalysis && !usCandlesError && <p className="text-sm text-muted-foreground">Carregando todos os registros e barras de referência…</p>}
              </div>
              {usAnalysis?.map((series) => (
                <div key={`${series.symbol}-${series.timeframe}`} className="border-t border-border pt-4">
                  <h3 className="font-semibold">{series.symbol} · {series.timeframe}</h3>
                  <p className="mb-2 text-xs text-muted-foreground">{series.decisions} decisões · {series.independent} oportunidades independentes · {series.continuations} continuações</p>
                  <div className="overflow-x-auto">
                    <table className="min-w-[1200px] w-full text-xs">
                      <thead className="text-left text-muted-foreground"><tr className="border-b border-border">
                        {["Decisão", "N", "Concl.", "Vit.", "Perd.", "Neut.", "Acerto", "R acum.", "R médio / exp.", "PF", "MFE méd.", "MAE méd.", "Tempo méd.", "Operação", "ETF na direção", "Diferença", "N ref."].map((label) => <th className="py-2 pr-3 whitespace-nowrap" key={label}>{label}</th>)}
                      </tr></thead>
                      <tbody className="num">{series.groups.map(({ status, stats: s }) => (
                        <tr key={status} className="border-b border-border/60">
                          <td className="py-2 pr-3 font-sans whitespace-nowrap">{status}</td>
                          <td>{s.n}</td><td>{s.closed}</td><td>{s.wins}</td><td>{s.losses}</td><td>{s.neutral}</td>
                          <td>{fmt(s.winRate, 1, "%")}</td><td>{fmt(s.totalR, 3)}</td><td>{fmt(s.avgR, 4)}</td>
                          <td>{fmt(s.profitFactor, 3)}</td><td>{fmt(s.avgMFE, 2)}</td><td>{fmt(s.avgMAE, 2)}</td>
                          <td>{fmt(s.minutes, 1, " min")}</td><td>{fmt(s.tradePct, 4, "%")}</td>
                          <td>{fmt(s.etfPct, 4, "%")}</td><td>{fmt(s.differencePct, 4, " p.p.")}</td><td>{s.benchmarkN}</td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                </div>
              ))}
              {usAnalysis && <p className="text-xs text-muted-foreground">QQQ 15m: compare Aprovado, Aprovado com ressalvas e Rejeitado nas linhas próprias, sem combinar os grupos. ETF: fechamento do candle disponível na decisão até o último fechamento não posterior à saída; a operação usa preço de saída no stop/alvo, possivelmente intrabar. Médias em % e diferença em pontos percentuais, para as mesmas oportunidades concluídas; janelas podem se sobrepor. N pequeno e resultado bruto não são recomendação de investimento.</p>}
            </section>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            {[
              { title: "Por ativo", groups: groupByKey(report.primaries, (r) => (r as Row).assets?.symbol ?? "—") },
              { title: "Por timeframe", groups: groupByKey(report.primaries, (r) => r.timeframe) },
              { title: "Por setup", groups: groupByKey(report.primaries, (r) => (r as Row).setups?.code ?? "—") },
              { title: "Por direção", groups: groupByKey(report.primaries, (r) => (r as Row).direction) },
              { title: "Por regime", groups: groupByKey(report.primaries, (r) => r.regime) },
              { title: "Por Confidence Grade", groups: groupByKey(report.primaries, (r) => r.confidence_grade) },
              { title: "Por Opportunity Score", groups: bucketBy(report.primaries, (r) => r.opportunity_score) },
              { title: "Por Protection Score", groups: bucketBy(report.primaries, (r) => r.protection_score) },
              {
                title: "Dentro versus fora da amostra",
                always: true,
                note: activeRun?.oos_start
                  ? `Corte em ${new Date(activeRun.oos_start).toLocaleDateString("pt-BR")}: antes disso é DESENVOLVIMENTO, depois é FORA DA AMOSTRA. Uma linha zerada significa que o período não produziu oportunidades concluídas daquele tipo — normalmente porque o timeframe só tem histórico recente, ou porque o motor ainda não tinha estatística suficiente para aprovar naquela época. Cobertura por timeframe: ${groupByKey(
                      report.primaries,
                      (r) => r.timeframe,
                    )
                      .map((g) => {
                        const oos = g.rows.filter((r) => (r.details as { out_of_sample?: boolean } | null)?.out_of_sample).length;
                        return `${g.key} ${g.rows.length - oos} desenv. / ${oos} fora`;
                      })
                      .join(" · ")}.`
                  : "Esta execução não reservou período fora da amostra.",
                groups: ["DESENVOLVIMENTO", "FORA DA AMOSTRA"].map((key) => ({
                  key,
                  rows: report.primaries.filter(
                    (r) =>
                      ((r.details as { out_of_sample?: boolean } | null)?.out_of_sample ? "FORA DA AMOSTRA" : "DESENVOLVIMENTO") ===
                      key,
                  ),
                })),
              },
            ].map((block) => (
              <Panel key={block.title} title={block.title}>
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="py-1">Grupo</th>
                      <th>N apr.</th>
                      <th>Exp. apr.</th>
                      <th>Exp. rej.</th>
                    </tr>
                  </thead>
                  <tbody className="num">
                    {block.groups.map((g) => {
                      const a = computeGroupStats(g.rows.filter(isApproved));
                      const b = computeGroupStats(g.rows.filter((r) => market === "US" ? r.decision_status === "REJEITADO" : isRejected(r)));
                      if (a.n === 0 && b.n === 0 && !("always" in block && block.always)) return null;
                      return (
                        <tr key={g.key} className="border-t border-border">
                          <td className="py-1 pr-2 font-sans">{g.key}</td>
                          <td>{a.closed}</td>
                          <td className={a.expectancy !== null && a.expectancy > 0 ? "text-success" : "text-destructive"}>
                            {fmt(a.expectancy)}
                          </td>
                          <td className="text-muted-foreground">{fmt(b.expectancy)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {"note" in block && block.note && <p className="mt-2 text-xs text-muted-foreground">{block.note}</p>}
              </Panel>
            ))}

          </div>

          <Panel title="Auditoria das decisões históricas">
            <p className="mb-3 text-xs text-muted-foreground">
              Clique numa oportunidade para ver o que o Engine enxergava naquele instante — e conferir que ele não viu o futuro.
            </p>
            <div className="max-h-80 overflow-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-background text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="py-1">Data</th>
                    <th>Ativo</th>
                    <th>TF</th>
                    <th>Decisão</th>
                    <th>Score</th>
                    <th>R</th>
                  </tr>
                </thead>
                <tbody className="num">
                  {report.primaries.slice(auditPage * 100, (auditPage + 1) * 100).map((r) => (
                    <tr
                      key={(r as Row).id}
                      onClick={() => setAuditId((r as Row).id)}
                      className="cursor-pointer border-t border-border hover:bg-secondary/50"
                    >
                      <td className="py-1">{new Date((r as Row).generated_at).toLocaleString("pt-BR")}</td>
                      <td>{(r as Row).assets?.symbol ?? "—"}</td>
                      <td>{r.timeframe}</td>
                      <td className={isApproved(r) ? "text-success" : "text-muted-foreground"}>{r.decision_status}</td>
                      <td>{fmt(Number(r.opportunity_score), 0)}</td>
                      <td>{fmt(Number(r.result_r))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-3 flex items-center gap-3 text-xs text-muted-foreground">
              <Button size="sm" variant="outline" disabled={auditPage === 0} onClick={() => setAuditPage((p) => p - 1)}>Anterior</Button>
              <span>Página {auditPage + 1} de {Math.max(1, Math.ceil(report.primaries.length / 100))} · {report.primaries.length} oportunidades</span>
              <Button size="sm" variant="outline" disabled={(auditPage + 1) * 100 >= report.primaries.length} onClick={() => setAuditPage((p) => p + 1)}>Próxima</Button>
            </div>

            {auditRow && (
              <div className="mt-4 rounded-md border border-border p-3 text-xs">
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-medium">
                    {auditRow.assets?.symbol} {auditRow.timeframe} — {new Date(auditRow.generated_at).toLocaleString("pt-BR")}
                  </span>
                  <Button size="sm" variant="outline" onClick={() => setAuditId(null)}>
                    Fechar
                  </Button>
                </div>
                <div className="grid gap-2 md:grid-cols-3">
                  <Stat label="Entrada" value={fmt(Number(auditRow.entry_price))} />
                  <Stat label="Stop" value={fmt(Number(auditRow.stop_price))} />
                  <Stat label="Alvo" value={fmt(Number(auditRow.target_price))} />
                  <Stat label="Saída" value={fmt(Number(auditRow.exit_price))} />
                  <Stat label="Primeiro toque" value={auditRow.first_hit ?? "—"} />
                  <Stat label="Resultado" value={`${fmt(Number(auditRow.result_r))}R`} />
                </div>
                <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap break-all text-[11px] text-muted-foreground">
                  {JSON.stringify(auditRow.details, null, 2)}
                </pre>
              </div>
            )}
          </Panel>
        </>
      )}
    </AppShell>
  );
}
