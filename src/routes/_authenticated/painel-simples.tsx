import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { AppShell, PageHeader } from "@/components/app-shell";
import { loadSimplePanel, type Score } from "@/lib/simple-panel";
import type { Light } from "@/lib/simple-panel-rules";

const options = queryOptions({ queryKey: ["painel-simples"], queryFn: loadSimplePanel, staleTime: 20_000, refetchInterval: 30_000 });
export const Route = createFileRoute("/_authenticated/painel-simples")({
  head: () => ({ meta: [{ title: "Painel Simples — Quant Terminal" }, { name: "description", content: "Acompanhe o pregão em português claro: bolsas abertas, operações em andamento e placar dos modelos." }, { property: "og:title", content: "Painel Simples — Quant Terminal" }, { property: "og:description", content: "O pregão explicado sem jargões, em tempo real." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }] }),
  component: PainelSimples,
});
const money = (n: number, m: "B3" | "US") => new Intl.NumberFormat("pt-BR", { style: "currency", currency: m === "US" ? "USD" : "BRL" }).format(n);
const hour = (s: string) => new Date(s).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
const tone = (n: number) => n > 0 ? "text-success" : n < 0 ? "text-destructive" : "text-foreground";
const dot: Record<Light, string> = { green: "bg-success", yellow: "bg-warning", red: "bg-destructive" };

function PainelSimples() {
  const { data, isPending, error } = useQuery(options);
  return <AppShell><PageHeader title="Painel Simples" subtitle="O pregão explicado em português claro · atualiza sozinho a cada 30 segundos" />
    {isPending && <p role="status">Carregando o painel…</p>}
    {error && <p role="alert" className="text-destructive">Não foi possível carregar o painel agora. Tente de novo em instantes.</p>}
    {data && <div className="space-y-6">
      <section aria-labelledby="semaforo"><h2 id="semaforo" className="mb-3 text-lg font-semibold">Semáforo dos mercados</h2>
        <div className="grid gap-3 sm:grid-cols-2">{data.markets.map((m) => <div key={m.market} className="flex items-start gap-4 rounded-lg border border-border bg-card p-4">
          <span className={`mt-1 size-6 shrink-0 rounded-full ${dot[m.light]}`} aria-hidden />
          <div className="min-w-0"><p className="text-lg font-semibold">{m.market === "B3" ? "🇧🇷 Brasil (B3)" : "🇺🇸 Estados Unidos"}</p>
            <p className="text-sm">{m.open ? "Bolsa aberta agora" : "Bolsa fechada agora"}</p>
            <p className="text-sm text-muted-foreground">{m.open ? (m.fresh ? "Preços chegando normalmente" : "Preços atrasados ou parados — o robô aguarda") : "Os preços voltam quando a bolsa abrir"}{m.lastAt ? ` · último preço às ${hour(new Date(m.lastAt).toISOString())}` : ""}</p></div>
        </div>)}</div>
        <p className="mt-2 text-xs text-muted-foreground">Os preços do Brasil chegam com alguns minutos de atraso; os dos EUA, a cada minuto.</p>
      </section>

      <section aria-labelledby="escudo"><h2 id="escudo" className="mb-3 text-lg font-semibold">Escudo de proteção</h2>
        {data.locks.length === 0
          ? <div className="rounded-lg border border-success/40 bg-success/10 p-4 text-lg font-semibold text-success">✅ Liberado para operar — nenhuma trava de segurança ativada hoje</div>
          : <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-4"><p className="text-lg font-semibold text-destructive">🔒 Trava de segurança ativada</p><ul className="mt-1 list-disc pl-5 text-sm">{data.locks.map((l) => <li key={l}>{l}</li>)}</ul></div>}
      </section>

      <section aria-labelledby="abertas"><h2 id="abertas" className="mb-3 text-lg font-semibold">Operações abertas agora</h2>
        {data.cards.length === 0
          ? <p className="rounded-lg border border-border bg-card p-5 text-center text-muted-foreground">Nenhuma operação aberta no momento — aguardando uma oportunidade segura</p>
          : <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{data.cards.map((c) => <article key={c.key} className="rounded-lg border border-border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2"><span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${c.model === "2.0" ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground"}`}>{c.label}</span><span className="text-xs">{c.protectedProfit ? "🛡️ Lucro já protegido" : "⏳ Em andamento"}</span></div>
            <p className="mt-3 text-2xl font-bold">{c.symbol} <span className={`text-base font-semibold ${c.direction === "long" ? "text-success" : "text-destructive"}`}>{c.direction === "long" ? "Compra" : "Venda"}</span></p>
            <dl className="mt-3 grid grid-cols-2 gap-y-1 text-sm"><dt className="text-muted-foreground">Preço que entrou</dt><dd className="num text-right">{c.entry.toFixed(2)}</dd><dt className="text-muted-foreground">Preço atual</dt><dd className="num text-right">{c.price?.toFixed(2) ?? "—"}</dd></dl>
            <p className={`mt-3 text-xl font-semibold ${tone(c.pnl ?? 0)}`}>{c.pnl === null ? "Aguardando preço" : `${c.pnl >= 0 ? "Ganhando" : "Perdendo"} ${money(Math.abs(c.pnl), c.market)}`}</p>
          </article>)}</div>}
      </section>

      <section aria-labelledby="placar"><h2 id="placar" className="mb-3 text-lg font-semibold">Placar fácil · Modelo Novo 2.0 × Modelo Antigo 1.0</h2>
        <div className="grid gap-3 lg:grid-cols-2">{(["B3", "US"] as const).map((m) => <div key={m} className="rounded-lg border border-border bg-card p-4">
          <p className="mb-3 font-semibold">{m === "B3" ? "🇧🇷 Brasil (em R$)" : "🇺🇸 Estados Unidos (em US$)"}</p>
          <div className="grid gap-3 sm:grid-cols-2"><ScoreBox title="Modelo Novo 2.0" note="desde 30/11" s={data.scoreboard[m].v2} m={m} /><ScoreBox title="Modelo Antigo 1.0" note="desde o início" s={data.scoreboard[m].v1} m={m} /></div>
        </div>)}</div>
        <p className="mt-2 text-xs text-muted-foreground">Todos os valores do placar são o resultado líquido: o ganho ou a perda depois de descontar os custos estimados de cada operação (Brasil: 0,252% (25,2 bps) no Modelo Antigo e 0,06% no Modelo Novo; EUA: SPY 1,95 bps · QQQ 2,36 bps nos dois). Dinheiro de simulação: R$ 100 ou US$ 100 por operação. Não é recomendação de investimento.</p>
      </section>

      <section aria-labelledby="diario"><h2 id="diario" className="mb-3 text-lg font-semibold">O que o robô fez hoje</h2>
        {data.events.length === 0 ? <p className="rounded-lg border border-border bg-card p-4 text-muted-foreground">Ainda nada hoje. Quando o robô entrar, sair ou recusar uma oportunidade, aparece aqui.</p>
          : <ol className="space-y-2">{data.events.map((e, i) => <li key={i} className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 rounded-lg border border-border bg-card p-3"><span className="num text-sm text-muted-foreground">{hour(e.at)}</span><span className={e.tone === "good" ? "text-success" : e.tone === "bad" ? "text-destructive" : ""}>{e.text}</span></li>)}</ol>}
      </section>
      <p className="text-xs text-muted-foreground">Atualizado às {hour(data.computedAt)} (horário de Brasília). Esta página só mostra informações; não envia ordens nem muda nenhuma regra.</p>
    </div>}
  </AppShell>;
}
function ScoreBox({ title, note, s, m }: { title: string; note: string; s: Score; m: "B3" | "US" }) {
  return <div className="rounded-md border border-border p-3"><p className="text-sm font-medium">{title} <span className="text-xs text-muted-foreground">· {note}</span></p>
    <p className="mt-2 text-xs text-muted-foreground">Hoje · líquido</p><p className={`text-lg font-semibold ${tone(s.today)}`}>{money(s.today, m)}</p>
    <p className="mt-1 text-xs text-muted-foreground">Acumulado · líquido</p><p className={`text-2xl font-bold ${tone(s.total)}`}>{money(s.total, m)}</p>
    <p className="mt-1 text-sm">{s.wins} {s.wins === 1 ? "vitória" : "vitórias"} de {s.trades} {s.trades === 1 ? "operação" : "operações"}</p></div>;
}
