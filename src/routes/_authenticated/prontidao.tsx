import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { AppShell, PageHeader, Panel, Stat } from "@/components/app-shell";
import {
  LIGHT_EMOJI,
  LIGHT_TONE,
  computeReadiness,
  type Criterion,
  type ReadinessInput,
} from "@/lib/readiness";
import { EmptyState } from "./painel";

export const Route = createFileRoute("/_authenticated/prontidao")({
  head: () => ({
    meta: [
      { title: "Placar de Prontidão — Quant Terminal" },
      {
        name: "description",
        content:
          "Semáforo por setup: amostra, diversidade de regime, resultado médio e eficácia do filtro na Forward Validation.",
      },
      { property: "og:title", content: "Placar de Prontidão — Quant Terminal" },
      {
        property: "og:description",
        content: "Veja rapidamente quais setups já acumularam evidência suficiente e quais seguem em validação.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Prontidao,
});

async function load(): Promise<ReadinessInput[]> {
  const { data } = await supabase
    .from("candidate_outcomes")
    .select(
      "decision_status, is_shadow, gate_decision, opportunity_score, protection_score, confidence_grade, regime, timeframe, direction, status, first_hit, outcome, result_r, mfe_r, mae_r, sample_cohort, episode_role, details, assets(symbol), setups(code, name)",
    )
    .is("backtest_run_id", null)
    .order("generated_at", { ascending: false })
    .limit(5000);

  return (data ?? []).map((r) => {
    const row = r as unknown as {
      assets?: { symbol?: string } | null;
      setups?: { code?: string; name?: string } | null;
    };
    return {
      ...(r as unknown as ReadinessInput),
      symbol: row.assets?.symbol ?? "—",
      setup_label: row.setups?.name ?? row.setups?.code ?? "Sem setup",
    };
  });
}

function Prontidao() {
  const { data, isLoading } = useQuery({
    queryKey: ["readiness"],
    queryFn: load,
    refetchInterval: 60_000,
  });

  const rows = computeReadiness(data ?? []);
  const counts = {
    green: rows.filter((r) => r.worst === "green").length,
    yellow: rows.filter((r) => r.worst === "yellow").length,
    red: rows.filter((r) => r.worst === "red").length,
  };

  return (
    <AppShell>
      <PageHeader
        title="Placar de Prontidão"
        subtitle="Cada linha é uma combinação ativo + timeframe + setup + direção. Só é considerada pronta quando os quatro critérios ficam verdes ao mesmo tempo."
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="🟢 Prontos" value={String(counts.green)} hint="Quatro critérios verdes" tone="text-success" />
        <Stat label="🟡 Em progresso" value={String(counts.yellow)} hint="Evidência parcial" tone="text-warning" />
        <Stat label="🔴 Insuficientes" value={String(counts.red)} hint="Sem evidência" tone="text-destructive" />
      </div>

      <Panel title="Setups avaliados" className="mt-4">
        {isLoading ? (
          <EmptyState text="Carregando desfechos…" />
        ) : rows.length === 0 ? (
          <EmptyState text="Nenhuma oportunidade concluída na validação prospectiva ainda." />
        ) : (
          <ul className="space-y-3">
            {rows.map((r) => (
              <li key={r.key} className="panel p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <span className="num text-sm font-semibold">{r.symbol}</span>{" "}
                    <span className="num text-xs text-muted-foreground">{r.timeframe}</span>{" "}
                    <span className="text-sm">· {r.setupLabel}</span>{" "}
                    <span className="text-xs text-muted-foreground">
                      · {r.direction === "long" ? "Compra" : r.direction === "short" ? "Venda" : "—"}
                    </span>
                  </div>
                  <span className={`text-xs font-semibold ${r.ready ? "text-success" : "text-warning"}`}>
                    {r.ready
                      ? "Pronto para considerar operação real"
                      : "Ainda em validação — não operar com dinheiro real"}
                  </span>
                </div>
                <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  <CriterionCard label="Quantidade (N)" c={r.sample} />
                  <CriterionCard label="Diversidade de regime" c={r.regimes} />
                  <CriterionCard label="Resultado médio" c={r.expectancy} />
                  <CriterionCard label="Filtro funciona" c={r.protectedR} />
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-4 text-xs text-muted-foreground">
          Leitura pura dos desfechos já registrados na validação prospectiva — nenhuma regra, peso ou
          decisão do motor é alterada aqui. Atualiza sozinho a cada minuto, acompanhando o ciclo
          automático. Simulação educativa, não é recomendação de investimento.
        </p>
      </Panel>
    </AppShell>
  );
}

function CriterionCard({ label, c }: { label: string; c: Criterion }) {
  return (
    <div className="rounded-md border border-border p-3">
      <div className="label-caps">{label}</div>
      <div className={`num mt-1 text-sm font-semibold ${LIGHT_TONE[c.light]}`}>
        {LIGHT_EMOJI[c.light]} {c.value}
      </div>
      <div className="mt-1 text-xs text-muted-foreground">{c.detail}</div>
    </div>
  );
}
