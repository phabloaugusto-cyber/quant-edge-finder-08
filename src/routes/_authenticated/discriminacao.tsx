import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight } from "lucide-react";
import { AppShell, PageHeader, Panel, Stat } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { getDiscriminationReport } from "@/lib/discrimination.functions";
import type { DiagnosticMetrics, DiagnosticSection, EvidenceLabel, IntradayPatternMetrics, IntradayPatternSection, IntradayPatternStatus } from "@/lib/discrimination.types";

export const Route = createFileRoute("/_authenticated/discriminacao")({
  head: () => ({
    meta: [
      { title: "Diagnóstico de Discriminação — Quant Terminal" },
      { name: "description", content: "Análise histórica do poder de discriminação dos fatores do Quant Terminal após controle do movimento do mercado." },
      { property: "og:title", content: "Diagnóstico de Discriminação — Quant Terminal" },
      { property: "og:description", content: "Relatório auditável de fatores, benchmarks e validação fora da amostra." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: DiscriminationPage,
});

const fmt = (value: number | null, digits = 2, suffix = "") => value === null || !Number.isFinite(value) ? "—" : `${value > 0 ? "+" : ""}${value.toFixed(digits)}${suffix}`;
const plain = (value: number | null, digits = 2) => value === null || !Number.isFinite(value) ? "—" : value.toFixed(digits);

const tone: Record<EvidenceLabel, string> = {
  "EVIDÊNCIA PROMISSORA": "text-success",
  "EVIDÊNCIA FRACA": "text-warning",
  "SEM EVIDÊNCIA CLARA": "text-muted-foreground",
  "EVIDÊNCIA EM SENTIDO OPOSTO": "text-destructive",
  "DADOS INSUFICIENTES": "text-muted-foreground",
};
const patternTone: Record<IntradayPatternStatus, string> = {
  "CANDIDATO PARA ACOMPANHAMENTO FUTURO": "text-success",
  "DESCRITIVO": "text-warning",
  "SEM EVIDÊNCIA": "text-muted-foreground",
};
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format;

function DiscriminationPage() {
  const getReport = useServerFn(getDiscriminationReport);
  const { data: report, isPending, error } = useQuery({
    queryKey: ["discrimination-report", "engine-1.0-five-year"],
    queryFn: () => getReport(),
    staleTime: 30 * 60 * 1000,
  });

  if (isPending) return <AppShell><PageHeader title="Diagnóstico de Discriminação" subtitle="Calculando benchmarks e separando Desenvolvimento de OOS…" /><Panel><p className="text-sm text-muted-foreground">Analisando todas as oportunidades independentes concluídas. Este cálculo pode levar alguns instantes.</p></Panel></AppShell>;
  if (error || !report) return <AppShell><PageHeader title="Diagnóstico de Discriminação" /><Panel><p role="alert" className="text-sm text-destructive">Não foi possível gerar o relatório: {error instanceof Error ? error.message : "dados indisponíveis"}.</p></Panel></AppShell>;

  const promising = [...report.factors, ...report.interactions].filter((section) => section.classification === "EVIDÊNCIA PROMISSORA");
  const opposite = report.factors.filter((section) => section.classification === "EVIDÊNCIA EM SENTIDO OPOSTO");
  const marketOnly = report.priorityGroups.filter((section) => section.groups.every((group) => (group.development.incrementalAsset ?? 0) <= 0 && (group.oos.incrementalAsset ?? 0) <= 0));

  return (
    <AppShell>
      <PageHeader title="Diagnóstico de Discriminação" subtitle="O que realmente separa oportunidades depois de descontar o movimento do próprio ativo e do BOVA11." />

      <Panel title="1. Resumo executivo" className="mb-4">
        {!report.audit.passed ? (
          <div className="flex items-start gap-3 text-destructive"><AlertTriangle className="mt-0.5 size-5 shrink-0" /><p className="text-sm font-medium">A auditoria temporal encontrou inconsistências. As classificações abaixo não devem ser usadas.</p></div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-start gap-3"><CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success" /><div><p className="font-semibold">ZERO LOOK-AHEAD DETECTADO</p><p className="text-sm text-muted-foreground">OOS foi usado apenas para verificar padrões definidos no Desenvolvimento.</p></div></div>
            <div className="grid gap-3 md:grid-cols-3">
              <SummaryPoint label="Possível informação incremental" text={promising.length ? promising.map((item) => item.title).join(" · ") : "Nenhum fator atingiu o critério mais rigoroso de replicação."} />
              <SummaryPoint label="Possível efeito do mercado" text={marketOnly.length ? marketOnly.map((item) => item.title).join(" · ") : "Nenhum dos três grupos prioritários ficou inteiramente abaixo do próprio ativo nos dois períodos."} />
              <SummaryPoint label="Sinal contrário no OOS" text={opposite.length ? opposite.map((item) => item.title).join(" · ") : "Nenhum fator individual com inversão material e precisa."} />
            </div>
          </div>
        )}
      </Panel>

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Oportunidades concluídas" value={String(report.sample.completed)} hint={`${report.sample.development} desenvolvimento · ${report.sample.oos} OOS`} />
        <Stat label="Sinais brutos" value={String(report.sample.rawSignals)} hint={`${report.sample.continuations} continuações excluídas do N principal`} />
        <Stat label="Benchmark do ativo" value={`${report.sample.benchmarkCoverage}/${report.sample.completed}`} hint="Janelas com comparação disponível" />
        <Stat label="Benchmark BOVA11" value={`${report.sample.bovaCoverage}/${report.sample.completed}`} hint={report.sample.ibovAvailable ? "IBOV também possui dados" : "IBOV indisponível; sem substituição"} />
      </div>

      <Panel title="2. Qualidade dos dados" className="mb-4">
        <div className="grid gap-4 text-sm md:grid-cols-2">
          <ul className="space-y-2 text-muted-foreground">
            <li><span className="num text-foreground">{report.sample.independent}</span> oportunidades independentes; <span className="num text-foreground">{report.sample.completed}</span> concluídas.</li>
            <li><span className="num text-foreground">{report.sample.overlapping}</span> oportunidades começaram enquanto outra ainda estava aberta.</li>
            <li>Maior concentração por ativo: <span className="num text-foreground">{plain(report.sample.largestAssetShare, 1)}%</span>.</li>
            <li>Maior concentração por timeframe: <span className="num text-foreground">{plain(report.sample.largestTimeframeShare, 1)}%</span>.</li>
          </ul>
          <ul className="space-y-2 text-muted-foreground">{report.unavailableFactors.map((item) => <li key={item}>{item}</li>)}</ul>
        </div>
      </Panel>

      <Panel title="3. Auditoria temporal" className="mb-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <AuditStat label="Decisões anteriores ao candle" value={report.audit.decisionsBeforeCandle} />
          <AuditStat label="Observações anteriores à decisão" value={report.audit.observationsBeforeDecision} />
          <AuditStat label="Outcomes anteriores ao sinal" value={report.audit.outcomesBeforeSignal} />
          <AuditStat label="Indicadores posteriores ao sinal" value={report.audit.indicatorsAfterSignal} />
          <AuditStat label="Registros sem vínculo" value={report.audit.unlinkedRecords} />
        </div>
      </Panel>

      <Panel title="4. Controle do efeito do mercado — grupos prioritários" className="mb-4">
        <p className="mb-3 text-sm text-muted-foreground">Os três grupos foram definidos antes deste diagnóstico. Resultado em R e retorno percentual permanecem separados.</p>
        <div className="space-y-3">{report.priorityGroups.map((section) => <SectionBlock key={section.key} section={section} defaultOpen />)}</div>
      </Panel>

      <Panel title="Pesquisa de sinais — 3 hipóteses registradas" className="mb-4">
        <div className="space-y-3">
          <div className="border-l-2 border-primary pl-3">
            <p className="text-sm font-medium text-foreground">{report.signalResearch.summary}</p>
            <p className="mt-1 text-xs text-muted-foreground">Regras fixadas em {new Date(report.signalResearch.registeredAt).toLocaleString("pt-BR")}. Foram testadas somente estas três hipóteses; o OOS não foi usado para escolher cortes.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <SummaryPoint label="Cobertura da força relativa" text={`${report.signalResearch.relativeStrengthCoverage}/${report.sample.completed} oportunidades com 20 candles anteriores do ativo e do BOVA11.`} />
            <SummaryPoint label="Leitura correta" text="Evidência promissora autoriza apenas acompanhamento futuro. Não é recomendação de compra nem altera os motores." />
          </div>
          <div className="space-y-2">{report.signalResearch.hypotheses.map((section) => <SectionBlock key={section.key} section={section} defaultOpen />)}</div>
        </div>
      </Panel>

      <Panel title="5. Fatores individuais" className="mb-4">
        <div className="space-y-2">{report.factors.map((section, index) => <SectionBlock key={section.key} section={section} defaultOpen={index === 0} />)}</div>
      </Panel>

      <Panel title="Padrões vencedores — 1h e 15m" className="mb-4">
        <div className="space-y-4">
          <div className="border-l-2 border-warning pl-3">
            <p className="text-sm font-medium text-foreground">Pesquisa intradiária ainda não confirmada</p>
            <p className="mt-1 text-xs text-muted-foreground">{report.winningPatterns.summary}</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <SummaryPoint label="Conta financeira" text={`${money(report.winningPatterns.capitalPerOccurrence)} por ocorrência, com ${plain(report.winningPatterns.costPct, 2)}% de custos estimados.`} />
            <SummaryPoint label="Leitura correta" text="O lucro passado identifica o que estudar; somente dados anteriores à entrada definem os grupos mostrados." />
          </div>
          {report.winningPatterns.studies.map((study) => <div key={study.timeframe} className="space-y-2">
            <div className="flex flex-wrap items-end justify-between gap-2 border-b border-border pb-2">
              <div><p className="text-lg font-semibold">Gráfico de {study.timeframe}</p><p className="text-xs text-muted-foreground">{study.winners} vencedoras · {study.losses} perdedoras · Desenvolvimento: {study.developmentN} · OOS: {study.oosN}</p></div>
              <span className="text-xs font-medium text-warning">Somente descoberta</span>
            </div>
            {study.sections.map((section, index) => <IntradayPatternBlock key={`${study.timeframe}-${section.key}`} section={section} defaultOpen={index === 0} />)}
          </div>)}
          <p className="text-xs text-muted-foreground">MFE, MAE, preço de saída e resultado futuro não foram usados para formar os grupos. Nenhum Engine, score, regra ou decisão histórica foi alterado.</p>
        </div>
      </Panel>

      <Panel title="6. Interações pré-especificadas" className="mb-4">
        <p className="mb-3 text-sm text-muted-foreground">Somente as oito interações justificadas na metodologia foram testadas. Não houve busca automática de combinações.</p>
        <div className="space-y-2">{report.interactions.map((section) => <SectionBlock key={section.key} section={section} />)}</div>
      </Panel>

      <Panel title="7. Opportunity Score e Protection Score" className="mb-4">
        <p className="mb-3 text-sm text-muted-foreground">Correlação próxima de zero indica ausência de relação linear. Correlação não prova causalidade.</p>
        <div className="overflow-x-auto"><table className="w-full min-w-[780px] text-sm"><thead><tr className="label-caps border-b border-border text-left"><th className="pb-2">Score</th><th className="pb-2 text-right">Desenv. × R</th><th className="pb-2 text-right">Desenv. × inc. ativo</th><th className="pb-2 text-right">Desenv. × inc. BOVA11</th><th className="pb-2 text-right">OOS × R</th><th className="pb-2 text-right">OOS × inc. ativo</th><th className="pb-2 text-right">OOS × inc. BOVA11</th></tr></thead><tbody>{report.scores.map((score) => <tr key={score.label} className="border-b border-border/60"><td className="py-2">{score.label}</td><td className="num text-right">{plain(score.developmentCorrelationR, 3)}</td><td className="num text-right">{plain(score.developmentCorrelationIncrementalAsset, 3)}</td><td className="num text-right">{plain(score.developmentCorrelationIncrementalBova, 3)}</td><td className="num text-right">{plain(score.oosCorrelationR, 3)}</td><td className="num text-right">{plain(score.oosCorrelationIncrementalAsset, 3)}</td><td className="num text-right">{plain(score.oosCorrelationIncrementalBova, 3)}</td></tr>)}</tbody></table></div>
      </Panel>

      <Panel title="8. Aprovadas × Rejeitadas" className="mb-4"><SectionBlock section={report.approvals} defaultOpen /></Panel>

      <Panel title="9. Desenvolvimento × OOS" className="mb-4">
        <p className="text-sm text-muted-foreground">Desenvolvimento contém {report.sample.development} oportunidades anteriores a {new Date(report.run.oosStart).toLocaleDateString("pt-BR")}. OOS contém {report.sample.oos}. As duas colunas nunca são combinadas para classificar um padrão.</p>
        <ul className="mt-3 space-y-2 text-sm text-muted-foreground">{report.criteria.map((item) => <li key={item}>{item}</li>)}</ul>
      </Panel>

      <Panel title="10. Valor incremental vs próprio ativo" className="mb-4">
        <p className="text-sm text-muted-foreground">A coluna “Inc. ativo” em cada tabela mostra retorno da oportunidade menos exposição passiva no mesmo ativo, direção, timeframe e janela. O intervalo de 95% mostra a incerteza da média.</p>
      </Panel>

      <Panel title="11. Valor incremental vs BOVA11" className="mb-4">
        <p className="text-sm text-muted-foreground">A coluna “Inc. BOVA11” usa o BOVA11 no mesmo timeframe e nos mesmos instantes. Há cobertura para {report.sample.bovaCoverage} de {report.sample.completed} oportunidades; casos sem candle correspondente permanecem indisponíveis.</p>
      </Panel>

      <Panel title="12. Limitações" className="mb-4"><ul className="space-y-2 text-sm text-muted-foreground">{report.limitations.map((item) => <li key={item}>{item}</li>)}</ul></Panel>

      <Panel title="13. Conclusão metodológica">
        <div className="space-y-2 text-sm text-muted-foreground">
          <p>Associação com resultado bruto, isoladamente, não é evidência de seleção. O relatório exige comparação contra o próprio ativo e confirmação fora da amostra.</p>
          <p>{promising.length ? `Apresentaram evidência incremental replicada pelos critérios definidos: ${promising.map((item) => item.title).join(", ")}.` : "Nenhum fator ou interação apresentou evidência incremental robusta e replicada pelos critérios definidos."}</p>
          <p>Opportunity Score e Protection Score devem ser lidos pelas correlações separadas acima; valores próximos de zero não sustentam discriminação incremental.</p>
          <p>A separação entre categorias de aprovação aparece na tabela própria e não deve ser julgada pelo retorno bruto sem considerar a coluna incremental.</p>
          <p className="font-medium text-foreground">Esta análise é diagnóstica e não altera nenhuma versão do Engine.</p>
          <p>Simulação histórica; não é recomendação de operação real.</p>
        </div>
      </Panel>
    </AppShell>
  );
}

function SummaryPoint({ label, text }: { label: string; text: string }) {
  return <div className="border-l-2 border-border pl-3"><p className="label-caps">{label}</p><p className="mt-1 text-sm text-muted-foreground">{text}</p></div>;
}

function AuditStat({ label, value }: { label: string; value: number }) {
  return <div><p className="label-caps">{label}</p><p className={`num mt-1 text-xl font-semibold ${value === 0 ? "text-success" : "text-destructive"}`}>{value}</p></div>;
}

function SectionBlock({ section, defaultOpen = false }: { section: DiagnosticSection; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="rounded-md border border-border">
      <Button variant="ghost" onClick={() => setOpen((value) => !value)} className="h-auto w-full justify-start rounded-md px-3 py-3 text-left">
        {open ? <ChevronDown className="size-4 shrink-0" /> : <ChevronRight className="size-4 shrink-0" />}
        <span className="min-w-0 flex-1"><span className="block font-medium">{section.title}</span><span className="block whitespace-normal text-xs font-normal text-muted-foreground">{section.description}</span></span>
        <span className={`hidden text-xs sm:block ${tone[section.classification]}`}>{section.classification}</span>
      </Button>
      {open && <div className="border-t border-border p-3"><div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs"><span className={tone[section.classification]}>{section.classification}</span><span className="text-muted-foreground">{section.replication}</span>{section.omittedSmallGroups ? <span className="text-muted-foreground">{section.omittedSmallGroups} grupos com N total abaixo de 10 omitidos</span> : null}</div><MetricTable section={section} /></div>}
    </section>
  );
}

function MetricTable({ section }: { section: DiagnosticSection }) {
  return <div className="overflow-x-auto"><table className="w-full min-w-[1480px] text-xs"><thead><tr className="label-caps border-b border-border text-left"><th className="pb-2">Grupo</th><th className="pb-2">Período</th><th className="pb-2 text-right">N</th><th className="pb-2 text-right">Exp. R</th><th className="pb-2 text-right">Win rate</th><th className="pb-2 text-right">Operação %</th><th className="pb-2 text-right">Ativo %</th><th className="pb-2 text-right">Inc. ativo</th><th className="pb-2 text-right">IC95% inc. ativo</th><th className="pb-2 text-right">BOVA11 %</th><th className="pb-2 text-right">Inc. BOVA11</th><th className="pb-2 text-right">IC95% inc. BOVA11</th><th className="pb-2 text-right">MAE R</th><th className="pb-2 text-right">MFE R</th></tr></thead><tbody>{section.groups.flatMap((group) => [["Desenvolvimento", group.development] as const, ["OOS", group.oos] as const].map(([period, metric]) => <MetricRow key={`${group.key}-${period}`} group={group.key} period={period} metric={metric} />))}</tbody></table></div>;
}

function MetricRow({ group, period, metric }: { group: string; period: string; metric: DiagnosticMetrics }) {
  return <tr className="border-b border-border/60"><td className="max-w-64 py-2 pr-3">{group}</td><td className="py-2 text-muted-foreground">{period}</td><td className={`num text-right ${metric.smallSample ? "text-warning" : ""}`}>{metric.n}{metric.smallSample ? "*" : ""}</td><td className="num text-right">{fmt(metric.expectancy, 3, "R")}</td><td className="num text-right">{fmt(metric.winRate, 1, "%")}</td><td className="num text-right">{fmt(metric.opportunityReturn, 3, "%")}</td><td className="num text-right">{fmt(metric.assetReturn, 3, "%")}</td><td className="num text-right">{fmt(metric.incrementalAsset, 3, " p.p.")}</td><td className="num text-right">{metric.incrementalAssetCiLow === null ? "—" : `${fmt(metric.incrementalAssetCiLow, 2)} a ${fmt(metric.incrementalAssetCiHigh, 2)}`}</td><td className="num text-right">{fmt(metric.bovaReturn, 3, "%")}</td><td className="num text-right">{fmt(metric.incrementalBova, 3, " p.p.")}</td><td className="num text-right">{metric.incrementalBovaCiLow === null ? "—" : `${fmt(metric.incrementalBovaCiLow, 2)} a ${fmt(metric.incrementalBovaCiHigh, 2)}`}</td><td className="num text-right">{fmt(metric.mae, 2, "R")}</td><td className="num text-right">{fmt(metric.mfe, 2, "R")}</td></tr>;
}

function IntradayPatternBlock({ section, defaultOpen = false }: { section: IntradayPatternSection; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return <section className="rounded-md border border-border">
    <Button variant="ghost" onClick={() => setOpen((value) => !value)} className="h-auto w-full justify-start rounded-md px-3 py-3 text-left">
      {open ? <ChevronDown className="size-4 shrink-0" /> : <ChevronRight className="size-4 shrink-0" />}
      <span className="min-w-0 flex-1"><span className="block font-medium">{section.title}</span><span className="block whitespace-normal text-xs font-normal text-muted-foreground">{section.description}</span></span>
    </Button>
    {open ? <div className="border-t border-border p-3"><IntradayPatternTable section={section} /></div> : null}
  </section>;
}

function IntradayPatternTable({ section }: { section: IntradayPatternSection }) {
  return <div className="overflow-x-auto"><table className="w-full min-w-[1220px] text-xs"><thead><tr className="label-caps border-b border-border text-left"><th className="pb-2">Grupo observado antes da entrada</th><th className="pb-2 text-right">N</th><th className="pb-2 text-right">Vencedoras</th><th className="pb-2 text-right">Perdedoras</th><th className="pb-2 text-right">Acerto</th><th className="pb-2 text-right">Média R</th><th className="pb-2 text-right">Bruto</th><th className="pb-2 text-right">Custos</th><th className="pb-2 text-right">Líquido</th><th className="pb-2 text-right">Próprio ativo</th><th className="pb-2 text-right">Dif. ativo</th><th className="pb-2 text-right">BOVA11</th><th className="pb-2 text-right">Dif. BOVA11</th><th className="pb-2">Concentração</th><th className="pb-2">Leitura</th></tr></thead><tbody>{section.groups.map((group) => <IntradayPatternRow key={group.key} group={group.key} metric={group.metrics} />)}</tbody></table></div>;
}

function IntradayPatternRow({ group, metric }: { group: string; metric: IntradayPatternMetrics }) {
  return <tr className="border-b border-border/60"><td className="max-w-64 py-2 pr-3">{group}</td><td className={`num text-right ${metric.smallSample ? "text-warning" : ""}`}>{metric.n}{metric.smallSample ? "*" : ""}</td><td className="num text-right">{metric.wins}</td><td className="num text-right">{metric.losses}</td><td className="num text-right">{fmt(metric.winRate, 1, "%")}</td><td className="num text-right">{fmt(metric.avgR, 3, "R")}</td><td className="num text-right">{money(metric.grossProfit)}</td><td className="num text-right">{money(metric.estimatedCosts)}</td><td className={`num text-right ${metric.netProfit >= 0 ? "text-success" : "text-destructive"}`}>{money(metric.netProfit)}</td><td className="num text-right">{metric.ownAssetProfit === null ? "—" : money(metric.ownAssetProfit)}</td><td className="num text-right">{metric.incrementalOwnAsset === null ? "—" : money(metric.incrementalOwnAsset)}</td><td className="num text-right">{metric.bovaProfit === null ? "—" : money(metric.bovaProfit)}</td><td className="num text-right">{metric.incrementalBova === null ? "—" : money(metric.incrementalBova)}</td><td>{metric.dominantAsset ? `${metric.dominantAsset} · ${plain(metric.dominantAssetShare, 1)}%` : "—"}</td><td className={patternTone[metric.status]}>{metric.status}</td></tr>;
}