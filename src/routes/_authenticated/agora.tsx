import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { Activity, BadgeDollarSign, Clock, Scale, TrendingDown, TrendingUp } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { AppShell, PageHeader, Panel, Stat } from "@/components/app-shell";
import { Badge } from "@/components/ui/badge";
import { fmtDateTime, fmtNum } from "@/lib/quant";

export const Route = createFileRoute("/_authenticated/agora")({
  head: () => ({
    meta: [
      { title: "Carteiras virtuais agora — Quant Terminal" },
      { name: "description", content: "Duas carteiras virtuais acompanham as melhores oportunidades disponíveis em cada ativo, incluindo aprovadas e rejeitadas." },
      { property: "og:title", content: "Carteiras virtuais agora — Quant Terminal" },
      { property: "og:description", content: "Comparação prospectiva entre a maior nota principal e um ranking transparente." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Agora,
});

type PortfolioKey = "opportunity_score" | "transparent_ranking";
type PortfolioTrade = {
  id: string;
  portfolio_key: PortfolioKey;
  source_type: "signal" | "rejected";
  decision_status: string;
  direction: "long" | "short" | "none";
  timeframe: string;
  generated_at: string;
  selected_at: string;
  status: "open" | "closed" | "cancelled";
  closed_at: string | null;
  entry_price: number;
  stop_price: number | null;
  target_price: number | null;
  exit_price: number | null;
  capital: number;
  opportunity_score: number | null;
  protection_score: number | null;
  confidence_grade: string | null;
  sample_size: number;
  risk_reward: number | null;
  ranking_score: number;
  rank_in_cycle: number;
  ranking_details: unknown;
  gross_result: number | null;
  estimated_costs: number | null;
  net_result: number | null;
  final_value: number | null;
  outcome: string | null;
  assets: { symbol: string; name: string | null } | null;
};

const PORTFOLIOS: { key: PortfolioKey; title: string; description: string; icon: typeof Activity }[] = [
  {
    key: "opportunity_score",
    title: "Carteira A · Maior Opportunity Score",
    description: "Escolhe, em cada ativo, a oportunidade com a maior nota principal do ciclo.",
    icon: TrendingUp,
  },
  {
    key: "transparent_ranking",
    title: "Carteira B · Ranking transparente",
    description: "40% oportunidade, 25% proteção, 20% confiança/amostra e 15% risco/retorno.",
    icon: Scale,
  },
];

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

async function loadPortfolios(): Promise<PortfolioTrade[]> {
  const { data, error } = await supabase
    .from("virtual_portfolio_trades")
    .select("*, assets(symbol, name)")
    .order("selected_at", { ascending: false })
    .limit(200);
  if (error) throw error;
  return (data ?? []) as unknown as PortfolioTrade[];
}

function summary(rows: PortfolioTrade[]) {
  const closed = rows.filter((row) => row.status === "closed");
  const net = closed.reduce((sum, row) => sum + Number(row.net_result ?? 0), 0);
  return {
    open: rows.filter((row) => row.status === "open").length,
    closed: closed.length,
    invested: closed.reduce((sum, row) => sum + Number(row.capital), 0),
    finalValue: closed.reduce((sum, row) => sum + Number(row.final_value ?? row.capital), 0),
    net,
    wins: closed.filter((row) => Number(row.net_result) > 0).length,
    losses: closed.filter((row) => Number(row.net_result) < 0).length,
  };
}

function TradeCard({ trade }: { trade: PortfolioTrade }) {
  const long = trade.direction === "long";
  const approved = trade.source_type === "signal";
  const details = trade.ranking_details && typeof trade.ranking_details === "object"
    ? trade.ranking_details as Record<string, unknown>
    : {};

  return (
    <article className="rounded-md border border-border bg-surface-2/40 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          {long ? <TrendingUp className="mt-0.5 size-5 text-success" /> : <TrendingDown className="mt-0.5 size-5 text-destructive" />}
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold">{trade.assets?.symbol ?? "—"} · {long ? "Compra" : "Venda"}</h3>
              <Badge variant={approved ? "default" : "outline"}>{approved ? "Aprovada" : "Rejeitada pelo filtro"}</Badge>
              <Badge variant="secondary">{trade.status === "open" ? "Em andamento" : "Concluída"}</Badge>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {trade.timeframe} · decisão {fmtDateTime(trade.generated_at)} · escolhida {fmtDateTime(trade.selected_at)}
            </p>
          </div>
        </div>
        <div className="text-right">
          <p className="num text-lg font-semibold">{brl.format(Number(trade.capital))}</p>
          <p className="text-xs text-muted-foreground">valor virtual inicial</p>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <Metric label="Entrada" value={brl.format(Number(trade.entry_price))} />
        <Metric label="Stop" value={trade.stop_price === null ? "—" : brl.format(Number(trade.stop_price))} />
        <Metric label="Alvo" value={trade.target_price === null ? "—" : brl.format(Number(trade.target_price))} />
        <Metric label="Nota da carteira" value={`${fmtNum(Number(trade.ranking_score), 1)}/100`} />
        <Metric label="Opportunity" value={fmtNum(trade.opportunity_score, 1)} />
        <Metric label="Protection" value={fmtNum(trade.protection_score, 1)} />
        <Metric label="Confiança" value={`${trade.confidence_grade ?? "—"} · N=${trade.sample_size}`} />
        <Metric label="Risco/retorno" value={trade.risk_reward === null ? "—" : `${fmtNum(trade.risk_reward, 2)}:1`} />
      </div>

      {trade.status === "closed" && (
        <div className="mt-4 grid grid-cols-2 gap-3 border-t border-border pt-3 text-sm sm:grid-cols-4">
          <Metric label="Bruto" value={brl.format(Number(trade.gross_result ?? 0))} tone={Number(trade.gross_result) >= 0 ? "text-success" : "text-destructive"} />
          <Metric label="Custos estimados" value={`−${brl.format(Number(trade.estimated_costs ?? 0))}`} />
          <Metric label="Líquido" value={brl.format(Number(trade.net_result ?? 0))} tone={Number(trade.net_result) >= 0 ? "text-success" : "text-destructive"} />
          <Metric label="Valor final" value={brl.format(Number(trade.final_value ?? trade.capital))} />
        </div>
      )}

      <p className="mt-3 text-xs text-muted-foreground">
        {trade.portfolio_key === "opportunity_score"
          ? `Escolhida pela maior nota principal disponível no ativo. Posição ${trade.rank_in_cycle} no ciclo.`
          : `Escolhida pelo ranking fixo e transparente. Valores ausentes contam zero. Versão ${String(details["version"] ?? "v1")}.`}
      </p>
    </article>
  );
}

function Metric({ label, value, tone = "" }: { label: string; value: string; tone?: string }) {
  return <div><p className="text-xs text-muted-foreground">{label}</p><p className={`num font-medium ${tone}`}>{value}</p></div>;
}

function Agora() {
  const queryClient = useQueryClient();
  const { data = [], dataUpdatedAt, isPending, error } = useQuery({
    queryKey: ["virtual-portfolios"],
    queryFn: loadPortfolios,
    refetchInterval: 30_000,
  });

  useEffect(() => {
    const channel = supabase
      .channel("virtual-portfolios")
      .on("postgres_changes", { event: "*", schema: "public", table: "virtual_portfolio_trades" }, () => {
        void queryClient.invalidateQueries({ queryKey: ["virtual-portfolios"] });
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [queryClient]);

  return (
    <AppShell>
      <PageHeader title="Melhores oportunidades agora" subtitle="Duas carteiras virtuais com R$ 100 por operação comparam critérios diferentes, sem usar dinheiro real." />
      <div className="mb-5 flex items-center gap-2 text-xs text-muted-foreground">
        <Clock className="size-3.5" /> Atualizado às {new Date(dataUpdatedAt).toLocaleTimeString("pt-BR")} · atualização automática
      </div>

      {error && <Panel><p role="alert" className="text-sm text-destructive">Não foi possível carregar as carteiras: {error instanceof Error ? error.message : "erro desconhecido"}.</p></Panel>}
      {isPending && <Panel><p className="text-sm text-muted-foreground">Carregando as carteiras virtuais…</p></Panel>}

      {!isPending && !error && (
        <div className="grid gap-5 xl:grid-cols-2">
          {PORTFOLIOS.map((portfolio) => {
            const rows = data.filter((row) => row.portfolio_key === portfolio.key);
            const totals = summary(rows);
            const open = rows.filter((row) => row.status === "open");
            const recentClosed = rows.filter((row) => row.status === "closed").slice(0, 5);
            const Icon = portfolio.icon;
            return (
              <section key={portfolio.key} className="space-y-4">
                <div className="border-b border-border pb-3">
                  <div className="flex items-center gap-2"><Icon className="size-5 text-primary" /><h2 className="text-lg font-semibold">{portfolio.title}</h2></div>
                  <p className="mt-1 text-sm text-muted-foreground">{portfolio.description}</p>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Stat label="Em andamento" value={String(totals.open)} />
                  <Stat label="Concluídas" value={String(totals.closed)} hint={`${totals.wins} ganhos · ${totals.losses} perdas`} />
                  <Stat label="Resultado líquido" value={brl.format(totals.net)} tone={totals.net > 0 ? "text-success" : totals.net < 0 ? "text-destructive" : ""} />
                  <Stat label="Valor final" value={brl.format(totals.finalValue)} hint={totals.closed ? `de ${brl.format(totals.invested)} destinados` : "aguardando conclusões"} />
                </div>

                <Panel title="Posições abertas">
                  {open.length === 0 ? (
                    <div className="py-6 text-center"><Activity className="mx-auto size-7 text-muted-foreground" /><p className="mt-2 text-sm text-muted-foreground">Nenhuma posição aberta ainda. A próxima análise escolherá automaticamente.</p></div>
                  ) : <div className="space-y-3">{open.map((trade) => <TradeCard key={trade.id} trade={trade} />)}</div>}
                </Panel>

                <Panel title="Últimas concluídas">
                  {recentClosed.length === 0 ? <p className="py-4 text-center text-sm text-muted-foreground">Ainda não há operações concluídas.</p> : <div className="space-y-3">{recentClosed.map((trade) => <TradeCard key={trade.id} trade={trade} />)}</div>}
                </Panel>
              </section>
            );
          })}
        </div>
      )}

      <div className="mt-5 flex items-start gap-2 rounded-md border border-warning/40 bg-warning/5 p-4 text-sm text-muted-foreground">
        <BadgeDollarSign className="mt-0.5 size-5 shrink-0 text-warning" />
        <p><strong className="text-foreground">Leitura correta:</strong> “melhor” significa a maior nota pelo critério congelado naquele momento. Isso ainda não significa maior chance real de lucro. As carteiras incluem aprovadas e rejeitadas, usam custos estimados de 0,26% por operação e servem somente para validação prospectiva — não são recomendação de investimento.</p>
      </div>
    </AppShell>
  );
}