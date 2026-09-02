import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { AppShell, PageHeader, Panel, Stat } from "@/components/app-shell";
import { fmtDateTime, fmtNum } from "@/lib/quant";
import { REJECTION_STAGE_LABELS, outcomeStats, type OutcomeStats } from "@/lib/decision";
import { EmptyState } from "./painel";

export const Route = createFileRoute("/_authenticated/filtro")({
  head: () => ({
    meta: [
      { title: "Eficiência do filtro — Quant Terminal" },
      {
        name: "description",
        content:
          "Compara operações aprovadas contra rejeitadas, mede expectancy hipotética das descartadas e o Protected R evitado pelo filtro.",
      },
      { property: "og:title", content: "Eficiência do filtro — Quant Terminal" },
      {
        property: "og:description",
        content: "Aprovadas x rejeitadas, Protection Score e Protected R.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: FilterEffectiveness,
});

async function load() {
  const [approved, rejected, settings] = await Promise.all([
    supabase
      .from("paper_trades")
      .select("id, status, result_amount, result_pct, risk_amount, signal_id")
      .eq("status", "closed")
      .limit(2000),
    supabase
      .from("rejected_candidates")
      .select(
        "id, generated_at, opportunity_score, protection_score, confidence_grade, rejected_stage, rejection_reasons, hypothetical_result_r, hypothetical_was_correct, evaluated_at, direction, assets(symbol)",
      )
      .order("generated_at", { ascending: false })
      .limit(2000),
    supabase.from("system_settings").select("key, value"),
  ]);

  return {
    approved: approved.data ?? [],
    rejected: rejected.data ?? [],
    settings: settings.data ?? [],
  };
}

function FilterEffectiveness() {
  const { data, isLoading } = useQuery({ queryKey: ["filter-effectiveness"], queryFn: load });

  const approvedRows = (data?.approved ?? []).map((t) => {
    const risk = Number(t.risk_amount);
    const result = Number(t.result_amount);
    const r = risk > 0 && Number.isFinite(result) ? result / risk : null;
    return { result_r: r, was_correct: r === null ? null : r > 0 };
  });
  const rejectedRows = (data?.rejected ?? []).map((r) => ({
    result_r: r.hypothetical_result_r === null ? null : Number(r.hypothetical_result_r),
    was_correct: r.hypothetical_was_correct,
  }));

  const appStats = outcomeStats(approvedRows);
  const rejStats = outcomeStats(rejectedRows, data?.rejected.length ?? 0);
  const protectedR = rejStats.totalR < 0 ? -rejStats.totalR : 0;

  const byStage = new Map<string, number>();
  for (const r of data?.rejected ?? []) {
    byStage.set(r.rejected_stage, (byStage.get(r.rejected_stage) ?? 0) + 1);
  }

  return (
    <AppShell>
      <PageHeader
        title="Eficiência do filtro"
        subtitle="A pergunta desta página: filtrar risco realmente tem valor? Comparamos o que foi aprovado com o que foi recusado."
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Candidatos rejeitados" value={String(rejStats.n)} hint={`${rejStats.evaluated} já avaliados`} />
        <Stat label="Aprovados encerrados" value={String(appStats.evaluated)} hint="Paper trades fechados" />
        <Stat
          label="Protected R (hipotético)"
          value={protectedR > 0 ? `+${fmtNum(protectedR, 1)}R` : "0,0R"}
          hint="Resultado negativo que as rejeitadas teriam produzido"
          tone={protectedR > 0 ? "text-success" : "text-muted-foreground"}
        />
        <Stat
          label="Diferença de expectancy"
          value={
            appStats.expectancy !== null && rejStats.expectancy !== null
              ? `${fmtNum(appStats.expectancy - rejStats.expectancy, 2)}R`
              : "—"
          }
          hint="Aprovadas menos rejeitadas"
        />
      </div>

      <div className="panel mt-4 border-warning/30 p-4">
        <p className="text-xs text-muted-foreground">
          <span className="num text-warning">ATENÇÃO:</span> Protected R e as estatísticas das
          operações rejeitadas são <strong>resultados hipotéticos</strong>, calculados aplicando as
          mesmas regras de simulação (mesmo stop, alvo e horizonte) às oportunidades que o sistema
          recusou. Não representam dinheiro efetivamente economizado.
        </p>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel title="Aprovadas x rejeitadas">
          <table className="w-full text-sm">
            <thead>
              <tr className="label-caps border-b border-border text-left">
                <th className="pb-2">Métrica</th>
                <th className="pb-2 text-right">Aprovadas</th>
                <th className="pb-2 text-right">Rejeitadas (hipotético)</th>
              </tr>
            </thead>
            <tbody>
              <CompareRow label="Amostra (N)" a={String(appStats.evaluated)} b={String(rejStats.evaluated)} />
              <CompareRow label="Taxa de sucesso" a={pct(appStats.winRate)} b={pct(rejStats.winRate)} />
              <CompareRow label="Expectancy" a={rr(appStats.expectancy)} b={rr(rejStats.expectancy)} />
              <CompareRow label="Profit factor" a={pf(appStats)} b={pf(rejStats)} />
              <CompareRow label="Resultado total" a={rr(appStats.totalR)} b={rr(rejStats.totalR)} />
            </tbody>
          </table>
          {appStats.evaluated === 0 && rejStats.evaluated === 0 && !isLoading && (
            <EmptyState text="Ainda não há resultados avaliados. A comparação aparece quando as operações aprovadas forem encerradas e as rejeitadas forem verificadas." />
          )}
        </Panel>

        <Panel title="Onde os candidatos são eliminados">
          {byStage.size === 0 ? (
            <EmptyState text="Nenhum candidato rejeitado registrado ainda." />
          ) : (
            <ul className="space-y-2 text-sm">
              {[...byStage.entries()]
                .sort((a, b) => b[1] - a[1])
                .map(([stage, count]) => (
                  <li key={stage} className="flex items-center justify-between">
                    <span>{REJECTION_STAGE_LABELS[stage] ?? stage}</span>
                    <span className="num">{count}</span>
                  </li>
                ))}
            </ul>
          )}
        </Panel>
      </div>

      <Panel title="Candidatos rejeitados recentes" className="mt-4">
        {(data?.rejected.length ?? 0) === 0 ? (
          <EmptyState text="Toda oportunidade recusada será registrada aqui com preço, motivo e o que teria acontecido." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="label-caps border-b border-border text-left">
                  <th className="pb-2">Ativo</th>
                  <th className="pb-2">Quando</th>
                  <th className="pb-2">Score</th>
                  <th className="pb-2">Etapa</th>
                  <th className="pb-2">Motivo</th>
                  <th className="pb-2 text-right">Hipotético</th>
                </tr>
              </thead>
              <tbody>
                {data?.rejected.slice(0, 50).map((r) => (
                  <tr key={r.id} className="border-b border-border/60 last:border-0">
                    <td className="num py-2">{r.assets?.symbol}</td>
                    <td className="py-2 text-xs text-muted-foreground">{fmtDateTime(r.generated_at)}</td>
                    <td className="num py-2">{fmtNum(Number(r.opportunity_score), 0)}</td>
                    <td className="py-2 text-xs">{REJECTION_STAGE_LABELS[r.rejected_stage] ?? r.rejected_stage}</td>
                    <td className="py-2 text-xs text-muted-foreground">
                      {(r.rejection_reasons ?? []).join(" · ") || "—"}
                    </td>
                    <td className="num py-2 text-right">
                      {r.hypothetical_result_r === null
                        ? "aguardando"
                        : `${fmtNum(Number(r.hypothetical_result_r), 2)}R`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </AppShell>
  );
}

function CompareRow({ label, a, b }: { label: string; a: string; b: string }) {
  return (
    <tr className="border-b border-border/60 last:border-0">
      <td className="py-2">{label}</td>
      <td className="num py-2 text-right">{a}</td>
      <td className="num py-2 text-right text-muted-foreground">{b}</td>
    </tr>
  );
}

const pct = (v: number | null) => (v === null ? "—" : `${fmtNum(v, 1)}%`);
const rr = (v: number | null) => (v === null ? "—" : `${fmtNum(v, 2)}R`);
const pf = (s: OutcomeStats) =>
  s.profitFactor === null ? "—" : s.profitFactor === Infinity ? "∞" : fmtNum(s.profitFactor, 2);
