import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
import { AlertTriangle, ChevronDown, ChevronRight, CircleDollarSign, FlaskConical } from "lucide-react";
import { AppShell, PageHeader, Panel, Stat } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { getInvestmentSimulation } from "@/lib/investment-simulation.functions";
import { B3_COST_RATE } from "@/lib/simulation-policy";

export const Route = createFileRoute("/_authenticated/simulacao")({
  head: () => ({
    meta: [
      { title: "Investimentos Simulados — Quant Terminal" },
      { name: "description", content: "Simulação em reais das oportunidades históricas do Quant Terminal, com custos ajustáveis e comparações de mercado." },
      { property: "og:title", content: "Investimentos Simulados — Quant Terminal" },
      { property: "og:description", content: "Veja quanto R$ 100 por oportunidade teriam rendido após custos estimados." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: InvestmentSimulationPage,
});

type GroupChoice = "approved" | "rejected" | "both";
type SplitChoice = "all" | "development" | "oos";

interface Operation {
  id: string;
  symbol: string;
  decisionStatus: string;
  timeframe: string;
  generatedAt: string;
  rawReturnPct: number;
  targetMovePct: number | null;
  relativeStrength20: number | null;
  relativeVolume: number | null;
  ownAssetReturnPct: number;
  bovaReturnPct: number | null;
  split: "development" | "oos";
}

interface SimulationSummary {
  n: number;
  invested: number;
  grossProfit: number;
  totalCosts: number;
  netProfit: number;
  finalValue: number;
  netReturn: number;
  wins: number;
  losses: number;
  ownProfit: number;
  bovaProfit: number;
  bovaN: number;
}

interface ResearchHypothesis {
  key: string;
  title: string;
  description: string;
  condition: (operation: Operation, costPct: number) => boolean | null;
}

interface ResearchResult extends ResearchHypothesis {
  known: number;
  present: Operation[];
  absent: Operation[];
  dev: SimulationSummary;
  oos: SimulationSummary;
  absentDev: SimulationSummary;
  absentOos: SimulationSummary;
  verdict: string;
}

const APPROVED = ["APROVADO", "APROVADO COM RESSALVAS"];
const REJECTED = ["REJEITADO", "DADOS INSUFICIENTES"];
const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const money = (value: number) => brl.format(value);
const pct = (value: number | null) => value === null || !Number.isFinite(value) ? "—" : `${value > 0 ? "+" : ""}${value.toFixed(2)}%`;
const MIN_RESEARCH_N = 30;
const RESEARCH_HYPOTHESES: ResearchHypothesis[] = [
  {
    key: "viable-move",
    title: "Movimento economicamente viável",
    description: "O alvo planejado na decisão era pelo menos 3 vezes maior que o custo total configurado.",
    condition: (operation, costPct) => operation.targetMovePct === null ? null : operation.targetMovePct >= costPct * 3,
  },
  {
    key: "viable-strength",
    title: "Viabilidade + força relativa",
    description: "Além do alvo viável, o ativo superava o BOVA11 nos 20 candles anteriores, na direção da operação.",
    condition: (operation, costPct) => operation.targetMovePct === null || operation.relativeStrength20 === null ? null : operation.targetMovePct >= costPct * 3 && operation.relativeStrength20 > 0,
  },
  {
    key: "viable-strength-volume",
    title: "Viabilidade + força relativa + volume",
    description: "Reúne alvo viável, força relativa positiva e volume relativo de pelo menos 2 vezes a média.",
    condition: (operation, costPct) => operation.targetMovePct === null || operation.relativeStrength20 === null || operation.relativeVolume === null ? null : operation.targetMovePct >= costPct * 3 && operation.relativeStrength20 > 0 && operation.relativeVolume >= 2,
  },
];

function numberInput(value: string, fallback = 0) {
  const parsed = Number(value.replace(",", "."));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function groupOf(operation: Operation) {
  if (APPROVED.includes(operation.decisionStatus)) return "approved";
  if (REJECTED.includes(operation.decisionStatus)) return "rejected";
  return "other";
}

function InvestmentSimulationPage() {
  const getSimulation = useServerFn(getInvestmentSimulation);
  const [runId, setRunId] = useState<string | undefined>();
  const [group, setGroup] = useState<GroupChoice>("approved");
  const [split, setSplit] = useState<SplitChoice>("all");
  const [brokerage, setBrokerage] = useState("0");
  const [exchangeFee, setExchangeFee] = useState(String(B3_COST_RATE * 100 / 2).replace(".", ","));
  const [spread, setSpread] = useState("0");
  const [slippage, setSlippage] = useState("0");
  const [researchOpen, setResearchOpen] = useState(true);

  const { data, isPending, error } = useQuery({
    queryKey: ["investment-simulation", runId ?? "latest"],
    queryFn: () => getSimulation({ data: runId ? { runId } : {} }),
  });

  const costs = useMemo(() => ({
    brokerage: numberInput(brokerage),
    exchangeFee: numberInput(exchangeFee),
    spread: numberInput(spread),
    slippage: numberInput(slippage),
  }), [brokerage, exchangeFee, spread, slippage]);
  const totalCostPct = costs.exchangeFee * 2 + costs.spread + costs.slippage + costs.brokerage * 2;

  const operations = (data?.operations ?? []) as Operation[];
  const selected = operations.filter((operation) => {
    const operationGroup = groupOf(operation);
    const groupMatches = group === "both" ? operationGroup === "approved" || operationGroup === "rejected" : operationGroup === group;
    return groupMatches && (split === "all" || operation.split === split);
  });
  const researchUniverse = operations.filter((operation) => {
    const operationGroup = groupOf(operation);
    return group === "both" ? operationGroup === "approved" || operationGroup === "rejected" : operationGroup === group;
  });

  const summarize = (rows: Operation[]) => {
    const capitalPerOperation = 100;
    const variableCostPct = costs.exchangeFee * 2 + costs.spread + costs.slippage;
    const costPerOperation = costs.brokerage * 2 + capitalPerOperation * variableCostPct / 100;
    const grossProfit = rows.reduce((sum, row) => sum + capitalPerOperation * row.rawReturnPct / 100, 0);
    const totalCosts = rows.length * costPerOperation;
    const netProfit = grossProfit - totalCosts;
    const ownProfit = rows.reduce((sum, row) => sum + capitalPerOperation * row.ownAssetReturnPct / 100, 0);
    const withBova = rows.filter((row) => row.bovaReturnPct !== null);
    const bovaProfit = withBova.reduce((sum, row) => sum + capitalPerOperation * (row.bovaReturnPct ?? 0) / 100, 0);
    return {
      n: rows.length,
      invested: rows.length * capitalPerOperation,
      grossProfit,
      totalCosts,
      netProfit,
      finalValue: rows.length * capitalPerOperation + netProfit,
      netReturn: rows.length ? netProfit / (rows.length * capitalPerOperation) * 100 : 0,
      wins: rows.filter((row) => capitalPerOperation * row.rawReturnPct / 100 - costPerOperation > 0).length,
      losses: rows.filter((row) => capitalPerOperation * row.rawReturnPct / 100 - costPerOperation < 0).length,
      ownProfit,
      bovaProfit,
      bovaN: withBova.length,
    };
  };

  const summary = summarize(selected);
  const approvedSummary = summarize(operations.filter((operation) => groupOf(operation) === "approved" && (split === "all" || operation.split === split)));
  const rejectedSummary = summarize(operations.filter((operation) => groupOf(operation) === "rejected" && (split === "all" || operation.split === split)));
  const developmentSummary = summarize(selected.filter((operation) => operation.split === "development"));
  const oosSummary = summarize(selected.filter((operation) => operation.split === "oos"));
  const breakdown = useMemo(() => {
    const map = new Map<string, Operation[]>();
    for (const operation of selected) {
      const key = `${operation.symbol} · ${operation.timeframe}`;
      map.set(key, [...(map.get(key) ?? []), operation]);
    }
    return [...map.entries()].map(([key, rows]) => ({ key, ...summarize(rows) })).sort((a, b) => b.n - a.n);
  }, [selected, costs]);
  const research = RESEARCH_HYPOTHESES.map((hypothesis) => {
    const known = researchUniverse.filter((operation) => hypothesis.condition(operation, totalCostPct) !== null);
    const present = known.filter((operation) => hypothesis.condition(operation, totalCostPct) === true);
    const absent = known.filter((operation) => hypothesis.condition(operation, totalCostPct) === false);
    const dev = summarize(present.filter((operation) => operation.split === "development"));
    const oos = summarize(present.filter((operation) => operation.split === "oos"));
    const absentDev = summarize(absent.filter((operation) => operation.split === "development"));
    const absentOos = summarize(absent.filter((operation) => operation.split === "oos"));
    const verdict = dev.n < MIN_RESEARCH_N || oos.n < MIN_RESEARCH_N
      ? "Amostra insuficiente"
      : dev.netProfit > 0 && oos.netProfit > 0 && dev.netProfit > dev.ownProfit && oos.netProfit > oos.ownProfit && dev.netProfit > dev.bovaProfit && oos.netProfit > oos.bovaProfit
        ? "Replicou no OOS"
        : dev.netProfit > 0 && oos.netProfit <= 0 ? "Não replicou no OOS" : "Sem vantagem confirmada";
    return { ...hypothesis, known: known.length, present, absent, dev, oos, absentDev, absentOos, verdict };
  });

  if (isPending) return <AppShell><PageHeader title="Investimentos Simulados" subtitle="Convertendo os resultados históricos em valores financeiros…" /><Panel><p className="text-sm text-muted-foreground">Carregando oportunidades concluídas e comparações de mercado.</p></Panel></AppShell>;
  if (error || !data?.selectedRun) return <AppShell><PageHeader title="Investimentos Simulados" /><Panel><p role="alert" className="text-sm text-destructive">Não foi possível montar a simulação: {error instanceof Error ? error.message : "nenhum teste histórico concluído"}.</p></Panel></AppShell>;

  const resultTone = summary.netProfit > 0 ? "text-success" : summary.netProfit < 0 ? "text-destructive" : "text-muted-foreground";

  return (
    <AppShell>
      <PageHeader title="Investimentos Simulados" subtitle="Quanto R$ 100 em cada oportunidade histórica teriam virado após custos estimados." />

      <Panel title="1. Escolha da simulação" className="mb-4">
        <div className="grid gap-4 md:grid-cols-3">
          <div className="space-y-2 md:col-span-2">
            <Label htmlFor="run">Teste histórico</Label>
            <Select value={data.selectedRun.id} onValueChange={(value) => setRunId(value)}>
              <SelectTrigger id="run"><SelectValue /></SelectTrigger>
              <SelectContent>{data.runs.map((run) => <SelectItem key={run.id} value={run.id}>{run.label} · Engine {run.engine_version}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Período da amostra</Label>
            <Select value={split} onValueChange={(value) => setSplit(value as SplitChoice)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">Todos, separados no relatório</SelectItem><SelectItem value="development">Somente Desenvolvimento</SelectItem><SelectItem value="oos">Somente OOS</SelectItem></SelectContent>
            </Select>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant={group === "approved" ? "default" : "outline"} onClick={() => setGroup("approved")}>Aprovadas</Button>
          <Button variant={group === "rejected" ? "default" : "outline"} onClick={() => setGroup("rejected")}>Rejeitadas</Button>
          <Button variant={group === "both" ? "default" : "outline"} onClick={() => setGroup("both")}>Comparar ambas</Button>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">Cada oportunidade usa R$ 100 próprios. Não há reinvestimento nem divisão de uma carteira; por isso, o total destinado é R$ 100 × número de operações.</p>
      </Panel>

      <Panel title="2. Custos estimados" className="mb-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <CostField id="brokerage" label="Corretagem por ordem" value={brokerage} onChange={setBrokerage} suffix="R$" />
          <CostField id="exchange" label="Taxas por lado" value={exchangeFee} onChange={setExchangeFee} suffix="%" />
          <CostField id="spread" label="Spread total" value={spread} onChange={setSpread} suffix="%" />
          <CostField id="slippage" label="Diferença de execução" value={slippage} onChange={setSlippage} suffix="%" />
        </div>
        <p className="mt-3 text-xs text-muted-foreground">Premissa B3: 0,252% (25,2 bps) total na ida e volta, sem impostos; não é uma taxa de corretora verificada. Spread e diferença de execução adicionais começam em zero e podem ser ajustados.</p>
      </Panel>

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Total destinado" value={money(summary.invested)} hint={`${summary.n} oportunidades × R$ 100`} />
        <Stat label="Valor final estimado" value={money(summary.finalValue)} hint="Capital destinado + resultado após custos" tone={resultTone} />
        <Stat label="Lucro ou prejuízo" value={money(summary.netProfit)} hint={`${pct(summary.netReturn)} sobre o total destinado`} tone={resultTone} />
        <Stat label="Custos estimados" value={money(summary.totalCosts)} hint="Sem impostos" />
      </div>

      <Panel title="3. Resposta direta" className="mb-4">
        <div className="flex items-start gap-3">
          <CircleDollarSign className={`mt-0.5 size-5 shrink-0 ${resultTone}`} />
          <div>
            <p className={`text-lg font-semibold ${resultTone}`}>{summary.n === 0 ? "Não há operações concluídas neste recorte." : summary.netProfit > 0 ? `Teria dado lucro estimado de ${money(summary.netProfit)}.` : summary.netProfit < 0 ? `Teria dado prejuízo estimado de ${money(Math.abs(summary.netProfit))}.` : "O resultado estimado teria ficado no zero."}</p>
            <p className="mt-1 text-sm text-muted-foreground">Resultado bruto: {money(summary.grossProfit)}. Depois de {money(summary.totalCosts)} em custos estimados: {money(summary.netProfit)}. Foram {summary.wins} resultados positivos e {summary.losses} negativos após custos.</p>
          </div>
        </div>
      </Panel>

      <Panel title="4. Sistema versus alternativas" className="mb-4">
        <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-sm"><thead><tr className="label-caps border-b border-border text-left"><th className="pb-2">Cenário</th><th className="pb-2 text-right">N</th><th className="pb-2 text-right">Lucro/prejuízo</th><th className="pb-2 text-right">Valor final</th></tr></thead><tbody>
          <ComparisonRow label="Seguir o Engine após custos" n={summary.n} profit={summary.netProfit} base={summary.invested} />
          <ComparisonRow label="Mesmas operações, antes dos custos" n={summary.n} profit={summary.grossProfit} base={summary.invested} />
          <ComparisonRow label="Comprar e manter o próprio ativo na mesma janela" n={summary.n} profit={summary.ownProfit} base={summary.invested} />
          <ComparisonRow label="Comprar BOVA11 na mesma janela" n={summary.bovaN} profit={summary.bovaProfit} base={summary.bovaN * 100} />
        </tbody></table></div>
        <p className="mt-3 text-xs text-muted-foreground">As alternativas usam R$ 100 em cada uma das mesmas janelas. BOVA11 aparece somente quando existem candles correspondentes.</p>
      </Panel>

      <Panel title="5. Aprovadas versus rejeitadas" className="mb-4">
        <div className="grid gap-3 md:grid-cols-2">
          <ComparisonCard label="Aprovadas" summary={approvedSummary} />
          <ComparisonCard label="Rejeitadas (simulação contrafactual)" summary={rejectedSummary} />
        </div>
      </Panel>

      <Panel title="6. Desenvolvimento versus OOS" className="mb-4">
        <div className="grid gap-3 md:grid-cols-2">
          <ComparisonCard label="Desenvolvimento" summary={developmentSummary} />
          <ComparisonCard label="OOS — dados posteriores reservados" summary={oosSummary} />
        </div>
        <p className="mt-3 text-xs text-muted-foreground">Os períodos são exibidos separadamente. O OOS é a verificação mais importante porque não foi usado para formular as hipóteses.</p>
      </Panel>

      <Panel title="7. Por ativo e período gráfico" className="mb-4">
        <div className="overflow-x-auto"><table className="w-full min-w-[700px] text-sm"><thead><tr className="label-caps border-b border-border text-left"><th className="pb-2">Grupo</th><th className="pb-2 text-right">N</th><th className="pb-2 text-right">Resultado bruto</th><th className="pb-2 text-right">Custos</th><th className="pb-2 text-right">Resultado final</th><th className="pb-2 text-right">Retorno</th></tr></thead><tbody>{breakdown.map((row) => <tr key={row.key} className="border-b border-border/60"><td className="py-2">{row.key}</td><td className="num text-right">{row.n}</td><td className="num text-right">{money(row.grossProfit)}</td><td className="num text-right">{money(row.totalCosts)}</td><td className={`num text-right ${row.netProfit >= 0 ? "text-success" : "text-destructive"}`}>{money(row.netProfit)}</td><td className="num text-right">{pct(row.netReturn)}</td></tr>)}</tbody></table></div>
      </Panel>

      <Panel title="8. Pesquisa para lucro" className="mb-4">
        <Button variant="ghost" onClick={() => setResearchOpen((value) => !value)} className="h-auto w-full justify-start px-0 py-1 text-left">
          {researchOpen ? <ChevronDown className="size-4 shrink-0" /> : <ChevronRight className="size-4 shrink-0" />}
          <span className="min-w-0 flex-1"><span className="block font-medium">Três testes fixos de seletividade após custos</span><span className="block whitespace-normal text-xs font-normal text-muted-foreground">Procura menos operações com espaço financeiro maior, sem alterar os Engines.</span></span>
        </Button>
        {researchOpen ? <div className="mt-4 space-y-4 border-t border-border pt-4">
          <div className="flex items-start gap-3"><FlaskConical className="mt-0.5 size-5 shrink-0 text-primary" /><p className="text-sm text-muted-foreground">O custo total atual equivale a {pct(totalCostPct)} por operação de R$ 100. O grupo selecionado acima é analisado, mas Desenvolvimento e OOS permanecem separados.</p></div>
          {research.map((item) => <ResearchBlock key={item.key} item={item} universeN={researchUniverse.length} />)}
          <p className="text-xs text-muted-foreground">Os cortes foram registrados antes desta leitura: alvo ≥ 3× custos, força relativa positiva em 20 candles e volume ≥ 2×. Resultado positivo apenas indica candidato para acompanhamento futuro.</p>
        </div> : null}
      </Panel>

      <Panel title="9. O que esta conta não inclui">
        <div className="flex items-start gap-3"><AlertTriangle className="mt-0.5 size-5 shrink-0 text-warning" /><div className="space-y-2 text-sm text-muted-foreground"><p>Impostos e dividendos não estão incluídos. O imposto depende das suas outras operações, prejuízos acumulados, tipo de operação e regras vigentes.</p><p>Spread e diferença de execução são estimativas. Quantidades fracionárias foram usadas para que cada oportunidade receba exatamente R$ 100.</p><p>Esta é uma leitura histórica dos resultados já registrados, não uma promessa de retorno nem recomendação de investimento.</p><p className="font-medium text-foreground">Nenhum Engine, regra ou decisão histórica foi alterado.</p></div></div>
      </Panel>
    </AppShell>
  );
}

function CostField({ id, label, value, onChange, suffix }: { id: string; label: string; value: string; onChange: (value: string) => void; suffix: string }) {
  return <div className="space-y-2"><Label htmlFor={id}>{label}</Label><div className="relative"><Input id={id} inputMode="decimal" value={value} onChange={(event) => onChange(event.target.value)} className="pr-10" /><span className="absolute right-3 top-2 text-xs text-muted-foreground">{suffix}</span></div></div>;
}

function ComparisonRow({ label, n, profit, base }: { label: string; n: number; profit: number; base: number }) {
  return <tr className="border-b border-border/60"><td className="py-2">{label}</td><td className="num text-right">{n}</td><td className={`num text-right ${profit >= 0 ? "text-success" : "text-destructive"}`}>{money(profit)}</td><td className="num text-right">{money(base + profit)}</td></tr>;
}

function ComparisonCard({ label, summary }: { label: string; summary: SimulationSummary }) {
  const positive = summary.netProfit >= 0;
  return <div className="rounded-md border border-border p-4"><p className="label-caps">{label}</p><p className={`num mt-2 text-2xl font-semibold ${positive ? "text-success" : "text-destructive"}`}>{money(summary.netProfit)}</p><p className="mt-1 text-xs text-muted-foreground">{summary.n} operações · {money(summary.invested)} destinados · {pct(summary.netReturn)} após custos</p></div>;
}

function ResearchBlock({ item, universeN }: { item: ResearchResult; universeN: number }) {
  const reduction = universeN ? (1 - item.present.length / universeN) * 100 : 0;
  return <section className="rounded-md border border-border p-3">
    <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-medium">{item.title}</p><p className="mt-1 text-xs text-muted-foreground">{item.description}</p></div><span className={`text-xs font-medium ${item.verdict === "Replicou no OOS" ? "text-success" : item.verdict === "Não replicou no OOS" ? "text-destructive" : "text-warning"}`}>{item.verdict}</span></div>
    <p className="mt-2 text-xs text-muted-foreground">Condição presente em {item.present.length} de {item.known} casos comparáveis · redução de frequência de {reduction.toFixed(1)}% · condição ausente em {item.absent.length}.</p>
    <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[1040px] text-xs"><thead><tr className="label-caps border-b border-border text-left"><th className="pb-2">Grupo</th><th className="pb-2">Período</th><th className="pb-2 text-right">N</th><th className="pb-2 text-right">Bruto</th><th className="pb-2 text-right">Custos</th><th className="pb-2 text-right">Líquido</th><th className="pb-2 text-right">Média/op.</th><th className="pb-2 text-right">Vitórias</th><th className="pb-2 text-right">Próprio ativo</th><th className="pb-2 text-right">Dif. ativo</th><th className="pb-2 text-right">BOVA11</th><th className="pb-2 text-right">Dif. BOVA11</th><th className="pb-2 text-right">Custo máximo</th></tr></thead><tbody>
      <ResearchRow group="Presente" label="Desenvolvimento" summary={item.dev} />
      <ResearchRow group="Presente" label="OOS" summary={item.oos} />
      <ResearchRow group="Ausente" label="Desenvolvimento" summary={item.absentDev} />
      <ResearchRow group="Ausente" label="OOS" summary={item.absentOos} />
    </tbody></table></div>
  </section>;
}

function ResearchRow({ group, label, summary }: { group: string; label: string; summary: SimulationSummary }) {
  const average = summary.n ? summary.netProfit / summary.n : 0;
  const maxCost = summary.n ? summary.grossProfit / summary.n : 0;
  return <tr className="border-b border-border/60"><td className="py-2">{group}</td><td>{label}</td><td className={`num text-right ${summary.n < MIN_RESEARCH_N ? "text-warning" : ""}`}>{summary.n}{summary.n < MIN_RESEARCH_N ? "*" : ""}</td><td className="num text-right">{money(summary.grossProfit)}</td><td className="num text-right">{money(summary.totalCosts)}</td><td className={`num text-right ${summary.netProfit >= 0 ? "text-success" : "text-destructive"}`}>{money(summary.netProfit)}</td><td className="num text-right">{money(average)}</td><td className="num text-right">{summary.wins}/{summary.n}</td><td className="num text-right">{money(summary.ownProfit)}</td><td className="num text-right">{money(summary.netProfit - summary.ownProfit)}</td><td className="num text-right">{summary.bovaN ? money(summary.bovaProfit) : "—"}</td><td className="num text-right">{summary.bovaN ? money(summary.netProfit - summary.bovaProfit) : "—"}</td><td className="num text-right">{pct(maxCost)}</td></tr>;
}