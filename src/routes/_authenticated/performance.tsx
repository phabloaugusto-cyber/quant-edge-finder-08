import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { AppShell, PageHeader, Panel, Stat } from "@/components/app-shell";
import { EmptyState } from "./painel";
import { fmtDateTime, fmtNum } from "@/lib/quant";

export const Route = createFileRoute("/_authenticated/performance")({
  head: () => ({
    meta: [
      { title: "Performance do sistema — Quant Terminal" },
      {
        name: "description",
        content:
          "Expectancy, profit factor, drawdown, payoff e taxa de acerto das operações simuladas do motor quantitativo.",
      },
      { property: "og:title", content: "Performance do sistema — Quant Terminal" },
      {
        property: "og:description",
        content: "Métricas reais de paper trading: expectancy, profit factor e drawdown.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Performance,
});

type Trade = {
  id: string;
  status: string;
  result_amount: number | null;
  result_pct: number | null;
  closed_at: string | null;
  assets: { symbol: string } | null;
};

function computeMetrics(trades: Trade[]) {
  const closed = trades.filter((t) => t.status === "closed" && t.result_amount !== null);
  const wins = closed.filter((t) => Number(t.result_amount) > 0);
  const losses = closed.filter((t) => Number(t.result_amount) <= 0);
  const grossWin = wins.reduce((a, t) => a + Number(t.result_amount), 0);
  const grossLoss = Math.abs(losses.reduce((a, t) => a + Number(t.result_amount), 0));
  const avgWin = wins.length ? grossWin / wins.length : 0;
  const avgLoss = losses.length ? grossLoss / losses.length : 0;
  const winRate = closed.length ? wins.length / closed.length : 0;
  const expectancy = closed.length ? winRate * avgWin - (1 - winRate) * avgLoss : 0;

  let equity = 0;
  let peak = 0;
  let maxDD = 0;
  const curve: number[] = [];
  for (const t of closed) {
    equity += Number(t.result_amount);
    curve.push(equity);
    peak = Math.max(peak, equity);
    maxDD = Math.max(maxDD, peak - equity);
  }

  return {
    closed: closed.length,
    winRate: winRate * 100,
    avgWin,
    avgLoss,
    payoff: avgLoss ? avgWin / avgLoss : 0,
    expectancy,
    profitFactor: grossLoss ? grossWin / grossLoss : 0,
    cumulative: equity,
    maxDrawdown: maxDD,
    curve,
  };
}

function Performance() {
  const { data } = useQuery({
    queryKey: ["performance"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("paper_trades")
        .select("id, status, result_amount, result_pct, closed_at, assets(symbol)")
        .order("closed_at", { ascending: true })
        .limit(1000);
      if (error) throw error;
      return (data ?? []) as unknown as Trade[];
    },
  });

  const trades = data ?? [];
  const m = computeMetrics(trades);

  return (
    <AppShell>
      <PageHeader
        title="Performance"
        subtitle="Só existe vantagem quando os números provam. Todas as métricas vêm das operações simuladas registradas."
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Operações fechadas" value={String(m.closed)} />
        <Stat label="Taxa de acerto" value={m.closed ? `${fmtNum(m.winRate, 1)}%` : "—"} />
        <Stat
          label="Expectancy"
          value={m.closed ? fmtNum(m.expectancy) : "—"}
          hint="Valor esperado por operação"
          tone={m.expectancy > 0 ? "text-success" : m.closed ? "text-destructive" : ""}
        />
        <Stat label="Profit factor" value={m.closed ? fmtNum(m.profitFactor) : "—"} />
        <Stat label="Payoff médio" value={m.closed ? fmtNum(m.payoff) : "—"} />
        <Stat label="Ganho médio" value={m.closed ? fmtNum(m.avgWin) : "—"} tone="text-success" />
        <Stat label="Perda média" value={m.closed ? fmtNum(m.avgLoss) : "—"} tone="text-destructive" />
        <Stat label="Drawdown máximo" value={m.closed ? fmtNum(m.maxDrawdown) : "—"} tone="text-warning" />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel title="Curva de capital simulada">
          {m.curve.length === 0 ? (
            <EmptyState text="Ainda não há operações simuladas encerradas para montar a curva." />
          ) : (
            <EquityCurve values={m.curve} />
          )}
        </Panel>
        <Panel title="Operações recentes">
          {trades.length === 0 ? (
            <EmptyState text="Nenhuma operação simulada registrada." />
          ) : (
            <ul className="space-y-2 text-sm">
              {trades.slice(-10).reverse().map((t) => (
                <li key={t.id} className="flex items-center justify-between">
                  <span className="num">{t.assets?.symbol ?? "—"}</span>
                  <span className="text-xs text-muted-foreground">{fmtDateTime(t.closed_at)}</span>
                  <span
                    className={`num ${Number(t.result_amount) > 0 ? "text-success" : "text-destructive"}`}
                  >
                    {t.result_amount === null ? "aberta" : fmtNum(Number(t.result_amount))}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </AppShell>
  );
}

function EquityCurve({ values }: { values: number[] }) {
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  const span = max - min || 1;
  const points = values
    .map((v, i) => `${(i / Math.max(1, values.length - 1)) * 100},${100 - ((v - min) / span) * 100}`)
    .join(" ");
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="h-48 w-full">
      <polyline
        points={points}
        fill="none"
        stroke="var(--primary)"
        strokeWidth="1.2"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
