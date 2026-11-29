import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { AppShell, PageHeader } from "@/components/app-shell";
import { loadSwingB3Research } from "@/lib/b3-swing-research";
import { SWING_MAX_SESSIONS, type SwingStats } from "@/lib/b3-swing";
const options = queryOptions({ queryKey: ["swing-b3-research"], queryFn: loadSwingB3Research, staleTime: 60_000 });
export const Route = createFileRoute("/_authenticated/swing-b3")({
  head: () => ({ meta: [{ title: "Carteira Swing B3 — Quant Terminal" }, { name: "description", content: "Teste paralelo das aprovações 1h do Engine 1.0 na B3 sem zeragem diária, comparado ao modelo intraday." }, { property: "og:title", content: "Carteira Swing B3 — Quant Terminal" }, { property: "og:description", content: "Resultado líquido, Profit Factor e drawdown do swing curto versus intraday na B3." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }] }),
  component: SwingB3,
});
const brl = (n: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(n);
const dt = (s: string | null) => s ? new Date(s).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "—";
function SwingB3() {
  const { data, isPending, error } = useQuery(options);
  return <AppShell><PageHeader title="Carteira Swing B3" subtitle="Teste paralelo · Aprovado 1h do Engine 1.0 · sem zeragem diária" />
    <p className="mb-5 text-sm text-muted-foreground">R$ 100 por operação, custo estimado de 0,06% ida e volta nos dois modelos. Entrada no fechamento do primeiro candle de 15m após o candle de 1h da decisão; uma posição por ativo. Swing sai por alvo, stop original, proteção após +1R ou no fechamento do {SWING_MAX_SESSIONS}º pregão. Intraday usa as mesmas decisões e zera às 17h. Nada é gravado e o Agora não muda.</p>
    {isPending && <p role="status">Calculando…</p>}
    {error && <p role="alert" className="text-destructive">{error instanceof Error ? error.message : "Falha ao consultar os registros"}</p>}
    {data && <>
      <h2 className="mb-3 text-lg font-semibold">Swing versus intraday</h2>
      <Stats rows={[{ label: "Swing · até 10 pregões", s: data.swing.stats }, { label: "Intraday · zera às 17h", s: data.intraday.stats }]} />
      <h2 className="mb-3 mt-7 text-lg font-semibold">Por ativo</h2>
      <Stats rows={data.perSymbol.flatMap((p) => [{ label: `${p.symbol}${p.source === "replay" ? "*" : ""} · swing`, s: p.swing }, { label: `${p.symbol}${p.source === "replay" ? "*" : ""} · intraday`, s: p.intraday }])} />
      <p className="my-4 text-sm text-muted-foreground">* Ativos adicionados em 29/11: decisões de um teste histórico gravado do Engine 1.0 desde junho e preços de candles de 1h, porque o app ainda não tem histórico de 15m para eles. Os demais usam as aprovações do acompanhamento diário e candles de 15m.</p>
      {data.missing.length > 0 && <p className="my-4 rounded-md border border-border p-3 text-sm">Sem decisões nem preços no app, ficaram fora do teste: {data.missing.join(", ")}.</p>}
      <h2 className="mb-3 mt-7 text-lg font-semibold">Operações swing</h2>
      <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-sm [&_td]:px-3 [&_th]:px-3 [&_td]:whitespace-nowrap"><thead><tr className="border-b border-border text-left text-xs text-muted-foreground"><th className="py-3">Ativo</th><th>Entrada</th><th>Preço</th><th>Saída</th><th>Preço</th><th>Motivo</th><th>Pregões</th><th>Líquido</th></tr></thead>
        <tbody>{data.swing.trades.map((t) => <tr key={t.decisionId} className="border-b border-border"><td className="py-3">{t.symbol}</td><td>{dt(t.entryAt)}</td><td className="num">{t.entry.toFixed(2)}</td><td>{dt(t.exitAt)}</td><td className="num">{t.exit?.toFixed(2) ?? "—"}</td><td>{t.reason ?? "aberta"}</td><td>{t.sessions || "—"}</td><td className={`num ${(t.net ?? 0) >= 0 ? "text-success" : "text-destructive"}`}>{t.net === null ? "—" : brl(t.net)}</td></tr>)}</tbody></table></div>
      <p className="mt-6 border-t border-border pt-4 text-xs text-muted-foreground">{data.decisions} aprovações 1h de {data.first.slice(0, 10)} a {data.last.slice(0, 10)} · descartadas por preço/horário/níveis: swing {data.swing.skipped}, intraday {data.intraday.skipped} · calculado em {new Date(data.computedAt).toLocaleString("pt-BR")}. Candles de 15m não mostram a ordem dentro do candle: com stop e alvo juntos, conta stop. Swing tem risco de gap noturno e não inclui aluguel, juros ou impostos. Reconstrução exploratória, não recomendação.</p>
    </>}
  </AppShell>;
}
function Stats({ rows }: { rows: { label: string; s: SwingStats }[] }) {
  return <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-sm [&_td]:px-3 [&_th]:px-3 [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap"><thead><tr className="border-b border-border text-left text-xs text-muted-foreground"><th className="py-3">Modelo</th><th>Concluídas</th><th>Abertas</th><th>Lucros / perdas</th><th>Bruto</th><th>Custos</th><th>Líquido</th><th>Profit Factor</th><th>Drawdown máx.</th></tr></thead>
    <tbody>{rows.map(({ label, s }) => <tr key={label} className="border-b border-border"><td className="py-3">{label}</td><td>{s.closed}</td><td>{s.open}</td><td>{s.wins} / {s.losses}</td><td className="num">{brl(s.gross)}</td><td className="num">{brl(s.costs)}</td><td className={`num ${s.net >= 0 ? "text-success" : "text-destructive"}`}>{brl(s.net)}</td><td className="num">{s.profitFactor === null ? "—" : s.profitFactor.toFixed(2)}</td><td className="num">{brl(-s.maxDrawdown)}</td></tr>)}</tbody></table></div>;
}
