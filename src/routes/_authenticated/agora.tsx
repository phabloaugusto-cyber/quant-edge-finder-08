import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { CalendarDays, ChevronDown, CircleDollarSign, Clock, Info, TrendingDown, TrendingUp, WalletCards } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useMaturityBadges } from "@/components/maturity-badge";
import { AppShell } from "@/components/app-shell";
import { fmtDateTime } from "@/lib/quant";
import { B3_COST_RATE, repricedTrade } from "@/lib/simulation-policy";

export const Route = createFileRoute("/_authenticated/agora")({
  head: () => ({
    meta: [
      { title: "Carteiras virtuais agora — Quant Terminal" },
      { name: "description", content: "Veja de forma simples o valor aplicado, a situação e o resultado das carteiras virtuais do Quant Terminal." },
      { property: "og:title", content: "Carteiras virtuais agora — Quant Terminal" },
      { property: "og:description", content: "Resumo simples das operações virtuais acompanhadas automaticamente." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Agora,
});

type PortfolioKey = "opportunity_score" | "transparent_ranking" | "engine_approved";
type PortfolioTrade = {
  id: string;
  asset_id: string;
  setup_id: string | null;
  engine_version: string;
  portfolio_key: PortfolioKey;
  source_type: "signal" | "rejected";
  direction: "long" | "short" | "none";
  timeframe: string;
  generated_at: string;
  selected_at: string;
  closed_at: string | null;
  status: "open" | "closed" | "cancelled";
  entry_price: number;
  exit_price: number | null;
  stop_price: number | null;
  target_price: number | null;
  capital: number;
  quantity: number;
  opportunity_score: number | null;
  protection_score: number | null;
  confidence_grade: string | null;
  net_result: number | null;
  gross_result: number | null;
  estimated_costs: number | null;
  decision_status: string;
  final_value: number | null;
  outcome: string | null;
  ranking_details: { daytrade_exit?: string; entry_quote_ts?: string; entry_price_source?: string; cancellation_reason?: string } | null;
  assets: { symbol: string; name: string | null; market: string } | null;
};

const PORTFOLIOS: { key: PortfolioKey; name: string; explanation: string }[] = [
  {
    key: "opportunity_score",
    name: "Carteira A",
    explanation: "Escolhe a maior nota principal disponível em cada ativo.",
  },
  {
    key: "transparent_ranking",
    name: "Carteira B",
    explanation: "Compara oportunidade, proteção, confiança e risco-retorno.",
  },
  {
    key: "engine_approved",
    name: "Carteira C",
    explanation: "Novas entradas: somente Aprovado, sem ressalvas. Histórico anterior preservado.",
  },
];

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const BAR_MS = 15 * 60_000;
const ESTIMATED_COST_RATE = B3_COST_RATE;
type ObservedPrice = { ts: string; close: number; ingested_at: string };
type PortfolioSnapshot = { trades: PortfolioTrade[]; prices: Record<string, ObservedPrice> };
const brasiliaDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const friendlyDate = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  weekday: "long",
  day: "2-digit",
  month: "long",
});

async function loadPortfolios(): Promise<PortfolioSnapshot> {
  const trades: PortfolioTrade[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await supabase.from("virtual_portfolio_trades")
      .select("*, assets(symbol, name, market)")
      .in("portfolio_key", ["opportunity_score", "transparent_ranking", "engine_approved"])
      .order("selected_at", { ascending: false }).order("id").range(offset, offset + 499);
    if (error) throw error;
    trades.push(...((data ?? []) as unknown as PortfolioTrade[]).map((trade) => repricedTrade(trade, "B3", trade.assets?.symbol)));
    if ((data?.length ?? 0) < 500) break;
  }
  const open = trades.filter((trade) => trade.status === "open");
  if (!open.length) return { trades, prices: {} };
  const now = Date.now();
  const earliest = Math.min(...open.map((trade) => Date.parse(trade.selected_at)));
  const { data: candles, error: candlesError } = await supabase
    .from("candles")
    .select("asset_id, ts, close, ingested_at")
    .in("asset_id", [...new Set(open.map((trade) => trade.asset_id))])
    .eq("timeframe", "15m")
    .gte("ts", new Date(Math.ceil(earliest / BAR_MS) * BAR_MS).toISOString())
    .lte("ts", new Date(now - BAR_MS).toISOString())
    .order("ts", { ascending: false })
    .limit(1000);
  if (candlesError) throw candlesError;
  const prices: Record<string, ObservedPrice> = {};
  for (const trade of open) {
    const observed = candles?.find((candle) => candle.asset_id === trade.asset_id
      && Date.parse(candle.ts) >= Math.ceil(Date.parse(trade.selected_at) / BAR_MS) * BAR_MS
      && Date.parse(candle.ts) + BAR_MS <= now
      && Date.parse(candle.ingested_at) <= now);
    if (observed) prices[trade.id] = { ts: observed.ts, close: Number(observed.close), ingested_at: observed.ingested_at };
  }
  return { trades, prices };
}

function portfolioSummary(rows: PortfolioTrade[]) {
  const completed = rows.filter((row) => row.status === "closed");
  return {
    applied: rows.filter((row) => row.status !== "cancelled").reduce((sum, row) => sum + Number(row.capital), 0),
    result: completed.reduce((sum, row) => sum + Number(row.net_result ?? 0), 0),
    open: rows.filter((row) => row.status === "open").length,
    completed: completed.length,
  };
}

function ResultValue({ trade, price }: { trade: PortfolioTrade; price: ObservedPrice | undefined }) {
  if (trade.status === "open") {
    if (!price) return <span className="font-semibold text-wallet-muted">Aguardando novo preço</span>;
    const gross = Number(trade.quantity) * (trade.direction === "short" ? Number(trade.entry_price) - price.close : price.close - Number(trade.entry_price));
    const estimate = gross - Number(trade.capital) * ESTIMATED_COST_RATE;
    const percentage = Number(trade.capital) > 0 ? estimate / Number(trade.capital) * 100 : 0;
    return <span className={`flex flex-col items-end font-semibold ${estimate > 0 ? "text-wallet-gain" : estimate < 0 ? "text-wallet-loss" : "text-wallet-ink"}`}>
      <span>{estimate > 0 ? "+ " : ""}{brl.format(estimate)}</span>
      <span className="text-xs font-medium">{percentage > 0 ? "+" : ""}{percentage.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}% · estimado</span>
    </span>;
  }
  if (trade.status === "cancelled") {
    return <span className="font-semibold text-wallet-muted">Sem resultado</span>;
  }

  const result = Number(trade.net_result ?? 0);
  const percentage = Number(trade.capital) > 0 ? (result / Number(trade.capital)) * 100 : 0;
  const tone = result > 0 ? "text-wallet-gain" : result < 0 ? "text-wallet-loss" : "text-wallet-ink";
  return (
    <span className={`flex flex-col items-end font-semibold ${tone}`}>
      <span>{result > 0 ? "+ " : ""}{brl.format(result)}</span>
      <span className="text-xs font-medium">{percentage > 0 ? "+" : ""}{percentage.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%</span>
    </span>
  );
}

function SimpleTradeRow({ trade, price, maturityBadge }: { trade: PortfolioTrade; price: ObservedPrice | undefined; maturityBadge: ReturnType<typeof useMaturityBadges> }) {
  const result = Number(trade.net_result ?? 0);
  const status = trade.status === "open" ? "Em andamento" : trade.status === "cancelled" ? "Anulada" : result > 0 ? "Lucro" : result < 0 ? "Prejuízo" : "Sem alteração";
  const statusTone = trade.status === "open"
    ? "bg-wallet-wait text-wallet-wait-ink"
    : result > 0
      ? "bg-wallet-gain-soft text-wallet-gain"
      : result < 0
        ? "bg-wallet-loss-soft text-wallet-loss"
        : "bg-wallet-soft text-wallet-muted";

  return (
    <article className="border-t border-wallet-line first:border-t-0">
      <div className="grid grid-cols-[minmax(0,1.25fr)_auto] items-center gap-x-4 gap-y-3 px-4 py-5 sm:grid-cols-[minmax(0,1.25fr)_1fr_1fr_auto] sm:px-6">
        <div className="min-w-0">
          <h3 className="font-wallet-heading text-lg font-semibold text-wallet-ink">{trade.assets?.symbol ?? "Ativo"}</h3>
          {maturityBadge(trade)}
          <p className="truncate text-sm text-wallet-muted">{trade.assets?.name ?? (trade.direction === "long" ? "Operação de compra" : "Operação de venda")}</p>
        </div>
        <div className="text-right sm:text-left">
          <p className="text-xs font-medium text-wallet-muted">Valor aplicado</p>
          <p className="mt-1 font-semibold text-wallet-ink">{brl.format(Number(trade.capital))}</p>
        </div>
        <div className="sm:text-right">
          <p className="text-xs font-medium text-wallet-muted">Ganho ou perda</p>
           <div className="mt-1"><ResultValue trade={trade} price={price} /></div>
        </div>
        <div className="flex justify-end">
          <span className={`inline-flex min-w-24 justify-center rounded-full px-3 py-1.5 text-xs font-semibold ${statusTone}`}>{status}</span>
        </div>
      </div>
      <details className="group border-t border-wallet-line/70 px-4 sm:px-6">
        <summary className="flex cursor-pointer list-none items-center gap-1 py-3 text-xs font-medium text-wallet-muted">
          Ver detalhes <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" />
        </summary>
        <div className="grid grid-cols-2 gap-4 pb-4 text-sm sm:grid-cols-4">
          <Detail label="Tipo" value={trade.direction === "long" ? "Compra" : "Venda"} />
          <Detail label="Quando" value={fmtDateTime(trade.generated_at)} />
           <Detail label="Registro virtual" value={fmtDateTime(trade.selected_at)} />
          <Detail label="Entrada" value={brl.format(Number(trade.entry_price))} />
            {trade.status === "open" && price && <Detail label="Último fechamento recebido" value={`${brl.format(price.close)} · ${fmtDateTime(new Date(Date.parse(price.ts) + BAR_MS).toISOString())}`} />}
            {trade.status === "open" && !price && <Detail label="Acompanhamento" value="Aguardando candle posterior à entrada; não há preço atual confirmado." />}
            {trade.status === "open" && price && <Detail label="Situação do preço" value={Date.now() - (Date.parse(price.ts) + BAR_MS) > 30 * 60_000 ? "Atrasado · resultado estimado com último dado disponível" : "Fechamento recente recebido; não é cotação em tempo real"} />}
            <Detail label="Decisão registrada" value={`${trade.decision_status} · ${trade.timeframe}`} />
            {trade.opportunity_score !== null && <Detail label="Nota de oportunidade" value={Number(trade.opportunity_score).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} />}
            {trade.protection_score !== null && <Detail label="Nota de proteção" value={Number(trade.protection_score).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} />}
           {trade.ranking_details?.entry_quote_ts && <Detail label="Preço observado até" value={fmtDateTime(new Date(Date.parse(trade.ranking_details.entry_quote_ts) + 15 * 60_000).toISOString())} />}
           {trade.status === "cancelled" && <Detail label="Motivo da anulação" value={trade.ranking_details?.cancellation_reason ?? "Operação anulada sem resultado"} />}
          <Detail label="Saída planejada" value={`${trade.stop_price === null ? "—" : brl.format(Number(trade.stop_price))} a ${trade.target_price === null ? "—" : brl.format(Number(trade.target_price))}`} />
           {trade.status === "closed" && trade.exit_price !== null && <Detail label="Saída realizada" value={`${brl.format(Number(trade.exit_price))} · ${trade.ranking_details?.daytrade_exit ?? "resultado registrado"}`} />}
           {trade.status === "closed" && trade.closed_at && <Detail label="Horário da saída" value={fmtDateTime(trade.closed_at)} />}
        </div>
      </details>
    </article>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return <div><p className="text-xs text-wallet-muted">{label}</p><p className="mt-1 text-wallet-ink">{value}</p></div>;
}

type DailySummary = {
  dateKey: string;
  portfolioKey: PortfolioKey;
  started: PortfolioTrade[];
  closed: PortfolioTrade[];
};

function dateKey(value: string) {
  return brasiliaDate.format(new Date(value));
}

function dailySummaries(rows: PortfolioTrade[]): DailySummary[] {
  const days = new Map<string, DailySummary>();
  const getDay = (date: string, portfolioKey: PortfolioKey) => {
    const key = `${date}|${portfolioKey}`;
    const existing = days.get(key);
    if (existing) return existing;
    const created: DailySummary = { dateKey: date, portfolioKey, started: [], closed: [] };
    days.set(key, created);
    return created;
  };

  rows.forEach((row) => {
    getDay(dateKey(row.selected_at), row.portfolio_key).started.push(row);
    if (row.status === "closed" && row.closed_at) {
      getDay(dateKey(row.closed_at), row.portfolio_key).closed.push(row);
    }
  });

  const recentDates = [...new Set([...days.values()].map((day) => day.dateKey))]
    .sort((a, b) => b.localeCompare(a)).slice(0, 7);
  return recentDates.flatMap((date) => PORTFOLIOS.flatMap((portfolio) => {
    const summary = days.get(`${date}|${portfolio.key}`);
    return summary ? [summary] : [];
  }));
}

function DailySummarySection({ rows, maturityBadge }: { rows: PortfolioTrade[]; maturityBadge: ReturnType<typeof useMaturityBadges> }) {
  const summaries = dailySummaries(rows);
  const todayKey = dateKey(new Date().toISOString());

  return (
    <section className="mt-8" aria-labelledby="daily-summary-title">
      <div className="mb-4 flex items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-sm font-medium text-wallet-gain"><CalendarDays className="size-4" /> Fechamento diário</div>
          <h2 id="daily-summary-title" className="mt-1 font-wallet-heading text-2xl font-semibold text-wallet-ink">Resumo diário por carteira</h2>
          <p className="mt-1 text-sm text-wallet-muted">Aplicações e resultados de cada carteira, no horário de Brasília.</p>
        </div>
      </div>

      {summaries.length === 0 ? (
        <div className="rounded-lg border border-wallet-line bg-wallet-card p-8 text-center text-sm text-wallet-muted shadow-wallet">
          O primeiro resumo aparecerá quando uma carteira fizer uma operação.
        </div>
      ) : (
        <div className="space-y-3">
          {summaries.map((summary) => {
             const activeStarts = summary.started.filter((row) => row.status !== "cancelled");
             const applied = activeStarts.reduce((sum, row) => sum + Number(row.capital), 0);
            const result = summary.closed.reduce((sum, row) => sum + Number(row.net_result ?? 0), 0);
            const gains = summary.closed.filter((row) => Number(row.net_result ?? 0) > 0).length;
            const losses = summary.closed.filter((row) => Number(row.net_result ?? 0) < 0).length;
            const gainAmount = summary.closed.reduce((sum, row) => Math.max(Number(row.net_result ?? 0), 0) + sum, 0);
            const lossAmount = summary.closed.reduce((sum, row) => Math.min(Number(row.net_result ?? 0), 0) + sum, 0);
            const unchanged = summary.closed.length - gains - losses;
            const open = summary.started.filter((row) => row.status === "open").length;
            const resultTone = result > 0 ? "text-wallet-gain" : result < 0 ? "text-wallet-loss" : "text-wallet-ink";
            const dayLabel = friendlyDate.format(new Date(`${summary.dateKey}T12:00:00-03:00`));
            const portfolio = PORTFOLIOS.find((item) => item.key === summary.portfolioKey);

            return (
              <article key={`${summary.dateKey}-${summary.portfolioKey}`} className="overflow-hidden rounded-lg border border-wallet-line bg-wallet-card shadow-wallet">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-wallet-line px-4 py-5 sm:px-6">
                  <div>
                    <h3 className="font-wallet-heading text-lg font-semibold text-wallet-ink">{portfolio?.name ?? "Carteira"}</h3>
                    <p className="mt-0.5 text-sm capitalize text-wallet-muted">{dayLabel}</p>
                    <p className="mt-2 text-xs text-wallet-muted">Resultado líquido da carteira no dia</p>
                    <p className={`mt-0.5 font-wallet-heading text-2xl font-semibold ${resultTone}`}>{result > 0 ? "+ " : ""}{brl.format(result)}</p>
                  </div>
                  {summary.dateKey === todayKey && <span className="rounded-full bg-wallet-wait px-3 py-1 text-xs font-semibold text-wallet-wait-ink">Dia em andamento</span>}
                </div>
                <div className="grid grid-cols-1 gap-3 px-4 py-5 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
                  <div className="rounded-lg border border-wallet-invest/20 bg-wallet-invest-soft p-4">
                    <div className="flex items-center gap-2 text-wallet-invest"><CircleDollarSign className="size-4" /><p className="text-xs font-semibold uppercase">Valor aplicado</p></div>
                    <p className="mt-2 font-wallet-heading text-lg font-semibold text-wallet-ink">{brl.format(applied)}</p>
                     <p className="mt-1 text-xs text-wallet-invest">{activeStarts.length} {activeStarts.length === 1 ? "aplicação" : "aplicações"}</p>
                  </div>
                  <div className="rounded-lg border border-wallet-gain/20 bg-wallet-gain-soft p-4">
                    <div className="flex items-center gap-2 text-wallet-gain"><TrendingUp className="size-4" /><p className="text-xs font-semibold uppercase">Ganhos</p></div>
                    <p className="mt-2 font-wallet-heading text-lg font-semibold text-wallet-gain">+ {brl.format(gainAmount)}</p>
                    <p className="mt-1 text-xs text-wallet-gain">{gains} {gains === 1 ? "operação positiva" : "operações positivas"}</p>
                  </div>
                  <div className="rounded-lg border border-wallet-loss/20 bg-wallet-loss-soft p-4">
                    <div className="flex items-center gap-2 text-wallet-loss"><TrendingDown className="size-4" /><p className="text-xs font-semibold uppercase">Perdas</p></div>
                    <p className="mt-2 font-wallet-heading text-lg font-semibold text-wallet-loss">{brl.format(lossAmount)}</p>
                    <p className="mt-1 text-xs text-wallet-loss">{losses} {losses === 1 ? "operação negativa" : "operações negativas"}{unchanged > 0 ? ` · ${unchanged} neutra` : ""}</p>
                  </div>
                  <div className="rounded-lg border border-wallet-wait-ink/20 bg-wallet-wait p-4">
                    <div className="flex items-center gap-2 text-wallet-wait-ink"><Clock className="size-4" /><p className="text-xs font-semibold uppercase">Em andamento</p></div>
                    <p className="mt-2 font-wallet-heading text-lg font-semibold text-wallet-wait-ink">{open}</p>
                    <p className="mt-1 text-xs text-wallet-wait-ink">ainda sem resultado</p>
                  </div>
                </div>
                 {activeStarts.length > 0 && (
                  <div className="border-t border-wallet-line bg-wallet-soft px-4 py-4 sm:px-6">
                    <p className="text-xs font-semibold text-wallet-muted">O que foi feito</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                       {activeStarts.map((trade) => {
                        return <div key={`${summary.dateKey}-${trade.id}`} className="flex flex-wrap items-center gap-2 rounded-full border border-wallet-line bg-wallet-card px-3 py-1.5 text-xs text-wallet-ink">{trade.assets?.symbol ?? "Ativo"} · {brl.format(Number(trade.capital))}{maturityBadge(trade)}</div>;
                      })}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

function PortfolioSection({ portfolioKey, name, explanation, rows, prices, maturityBadge }: { portfolioKey: PortfolioKey; name: string; explanation: string; rows: PortfolioTrade[]; prices: Record<string, ObservedPrice>; maturityBadge: ReturnType<typeof useMaturityBadges> }) {
  const totals = portfolioSummary(rows);
  const visibleRows = [...rows.filter((row) => row.status === "open"), ...rows.filter((row) => row.status === "cancelled"), ...rows.filter((row) => row.status === "closed").slice(0, 5)];
  const resultTone = totals.result > 0 ? "text-wallet-gain" : totals.result < 0 ? "text-wallet-loss" : "text-wallet-ink";

  return (
    <section className="overflow-hidden rounded-lg border border-wallet-line bg-wallet-card shadow-wallet">
      <div className="border-b border-wallet-line px-4 py-5 sm:px-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-wallet-heading text-xl font-semibold text-wallet-ink">{name}</h2>
            <p className="mt-1 text-sm text-wallet-muted">{explanation}</p>
          </div>
          <WalletCards className="size-6 shrink-0 text-wallet-gain" aria-hidden="true" />
        </div>
        <div className="mt-5 grid grid-cols-3 gap-3 border-t border-wallet-line pt-4">
          <div><p className="text-xs text-wallet-muted">Total aplicado</p><p className="mt-1 font-wallet-heading text-lg font-semibold text-wallet-ink">{brl.format(totals.applied)}</p></div>
          <div><p className="text-xs text-wallet-muted">Resultado</p><p className={`mt-1 font-wallet-heading text-lg font-semibold ${resultTone}`}>{totals.result > 0 ? "+ " : ""}{brl.format(totals.result)}</p></div>
           <div><p className="text-xs text-wallet-muted">Operações</p><p className="mt-1 font-wallet-heading text-lg font-semibold text-wallet-ink">{totals.open} abertas</p><p className="text-xs text-wallet-muted">{totals.completed} concluídas · {rows.filter((row) => row.status === "cancelled").length} anuladas</p></div>
        </div>
      </div>
      <div aria-label={`Operações da ${name}`}>
        {visibleRows.length === 0
          ? <p className="px-6 py-10 text-center text-sm text-wallet-muted">Nenhuma operação registrada nesta carteira.</p>
           : visibleRows.map((trade) => <SimpleTradeRow key={`${portfolioKey}-${trade.id}`} trade={trade} price={prices[trade.id]} maturityBadge={maturityBadge} />)}
      </div>
    </section>
  );
}

function Agora() {
  const maturityBadge = useMaturityBadges();
  const queryClient = useQueryClient();
  const { data, dataUpdatedAt, isPending, error } = useQuery({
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
      <div className="wallet-view -mx-4 -my-6 min-h-[calc(100vh-3.5rem)] bg-wallet-bg px-4 py-8 font-wallet-body sm:px-6 lg:px-10">
        <div className="mx-auto max-w-5xl">
          <header className="mb-7">
            <div className="flex items-center gap-2 text-sm font-medium text-wallet-gain"><TrendingUp className="size-4" /> Simulação automática</div>
            <h1 className="mt-2 font-wallet-heading text-3xl font-semibold text-wallet-ink">Resumo das carteiras</h1>
            <p className="mt-1 text-wallet-muted">Veja rapidamente quanto foi aplicado e se cada operação ganhou ou perdeu.</p>
            <p className="mt-3 flex items-center gap-1.5 text-xs text-wallet-muted"><Clock className="size-3.5" /> Atualizado às {dataUpdatedAt ? new Date(dataUpdatedAt).toLocaleTimeString("pt-BR") : "—"}</p>
          </header>

          {error && <div role="alert" className="rounded-lg border border-wallet-loss bg-wallet-loss-soft p-4 text-sm text-wallet-loss">Não foi possível carregar as carteiras.</div>}
          {isPending && <div className="rounded-lg border border-wallet-line bg-wallet-card p-8 text-center text-wallet-muted">Carregando as carteiras…</div>}

          {!isPending && !error && (
            <>
              <div className="space-y-6">
                {PORTFOLIOS.map((portfolio) => (
                  <PortfolioSection
                    key={portfolio.key}
                    portfolioKey={portfolio.key}
                    name={portfolio.name}
                    explanation={portfolio.explanation}
                    rows={(data?.trades ?? []).filter((row) => row.portfolio_key === portfolio.key)}
                    prices={data?.prices ?? {}}
                    maturityBadge={maturityBadge}
                  />
                ))}
              </div>
               <DailySummarySection rows={data?.trades ?? []} maturityBadge={maturityBadge} />
            </>
          )}

          <aside className="mt-6 flex items-start gap-3 rounded-lg border border-wallet-line bg-wallet-soft p-4 text-sm text-wallet-muted">
            <Info className="mt-0.5 size-5 shrink-0 text-wallet-gain" />
              <p><strong className="text-wallet-ink">Isto é uma simulação.</strong> Custos estimados de 0,252% (25,2 bps) na ida e volta, sem impostos. Resultados antigos exibidos recalculados com essa premissa, sem apagar os registros originais. Entradas e saídas indicativas com candles de 15 minutos recebidos; preços atrasados não comprovam execução. Não é recomendação de investimento.</p>
          </aside>
        </div>
      </div>
    </AppShell>
  );
}