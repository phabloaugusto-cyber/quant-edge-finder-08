import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Activity, ChevronDown } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useMaturityBadges } from "@/components/maturity-badge";
import { AppShell, PageHeader } from "@/components/app-shell";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { officialCostRate, repricedTrade } from "@/lib/simulation-policy";
import { hourShadowSummary } from "@/lib/us-research/hour-shadow";
import { ENGINE2_START, loadEngine2Us } from "@/lib/us-research/engine2-us";
import { shadowStats } from "@/lib/engine2-shadow";
import { useQuery } from "@tanstack/react-query";

type Trade = {
  setup_id: string | null; engine_version: string;
  id: string; asset_id: string; selected_at: string; generated_at: string; closed_at: string | null;
  status: string; direction: string; timeframe: string; decision_status: string;
  capital: number; quantity: number; entry_price: number; stop_price: number | null; target_price: number | null;
  exit_price: number | null; net_result: number | null; estimated_costs: number | null; result_r: number | null;
  gross_result: number | null;
  opportunity_score: number | null; protection_score: number | null; signal_id: string | null; analysis_run_id: string | null;
  ranking_details: { exit_reason?: string; entry_quote_ts?: string; execution_source?:string; entry_price_source?:string } | null; assets: { symbol: string; market: string } | null;
};
const usd = (n: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "USD" }).format(n);
const nyDay = (s: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(s));
const time = (s: string) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/New_York", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(s));
const tone = (n: number) => n > 0 ? "text-wallet-gain" : n < 0 ? "text-wallet-loss" : "text-foreground";
// Instant of a New York calendar day's 00:00, resolved in UTC across DST offsets.
function nyMidnightUtc(day: string) {
  for (const offset of [3, 4, 5]) {
    const ms = Date.parse(`${day}T00:00:00Z`) + offset * 3600_000;
    if (nyDay(new Date(ms).toISOString()) === day) return ms;
  }
  return Date.parse(`${day}T00:00:00Z`);
}
const options = queryOptions({
  queryKey: ["agora-us"], staleTime: 20_000, refetchInterval: 60_000,
  queryFn: async () => {
    const trades: Trade[] = [];
    for (let offset = 0; ; offset += 500) {
      const { data, error } = await supabase.from("virtual_portfolio_trades").select("*, assets(symbol, market)").eq("portfolio_key", "us_engine_approved").order("selected_at", { ascending: false }).order("id").range(offset, offset + 499);
      if (error) throw error;
      trades.push(...((data ?? []) as unknown as Trade[]).map((trade) => repricedTrade(trade, "US", trade.assets?.symbol)));
      if ((data?.length ?? 0) < 500) break;
    }
    const { data: assets, error: ae } = await supabase.from("assets").select("id, symbol").eq("market", "US").in("symbol", ["SPY", "QQQ"]);
    if (ae) throw ae;
    const quotes: Record<string, { close: number; ts: string; bid?:number;ask?:number }> = {};
    const alpaca: Record<string, { bid: number; ask: number; ts: string }> = {};
    for (const asset of assets ?? []) {
      const { data, error } = await supabase.from("candles").select("close, ts").eq("asset_id", asset.id).eq("timeframe", "15m").eq("provider", "yahoo_finance_us").lte("ts", new Date().toISOString()).order("ts", { ascending: false }).limit(1).maybeSingle();
      if (error) throw error;
      if (data) quotes[asset.id] = { close: Number(data.close), ts: data.ts };
      const {data:q,error:qe}=await supabase.from("us_execution_quotes").select("bid,ask,quote_at").eq("asset_id",asset.id).order("quote_at",{ascending:false}).limit(1).maybeSingle();
      if(qe)throw qe;
      if(q)alpaca[asset.id]={bid:Number(q.bid),ask:Number(q.ask),ts:q.quote_at};
      if(q&&Date.parse(q.quote_at)>=Date.parse(data?.ts??"1970-01-01"))quotes[asset.id]={close:(Number(q.bid)+Number(q.ask))/2,ts:q.quote_at,bid:Number(q.bid),ask:Number(q.ask)};
    }
    const todayNy = nyDay(new Date().toISOString());
    const { data: todays, error: te } = await supabase.from("us_execution_quotes").select("asset_id, quote_at").gte("quote_at", new Date(nyMidnightUtc(todayNy)).toISOString());
    if (te) throw te;
    const alpacaToday: Record<string, number> = {};
    for (const r of todays ?? []) alpacaToday[r.asset_id] = (alpacaToday[r.asset_id] ?? 0) + 1;
    const { data: run, error: re } = await supabase.from("analysis_runs").select("id, started_at, status, details").like("trigger", "us_%").order("started_at", { ascending: false }).limit(1).maybeSingle();
    if (re) throw re;
    return { trades, quotes, alpaca, alpacaToday, assets: assets ?? [], run };
  },
});
export const Route = createFileRoute("/_authenticated/agora-us")({
  head: () => ({ meta: [
    { title: "Agora — US ETFs | Quant Terminal" },
    { name: "description", content: "Simulação forward isolada de SPY e QQQ, com Engine 1.0 congelado, capital virtual em dólares e encerramento diário." },
    { property: "og:title", content: "Agora — US ETFs | Quant Terminal" },
    { property: "og:description", content: "Carteira C americana: resultados indicativos de paper trading, sem execução real." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" },
  ] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(options),
  component: AgoraUs,
});

function AgoraUs() {
  const maturityBadge = useMaturityBadges();
  const { data } = useSuspenseQuery(options);
  const [filter, setFilter] = useState("all");
  const [assetFilter, setAssetFilter] = useState("all");
  const [page, setPage] = useState(0);
  const closed = data.trades.filter((t) => t.status === "closed");
  const open = data.trades.filter((t) => t.status === "open");
  const realized = closed.reduce((n, t) => n + Number(t.net_result), 0);
  function estimate(t: Trade): number | null {
    const q = data.quotes[t.asset_id];
    if (!q || Date.parse(q.ts) <= Date.parse(t.selected_at)) return null;
    const price=t.direction==="short"?(q.ask??q.close):(q.bid??q.close);
    return Number(t.quantity) * (t.direction === "short" ? Number(t.entry_price) - price : price - Number(t.entry_price)) - Number(t.capital) * officialCostRate("US", t.assets?.symbol);
  }
  const unrealized = open.reduce((n, t) => n + (estimate(t) ?? 0), 0);
  const pending = open.filter((t) => estimate(t) === null).length;
  const active = data.trades.filter((t) => t.status !== "cancelled");
  const applied = active.reduce((n, t) => n + Number(t.capital), 0);
  let cumulative = 0, peak = 0, drawdown = 0;
  for (const t of [...closed].sort((a, b) => (a.closed_at ?? "").localeCompare(b.closed_at ?? ""))) {
    cumulative += Number(t.net_result); peak = Math.max(peak, cumulative); drawdown = Math.max(drawdown, peak - cumulative);
  }
  const filtered = data.trades.filter((t) => (filter === "all" || t.status === filter) && (assetFilter === "all" || t.assets?.symbol === assetFilter));
  const days = [...new Set(data.trades.map((t) => nyDay(t.selected_at)))];
    const totalQuotes = Object.values(data.alpacaToday).reduce((n, v) => n + v, 0);
    return <AppShell>
    <PageHeader title="Agora — US ETFs" subtitle="US ETFs — SIMULAÇÃO · Paper Trading / Sem execução real" />
    <div className="mb-6 flex flex-wrap gap-x-6 gap-y-2 border-y border-border py-3 text-sm text-muted-foreground">
      <span>Carteira C · somente Aprovado nas novas entradas</span><span>US$ 100 por operação · 15m</span><span>09:30–16:00 · Nova York</span>
      <span className="flex items-center gap-2"><Activity className="size-4" />{data.run ? `Última análise: ${time(data.run.started_at)} · ${data.run.status}` : "Aguardando primeira análise americana"}</span>
    </div>
    <div className="grid grid-cols-2 gap-5 border-b border-border pb-6 lg:grid-cols-4">
      <Metric label="Resultado realizado" value={usd(realized)} color={tone(realized)} />
      <Metric label="Resultado em aberto · estimado" value={usd(unrealized)} color={tone(unrealized)} note={pending ? `${pending} sem preço posterior à entrada` : `${open.length} operações abertas`} />
      <Metric label="Capital aplicado acumulado" value={usd(applied)} note="US$ 100 por operação; não é conta única" />
      <Metric label="Encerradas / anuladas" value={`${closed.length} / ${data.trades.filter((t) => t.status === "cancelled").length}`} note={`${closed.filter((t) => Number(t.net_result) > 0).length} com lucro · ${closed.filter((t) => Number(t.net_result) < 0).length} com prejuízo`} />
    </div>
    <div className="my-5 flex flex-wrap gap-5 text-sm text-muted-foreground"><span>Retorno sobre aplicações: {applied ? ((realized + unrealized) / applied * 100).toFixed(2) : "0,00"}%</span><span>Maior queda acumulada realizada: {usd(drawdown)}</span><span>Custos estimados por ativo: SPY 1,95 bps · QQQ 2,36 bps, ida e volta, sem impostos</span></div>
    <Engine2Us trades={data.trades} />
    <section className="mb-5 rounded-lg border border-border bg-card p-4">
      <h2 className="text-lg font-semibold">Shadow de horários · comparativo</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">{hourShadowSummary(data.trades).map((s) => <div key={s.key} className="rounded-md border border-border px-3 py-2">
        <p className="text-sm text-muted-foreground">{s.label}</p>
        <p className={`mt-1 text-xl font-semibold ${tone(s.net)}`}>{usd(s.net)}</p>
        <p className="text-xs text-muted-foreground">{s.trades} encerradas · {s.wins} lucros · {s.losses} prejuízos</p>
      </div>)}</div>
      <p className="mt-3 text-xs text-muted-foreground">Só leitura: filtra as operações oficiais já encerradas pelo horário de entrada em Nova York. A carteira oficial continua operando a partir das 09:45; os cenários shadow não abrem nem fecham operações.</p>
    </section>
    <section className="mb-5 rounded-lg border border-border bg-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">Fonte de execução · Alpaca IEX</h2>
        <span className="text-xs text-muted-foreground">{totalQuotes ? `${totalQuotes} cotações recebidas hoje · acompanhamento a cada minuto` : "Nenhuma cotação recebida hoje · aguardando o pregão de Nova York"}</span>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">{data.assets.map((a) => {
        const q = data.alpaca[a.id];
        const n = data.alpacaToday[a.id] ?? 0;
        return <div key={a.id} className="rounded-md border border-border px-3 py-2">
          <div className="flex items-center justify-between gap-3"><strong>{a.symbol}</strong><span className={`text-xs ${q ? "text-wallet-gain" : "text-muted-foreground"}`}>{q ? "Cotação recebida" : "Sem cotação ainda"}</span></div>
          <p className="mt-1 text-sm text-muted-foreground">{q ? `bid ${usd(q.bid)} · ask ${usd(q.ask)} · ${time(q.ts)} NY` : "Aguardando o próximo pregão"}</p>
          <p className="mt-1 text-xs text-muted-foreground">{n} cotações hoje · spread {q ? `${((q.ask - q.bid) / q.bid * 100).toFixed(3)}%` : "—"}</p>
        </div>;
      })}</div>
      <p className="mt-3 text-xs text-muted-foreground">Os preços de execução vêm da Alpaca (IEX, que cobre parte do mercado) e servem apenas para simular entrada e saída. O Engine continua decidindo com candles de 15m da fonte anterior, que pode chegar atrasada. Nenhuma ordem real é enviada.</p>
    </section>
    <p className="my-5 text-sm text-muted-foreground">Histórico recalculado com custos medidos por ativo (SPY 1,95 bps · QQQ 2,36 bps), preservando registros originais e operações antigas com ressalvas. Novas entradas: bid/ask Alpaca IEX, acompanhamento a cada minuto. IEX cobre parte do mercado; sinais do Engine continuam usando candles 15m da fonte anterior, que pode chegar atrasada. Resultados indicativos, sem ordens reais.</p>
    <h2 className="mb-3 text-lg font-semibold">Resumo por carteira no dia</h2>
    {!days.length && <p className="border-y border-border py-6 text-muted-foreground">Nenhuma operação US registrada. A simulação aguarda uma aprovação elegível do Engine 1.0.</p>}
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{days.map((day) => {
      const rows = data.trades.filter((t) => nyDay(t.selected_at) === day);
      const done = rows.filter((t) => t.status === "closed");
      const net = done.reduce((n, t) => n + Number(t.net_result), 0);
      return <article key={day} className="rounded-lg border border-border bg-card p-4"><h3 className="font-semibold">Carteira C · {day.split("-").reverse().join("/")}</h3><p className={`my-2 text-xl font-semibold ${tone(net)}`}>{usd(net)}</p><p className="text-sm text-muted-foreground">{done.length} encerradas · {rows.filter((t) => t.status === "open").length} abertas · {rows.filter((t) => t.status === "cancelled").length} anuladas</p></article>;
    })}</div>
    <h2 className="mb-4 mt-8 text-lg font-semibold">Operações americanas</h2>
    <div className="mb-4 flex flex-wrap gap-3">
      <Tabs value={filter} onValueChange={(v) => { setFilter(v); setPage(0); }}><TabsList><TabsTrigger value="all">Todas</TabsTrigger><TabsTrigger value="open">Abertas</TabsTrigger><TabsTrigger value="closed">Encerradas</TabsTrigger><TabsTrigger value="cancelled">Anuladas</TabsTrigger></TabsList></Tabs>
      <Tabs value={assetFilter} onValueChange={(v) => { setAssetFilter(v); setPage(0); }}><TabsList><TabsTrigger value="all">ETFs</TabsTrigger><TabsTrigger value="SPY">SPY</TabsTrigger><TabsTrigger value="QQQ">QQQ</TabsTrigger></TabsList></Tabs>
    </div>
    {filtered.slice(0, (page + 1) * 50).map((t) => {
      const pl = t.status === "open" ? estimate(t) : t.status === "closed" ? Number(t.net_result) : null;
      const q = data.quotes[t.asset_id];
      const risk = Math.abs(Number(t.entry_price) - Number(t.stop_price));
      return <article key={t.id} className="border-t border-border py-4">
        <div className="flex items-center justify-between gap-4"><div><h3 className="font-semibold">{t.assets?.symbol} · {t.direction === "short" ? "Venda" : "Compra"}</h3>{maturityBadge(t)}<p className="text-sm text-muted-foreground">{time(t.selected_at)} NY · {t.timeframe} · {usd(Number(t.capital))}</p></div><div className="text-right"><p className={`font-semibold ${pl === null ? "text-muted-foreground" : tone(pl)}`}>{pl === null ? "Sem resultado confirmado" : usd(pl)}</p><p className="text-xs text-muted-foreground">{t.status === "open" ? "Em andamento · estimado" : t.status === "closed" ? "Encerrada" : "Anulada"}</p></div></div>
        <details className="mt-3"><summary className="flex cursor-pointer items-center gap-1 text-xs text-muted-foreground">Detalhes <ChevronDown className="size-3" /></summary><dl className="mt-3 grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
          <Detail label="Decisão" value={`${t.decision_status} · ${time(t.generated_at)} NY`} /><Detail label="Entrada indicativa" value={usd(Number(t.entry_price))} /><Detail label="Quantidade fracionária" value={Number(t.quantity).toFixed(6)} /><Detail label="Stop / alvo congelados" value={`${usd(Number(t.stop_price))} / ${usd(Number(t.target_price))}`} />
          <Detail label="Fonte da entrada" value={t.ranking_details?.entry_price_source??"Fechamento 15m atrasado · histórico"}/>
          <Detail label="Oportunidade / proteção" value={`${t.opportunity_score ?? "—"} / ${t.protection_score ?? "—"}`} /><Detail label="R atual / final" value={t.status === "closed" ? String(t.result_r ?? "—") : pl !== null && q && risk ? ((t.direction === "short" ? Number(t.entry_price) - q.close : q.close - Number(t.entry_price)) / risk).toFixed(2) : "—"} />
          {t.status === "closed" && <><Detail label="Saída" value={`${usd(Number(t.exit_price))} · ${t.ranking_details?.exit_reason ?? "—"}`} /><Detail label="Encerramento NY" value={t.closed_at ? time(t.closed_at) : "—"} /></>}
          <Detail label="Decisão / execução da análise" value={`${t.signal_id ?? "—"} / ${t.analysis_run_id ?? "—"}`} /><Detail label="Registro virtual" value={t.id} />
        </dl></details>
      </article>;
    })}
    {filtered.length > (page + 1) * 50 && <More onClick={() => setPage((v) => v + 1)} />}
  </AppShell>;
}
function More({ onClick }: { onClick: () => void }) { return <Button variant="outline" onClick={onClick}>Mais operações</Button>; }
function Metric({ label, value, note, color = "text-foreground" }: { label: string; value: string; note?: string; color?: string }) { return <div><p className="text-sm text-muted-foreground">{label}</p><p className={`mt-2 text-2xl font-semibold ${color}`}>{value}</p>{note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}</div>; }
function Detail({ label, value }: { label: string; value: string }) { return <div className="min-w-0"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 break-words">{value}</dd></div>; }
const e2options = queryOptions({ queryKey: ["engine2-us"], queryFn: loadEngine2Us, staleTime: 30_000, refetchInterval: 60_000 });
function Engine2Us({ trades }: { trades: Trade[] }) {
  const e2 = useQuery(e2options);
  const v1 = shadowStats(trades.filter((t) => t.selected_at >= ENGINE2_START && t.status !== "cancelled").map((t) => ({ net: t.status === "closed" ? Number(t.net_result ?? 0) : null, exitAt: t.closed_at })));
  const v2 = e2.data ? shadowStats(e2.data.trades) : null;
  const card = (label: string, s: ReturnType<typeof shadowStats>) => <div className="rounded-md border border-border px-3 py-2">
    <p className="text-sm text-muted-foreground">{label}</p>
    <p className={`mt-1 text-xl font-semibold ${tone(s.net)}`}>{usd(s.net)}</p>
    <p className="text-xs text-muted-foreground">{s.closed} encerradas · {s.open} abertas · acerto {s.closed ? (s.wins / s.closed * 100).toFixed(1) : "—"}% · PF {s.profitFactor === null ? "—" : s.profitFactor.toFixed(2)} · queda máx. {usd(-s.maxDrawdown)}</p>
  </div>;
  return <section className="mb-5 rounded-lg border border-border bg-card p-4">
    <h2 className="text-lg font-semibold">Engine 1.0 × Engine 2.0 (Shadow) · desde 30/11</h2>
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      {card("Engine 1.0 · carteira oficial", v1)}
      {v2 ? card("Engine 2.0 (Shadow)", v2) : <div className="rounded-md border border-border px-3 py-2 text-sm text-muted-foreground">{e2.error ? "Falha ao calcular o Engine 2.0." : "Calculando…"}</div>}
    </div>
    {e2.data && e2.data.trades.length > 0 && <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[720px] text-sm [&_td]:px-3 [&_th]:px-3 [&_td]:whitespace-nowrap"><thead><tr className="border-b border-border text-left text-xs text-muted-foreground"><th className="py-2">ETF</th><th>Setup</th><th>Lado</th><th>Entrada (NY)</th><th>Preço</th><th>Saída</th><th>Motivo</th><th>Líquido</th></tr></thead>
      <tbody>{e2.data.trades.map((t) => <tr key={t.signalId} className="border-b border-border"><td className="py-2">{t.symbol}</td><td>{t.setup}</td><td>{t.direction === "long" ? "Compra" : "Venda"}</td><td>{time(t.entryAt)}</td><td className="num">{t.entry.toFixed(2)}</td><td>{t.exitAt ? time(t.exitAt) : "aberta"}</td><td>{t.reason ?? "—"}</td><td className={`num ${tone(t.net ?? 0)}`}>{t.net === null ? "—" : usd(t.net)}</td></tr>)}</tbody></table></div>}
    <p className="mt-3 text-xs text-muted-foreground">{e2.data ? `${e2.data.signals} aprovações 15m desde 30/11 · ${e2.data.blocked} bloqueadas por serem Continuação de tendência. ` : ""}O 2.0 aceita só Aprovado fora de Continuação de tendência, entra a partir das 10:00 NY (uma por ETF/dia, compra no ask e venda no bid da cotação Alpaca de 1 minuto) e ativa a proteção +1R assim que a cotação de 1 minuto toca +1R. Só leitura: não abre operações oficiais nem altera o Engine 1.0.</p>
  </section>;
}
