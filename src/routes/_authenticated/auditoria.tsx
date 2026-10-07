import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { AppShell, PageHeader, Panel, Stat } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { EmptyState } from "./painel";
import { fmtDateTime, fmtNum, REGIME_LABELS, FACTOR_LABELS, scoreTone } from "@/lib/quant";
import { confidenceTone, protectionTone, verdictTone, REJECTION_STAGE_LABELS } from "@/lib/decision";
import { useAuth } from "@/hooks/useAuth";
import { runAnalysisNow } from "@/lib/analysis.functions";
import { runOutcomesNow } from "@/lib/validation.functions";
import {
  auditCandidates,
  auditConclusion,
  downloadAuditPdf,
  frequentReasons,
  insufficientCount,
  type AuditRunReport,
} from "@/lib/audit-report";

export const Route = createFileRoute("/_authenticated/auditoria")({
  head: () => ({
    meta: [
      { title: "Analytics Audit — Quant Terminal" },
      {
        name: "description",
        content:
          "Auditoria manual do raciocínio do motor: candles reais, indicadores calculados, regime, setup, scores, fatores e decisão final por ativo e timeframe.",
      },
      { property: "og:title", content: "Analytics Audit — Quant Terminal" },
      { property: "og:description", content: "Auditoria completa da decisão do motor quantitativo." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Auditoria,
});

const TIMEFRAMES = ["15m", "1h", "1d"] as const;

type IndicatorValues = Record<string, number | string | boolean | null | string[]>;

const INDICATOR_GROUPS: { title: string; keys: [string, string][] }[] = [
  {
    title: "Tendência",
    keys: [
      ["sma9", "SMA 9"],
      ["sma21", "SMA 21"],
      ["sma50", "SMA 50"],
      ["sma200", "SMA 200"],
      ["ema9", "EMA 9"],
      ["ema21", "EMA 21"],
      ["adx14", "ADX 14"],
      ["plus_di", "+DI"],
      ["minus_di", "-DI"],
    ],
  },
  {
    title: "Momentum",
    keys: [
      ["rsi14", "RSI 14"],
      ["macd", "MACD"],
      ["macd_signal", "Sinal MACD"],
      ["macd_hist", "Histograma"],
      ["momentum10_pct", "Momentum 10 (%)"],
      ["dist_sma21_pct", "Distância SMA21 (%)"],
      ["dist_sma50_pct", "Distância SMA50 (%)"],
    ],
  },
  {
    title: "Volatilidade e volume",
    keys: [
      ["atr14", "ATR 14"],
      ["atr_pct", "ATR (%)"],
      ["volatility_annual_pct", "Volatilidade anual (%)"],
      ["bb_upper", "Bollinger superior"],
      ["bb_middle", "Bollinger média"],
      ["bb_lower", "Bollinger inferior"],
      ["bb_width", "Largura Bollinger (%)"],
      ["bb_percent_b", "%B"],
      ["volume_avg20", "Volume médio 20"],
      ["relative_volume", "Volume relativo"],
    ],
  },
  {
    title: "Estrutura",
    keys: [
      ["high20", "Máxima 20"],
      ["low20", "Mínima 20"],
      ["higher_highs", "Topos ascendentes"],
      ["higher_lows", "Fundos ascendentes"],
      ["lower_highs", "Topos descendentes"],
      ["lower_lows", "Fundos descendentes"],
    ],
  },
];

function renderValue(v: unknown) {
  if (v === null || v === undefined) return <span className="text-muted-foreground">DADOS INSUFICIENTES</span>;
  if (typeof v === "boolean") return v ? "sim" : "não";
  if (typeof v === "number") return fmtNum(v, Math.abs(v) < 10 ? 4 : 2);
  return String(v);
}

function Auditoria() {
  const { isAdmin } = useAuth();
  const queryClient = useQueryClient();
  const runAnalysis = useServerFn(runAnalysisNow);
  const runOutcomes = useServerFn(runOutcomesNow);
  const [running, setRunning] = useState(false);
  const [runningOutcomes, setRunningOutcomes] = useState(false);
  const [symbol, setSymbol] = useState("PETR4");
  const [timeframe, setTimeframe] = useState<(typeof TIMEFRAMES)[number]>("1d");
  const [reportRunId, setReportRunId] = useState<string | null>(null);
  const [generatingPdf, setGeneratingPdf] = useState(false);

  const { data: analysisRuns } = useQuery({
    queryKey: ["audit-runs"],
    queryFn: async () => {
      const { data } = await supabase
        .from("analysis_runs")
        .select("id, started_at, finished_at, engine_version, status, combinations_analyzed, technical_signals, valid_setups, statistical_edge, regime_compatible, risk_accepted, high_confidence, approved, details")
        .not("trigger", "like", "us_%")
        .order("started_at", { ascending: false })
        .limit(20);
      return (data ?? []) as AuditRunReport[];
    },
  });

  const reportRun = analysisRuns?.find((run) => run.id === reportRunId) ?? analysisRuns?.[0] ?? null;
  const reportCandidates = reportRun ? auditCandidates(reportRun) : [];
  const reportReasons = useMemo(() => frequentReasons(reportCandidates), [reportCandidates]);

  const { data: assets } = useQuery({
    queryKey: ["audit-assets"],
    queryFn: async () => {
      const { data } = await supabase.from("assets").select("id, symbol, name").eq("is_active", true).order("symbol");
      return data ?? [];
    },
  });

  const asset = assets?.find((a) => a.symbol === symbol);

  const { data } = useQuery({
    enabled: !!asset,
    queryKey: ["audit", asset?.id, timeframe],
    queryFn: async () => {
      const assetId = asset!.id;
      const [candles, indicators, regime, signal, rejected] = await Promise.all([
        supabase
          .from("candles")
          .select("ts, open, high, low, close, volume, provider, ingested_at")
          .eq("asset_id", assetId)
          .eq("timeframe", timeframe)
          .order("ts", { ascending: false })
          .limit(15),
        supabase
          .from("indicators")
          .select("ts, values, params, calc_version, computed_at")
          .eq("asset_id", assetId)
          .eq("timeframe", timeframe)
          .order("ts", { ascending: false })
          .limit(1),
        supabase
          .from("market_regimes")
          .select("ts, regime, confidence, details")
          .eq("asset_id", assetId)
          .eq("timeframe", timeframe)
          .order("ts", { ascending: false })
          .limit(1),
        supabase
          .from("signals")
          .select("*")
          .eq("asset_id", assetId)
          .eq("timeframe", timeframe)
          .order("generated_at", { ascending: false })
          .limit(1),
        supabase
          .from("rejected_candidates")
          .select("*")
          .eq("asset_id", assetId)
          .eq("timeframe", timeframe)
          .order("generated_at", { ascending: false })
          .limit(1),
      ]);
      return {
        candles: candles.data ?? [],
        indicator: indicators.data?.[0] ?? null,
        regime: regime.data?.[0] ?? null,
        signal: signal.data?.[0] ?? null,
        rejected: rejected.data?.[0] ?? null,
      };
    },
  });

  async function handleRun() {
    setRunning(true);
    try {
      const r = await runAnalysis({ data: {} });
      setReportRunId(r.runId);
      toast.success(`Análise ${r.engineVersion} concluída`, {
        description: `${r.indicatorsComputed} indicadores gravados · ${r.funnel['approved']} aprovado(s) de ${r.funnel['combinations_analyzed']} combinações`,
      });
      await queryClient.invalidateQueries();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao executar a análise");
    } finally {
      setRunning(false);
    }
  }

  async function handlePdf() {
    if (!reportRun) return;
    setGeneratingPdf(true);
    try {
      await downloadAuditPdf(reportRun);
      toast.success("Relatório em PDF gerado");
    } catch {
      toast.error("Não foi possível gerar o PDF.");
    } finally {
      setGeneratingPdf(false);
    }
  }

  async function handleOutcomes() {
    setRunningOutcomes(true);
    try {
      const r = await runOutcomes();
      toast.success("Outcome Engine concluído", {
        description: `${r.enrolled} novos candidatos inscritos · ${r.evaluated} avaliados · ${r.closed} encerrados`,
      });
      await queryClient.invalidateQueries();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao executar o Outcome Engine");
    } finally {
      setRunningOutcomes(false);
    }
  }

  const values = (data?.indicator?.values ?? null) as IndicatorValues | null;
  const missing = (values?.["missing"] as string[] | undefined) ?? [];
  // A decisão mais recente pode ter sido um sinal registrado ou uma rejeição.
  const sig = data?.signal ?? null;
  const rej = data?.rejected ?? null;
  const latestIsSignal =
    sig && (!rej || new Date(sig.generated_at).getTime() >= new Date(rej.generated_at).getTime());
  const decision = latestIsSignal ? sig : rej;
  const snapshot = (decision?.indicators_snapshot ?? null) as Record<string, unknown> | null;
  const explanation = (sig?.explanation ?? null) as
    | { favorable?: { label: string; detail: string }[]; adverse?: { label: string; detail: string }[]; verdict_reason?: string; risk_engine?: { reasons: string[] }; risk_gate?: { reasons: string[] } }
    | null;
  const mtf = (snapshot?.["multi_timeframe"] ?? []) as { timeframe: string; bias: string; detail: string }[];
  const protectionNotes = (snapshot?.["protection_notes"] ?? []) as string[];
  const missingComponents = (snapshot?.["missing_components"] ?? []) as string[];

  const evidence = ((data?.regime?.details as { evidence?: { label: string; value: string; supports: string }[] } | null)?.evidence ?? []) as {
    label: string;
    value: string;
    supports: string;
  }[];

  return (
    <AppShell>
      <PageHeader
        title="Analytics Audit"
        subtitle="Auditoria manual do raciocínio do motor. Tudo abaixo vem dos candles reais armazenados — quando falta histórico, o campo mostra DADOS INSUFICIENTES em vez de um valor inventado."
      />

      {reportRun && (
        <Panel
          title="Relatório simples da última análise"
          action={
            <Button size="sm" variant="outline" onClick={handlePdf} disabled={generatingPdf}>
              <Download className="size-4" />
              {generatingPdf ? "Gerando..." : "Gerar PDF"}
            </Button>
          }
          className="mb-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3">
            <div>
              <p className={`text-base font-semibold ${reportRun.approved > 0 ? "text-success" : "text-warning"}`}>
                {auditConclusion(reportRun)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {fmtDateTime(reportRun.finished_at ?? reportRun.started_at)} · Engine {reportRun.engine_version}
              </p>
            </div>
            {(analysisRuns?.length ?? 0) > 1 && (
              <select
                value={reportRun.id}
                onChange={(event) => setReportRunId(event.target.value)}
                aria-label="Escolher análise anterior"
                className="rounded-md border border-border bg-card px-3 py-1.5 text-xs"
              >
                {analysisRuns?.map((run) => (
                  <option key={run.id} value={run.id}>
                    {new Date(run.started_at).toLocaleString("pt-BR")}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <ReportMetric label="Combinações examinadas" value={reportRun.combinations_analyzed} />
            <ReportMetric label="Sinais técnicos" value={reportRun.technical_signals} />
            <ReportMetric label="Setups válidos" value={reportRun.valid_setups} />
            <ReportMetric label="Aprovados" value={reportRun.approved} />
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div>
              <h3 className="text-sm font-medium">Em palavras simples</h3>
              <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
                <li>{reportRun.statistical_edge} passaram pelo teste de histórico estatístico.</li>
                <li>{reportRun.regime_compatible} estavam em um cenário de mercado compatível.</li>
                <li>{reportRun.risk_accepted} passaram pela análise de risco.</li>
                <li>{insufficientCount(reportRun)} combinações não tinham dados suficientes.</li>
              </ul>
            </div>
            <div>
              <h3 className="text-sm font-medium">Principais motivos de bloqueio ou ressalva</h3>
              {reportReasons.length === 0 ? (
                <p className="mt-2 text-sm text-muted-foreground">Nenhum motivo foi registrado nesta rodada.</p>
              ) : (
                <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
                  {reportReasons.map((item) => (
                    <li key={item.reason}>
                      <span className="num text-foreground">{item.count}×</span> {item.reason}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          <p className="mt-4 border-t border-border pt-3 text-xs text-muted-foreground">
            Este relatório explica a decisão do motor nesta rodada. Não mede lucro futuro e não é recomendação de investimento.
          </p>
        </Panel>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <select
          value={symbol}
          onChange={(e) => setSymbol(e.target.value)}
          className="rounded-md border border-border bg-card px-3 py-1.5 text-sm"
        >
          {assets?.map((a) => (
            <option key={a.id} value={a.symbol}>
              {a.symbol}
            </option>
          ))}
        </select>
        <div className="flex gap-1">
          {TIMEFRAMES.map((t) => (
            <Button key={t} size="sm" variant={t === timeframe ? "default" : "outline"} onClick={() => setTimeframe(t)}>
              {t}
            </Button>
          ))}
        </div>
        {isAdmin && (
          <Button size="sm" variant="secondary" onClick={handleRun} disabled={running} className="ml-auto">
            {running ? "Analisando..." : "Rodar análise agora"}
          </Button>
        )}
        {isAdmin && (
          <Button size="sm" variant="outline" onClick={handleOutcomes} disabled={runningOutcomes}>
            {runningOutcomes ? "Apurando..." : "Rodar Outcome Engine"}
          </Button>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Regime detectado"
          value={data?.regime ? REGIME_LABELS[data.regime.regime] ?? data.regime.regime : "—"}
          hint={data?.regime ? `Confiança ${fmtNum(Number(data.regime.confidence), 0)}% · ${fmtDateTime(data.regime.ts)}` : "Sem leitura"}
        />
        <Stat
          label="Opportunity Score"
          value={decision ? fmtNum(Number(latestIsSignal ? sig!.score : rej!.opportunity_score), 0) : "—"}
          tone={decision ? scoreTone(Number(latestIsSignal ? sig!.score : rej!.opportunity_score)) : ""}
          hint={decision?.setup_id ? "Com setup identificado" : "Sem setup"}
        />
        <Stat
          label="Protection Score"
          value={decision?.protection_score === null || decision === null ? "—" : fmtNum(Number(decision.protection_score), 0)}
          tone={protectionTone(decision?.protection_score === null || decision === undefined ? null : Number(decision?.protection_score))}
          hint="Métrica interna, não é garantia"
        />
        <Stat
          label="Confiança"
          value={decision?.confidence_grade ?? "—"}
          tone={confidenceTone(decision?.confidence_grade)}
          hint={decision ? `N = ${decision.sample_size}` : "Sem amostra"}
        />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel title="Decisão registrada">
          {!decision ? (
            <EmptyState text="Nenhuma decisão registrada para este ativo/timeframe. Rode a análise para gerar." />
          ) : (
            <div className="space-y-3 text-sm">
              <div className={`num text-lg font-semibold ${verdictTone(latestIsSignal ? sig!.verdict : "REJEITADO")}`}>
                {latestIsSignal ? sig!.verdict ?? "—" : "REJEITADO"}
              </div>
              <div className="grid gap-1 text-xs">
                <KV k="Candle da decisão" v={fmtDateTime(decision.generated_at)} />
                <KV k="Preço no momento" v={fmtNum(Number(decision.price))} />
                <KV k="Direção" v={String(decision.direction).toUpperCase()} />
                <KV k="Stop / alvo" v={`${fmtNum(Number(decision.stop_price))} / ${fmtNum(Number(decision.target_price))}`} />
                <KV k="Risco/retorno" v={decision.risk_reward ? `1:${fmtNum(Number(decision.risk_reward))}` : "—"} />
                <KV k="Versão do Engine" v={decision.engine_version} />
                <KV k="Versão dos indicadores" v={String((decision.params_snapshot as Record<string, unknown>)?.["indicator_version"] ?? "—")} />
                <KV k="Versão dos parâmetros/score" v={String((decision.params_snapshot as Record<string, unknown>)?.["score_version"] ?? "—")} />
                {!latestIsSignal && (
                  <KV k="Etapa da rejeição" v={REJECTION_STAGE_LABELS[rej!.rejected_stage] ?? rej!.rejected_stage} />
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {latestIsSignal
                  ? explanation?.verdict_reason ?? (sig!.gate_reasons ?? []).join(" · ")
                  : (rej!.rejection_reasons ?? []).join(" · ")}
              </p>
            </div>
          )}
        </Panel>

        <Panel title="Análise multi-timeframe (calculada agora)">
          {mtf.length === 0 ? (
            <EmptyState text="Sem leitura multi-timeframe registrada nesta decisão." />
          ) : (
            <ul className="space-y-2 text-sm">
              {mtf.map((m) => (
                <li key={m.timeframe} className="flex items-start justify-between gap-3">
                  <span className="num uppercase">{m.timeframe}</span>
                  <span className="flex-1 text-right">
                    {m.bias}
                    <span className="block text-xs text-muted-foreground">{m.detail}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel title={`Fatores favoráveis${latestIsSignal ? "" : " (não disponíveis nesta rejeição)"}`}>
          <FactorList
            items={latestIsSignal ? explanation?.favorable ?? [] : []}
            empty="Este candidato foi rejeitado antes de gerar sinal: a lista de fatores favoráveis/contrários só é gravada em sinais registrados. Veja acima o motivo da rejeição."
          />
        </Panel>
        <Panel title="Fatores contrários (Protection Engine)">
          <FactorList
            items={latestIsSignal ? explanation?.adverse ?? [] : []}
            empty="Sem lista de fatores contrários gravada para esta rejeição."
          />
        </Panel>
      </div>

      <div className="mt-4">
        <Panel title="Dimensões não avaliadas nesta decisão">
          {protectionNotes.length === 0 && missingComponents.length === 0 ? (
            <EmptyState text="Todas as dimensões do Protection Engine e todos os subscores tinham dado disponível nesta decisão." />
          ) : (
            <ul className="space-y-2 text-sm">
              {protectionNotes.map((n, i) => (
                <li key={`n${i}`} className="text-muted-foreground">
                  {n}
                </li>
              ))}
              {missingComponents.length > 0 && (
                <li className="text-muted-foreground">
                  Subscores sem dado suficiente (excluídos da média, não penalizados): {missingComponents.join(", ")}.
                </li>
              )}
            </ul>
          )}
          <p className="mt-2 text-xs text-muted-foreground">
            Uma dimensão não avaliada não gera penalidade — o Protection Score pode ficar mais alto por ausência de
            avaliação, e não por ausência de risco.
          </p>
        </Panel>
      </div>


      <div className="mt-4">
        <Panel title="Evidências do regime">
          {evidence.length === 0 ? (
            <EmptyState text="Sem evidências registradas — regime não classificado por falta de histórico." />
          ) : (
            <ul className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
              {evidence.map((e, i) => (
                <li key={i} className="rounded-md border border-border/60 p-2">
                  <div className="label-caps">{e.label}</div>
                  <div className="num">{e.value}</div>
                  <div className="text-xs text-muted-foreground">{e.supports}</div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <div className="mt-4">
        <Panel title="Subscores do sinal">
          {!latestIsSignal ? (
            <EmptyState text="A decisão mais recente foi uma rejeição — os subscores dela ficam no snapshot abaixo." />
          ) : (
            <SubScores signalId={sig!.id} />
          )}
        </Panel>
      </div>

      <div className="mt-4">
        <Panel
          title={`Indicadores calculados${data?.indicator ? ` · ${data.indicator.calc_version} · candle ${fmtDateTime(data.indicator.ts)}` : ""}`}
        >
          {!values ? (
            <EmptyState text="Nenhum indicador calculado para este ativo/timeframe ainda." />
          ) : (
            <>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                {INDICATOR_GROUPS.map((g) => (
                  <div key={g.title}>
                    <div className="label-caps mb-2">{g.title}</div>
                    <ul className="space-y-1 text-xs">
                      {g.keys.map(([key, label]) => (
                        <li key={key} className="flex justify-between gap-2">
                          <span className="text-muted-foreground">{label}</span>
                          <span className="num">{renderValue(values[key])}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-xs text-muted-foreground">
                Calculado em {fmtDateTime(data?.indicator?.computed_at)} · parâmetros:{" "}
                {JSON.stringify(data?.indicator?.params)}
              </p>
              {missing.length > 0 && (
                <p className="mt-2 text-xs text-warning">
                  Componentes sem histórico suficiente: {missing.join(", ")}.
                </p>
              )}
            </>
          )}
        </Panel>
      </div>

      <div className="mt-4">
        <Panel title="Últimos candles usados (somente candles fechados)">
          {(data?.candles.length ?? 0) === 0 ? (
            <EmptyState text="Sem candles armazenados para este ativo/timeframe." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="label-caps border-b border-border text-left">
                    <th className="pb-2">Timestamp</th>
                    <th className="pb-2">Abertura</th>
                    <th className="pb-2">Máxima</th>
                    <th className="pb-2">Mínima</th>
                    <th className="pb-2">Fechamento</th>
                    <th className="pb-2">Volume</th>
                    <th className="pb-2">Fonte</th>
                  </tr>
                </thead>
                <tbody>
                  {data?.candles.map((c) => (
                    <tr key={c.ts} className="border-b border-border/60 last:border-0">
                      <td className="py-1.5 text-muted-foreground">{fmtDateTime(c.ts)}</td>
                      <td className="num py-1.5">{fmtNum(Number(c.open))}</td>
                      <td className="num py-1.5">{fmtNum(Number(c.high))}</td>
                      <td className="num py-1.5">{fmtNum(Number(c.low))}</td>
                      <td className="num py-1.5">{fmtNum(Number(c.close))}</td>
                      <td className="num py-1.5">{Number(c.volume).toLocaleString("pt-BR")}</td>
                      <td className="py-1.5 text-muted-foreground">{c.provider ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>

      <div className="mt-4">
        <Panel title="Snapshot exato usado na decisão (auditoria)">
          {!snapshot ? (
            <EmptyState text="Sem snapshot registrado." />
          ) : (
            <pre className="max-h-96 overflow-auto rounded-md bg-muted/40 p-3 text-[11px] leading-relaxed">
              {JSON.stringify(snapshot, null, 2)}
            </pre>
          )}
        </Panel>
      </div>
    </AppShell>
  );
}

function KV({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-muted-foreground">{k}</span>
      <span className="num">{v}</span>
    </div>
  );
}

function ReportMetric({ label, value }: { label: string; value: number }) {
  return (
    <div className="border-l-2 border-primary pl-3">
      <div className="label-caps">{label}</div>
      <div className="num mt-1 text-xl font-semibold">{value}</div>
    </div>
  );
}

function FactorList({ items, empty }: { items: { label: string; detail: string }[]; empty: string }) {
  if (items.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="space-y-1.5 text-sm">
      {items.map((f, i) => (
        <li key={i}>
          <span>{FACTOR_LABELS[f.label] ?? f.label}</span>
          {f.detail && <span className="block text-xs text-muted-foreground">{f.detail}</span>}
        </li>
      ))}
    </ul>
  );
}

function SubScores({ signalId }: { signalId: string }) {
  const { data } = useQuery({
    queryKey: ["audit-scores", signalId],
    queryFn: async () => {
      const { data } = await supabase
        .from("signal_scores")
        .select("factor, score, weight")
        .eq("signal_id", signalId);
      return data ?? [];
    },
  });
  if (!data || data.length === 0) return <EmptyState text="Sem subscores registrados." />;
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {data.map((s) => (
        <li key={s.factor}>
          <div className="flex justify-between text-sm">
            <span>{FACTOR_LABELS[s.factor] ?? s.factor}</span>
            <span className="num">{fmtNum(Number(s.score), 0)}</span>
          </div>
          <div className="mt-1 h-1.5 rounded bg-muted">
            <div className="h-1.5 rounded bg-primary" style={{ width: `${Math.min(100, Number(s.score))}%` }} />
          </div>
          <div className="mt-1 text-xs text-muted-foreground">peso {fmtNum(Number(s.weight), 0)}%</div>
        </li>
      ))}
    </ul>
  );
}
