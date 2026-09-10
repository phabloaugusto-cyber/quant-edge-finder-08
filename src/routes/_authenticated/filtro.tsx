import { useState } from "react";
import { FreshnessToggle } from "@/components/validation-status";
import { FRESHNESS_CRITERION } from "@/lib/analysis/freshness";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { AppShell, PageHeader, Panel, Stat } from "@/components/app-shell";
import { CalibrationTable, CompareTable, pct, rr } from "@/components/validation-tables";
import { fmtNum, REGIME_LABELS } from "@/lib/quant";
import {
  DECISION_ORDER,
  applyFreshnessFilter,
  bucketBy,
  computeGroupStats,
  freshnessState,
  type FreshnessFilter,
  groupByKey,
  isApproved,
  isForward,
  isRejected,
  primaryOnly,
  sampleShape,
  type OutcomeRow,
  type SampleCohort,
} from "@/lib/validation";
import { EmptyState } from "./painel";

export const Route = createFileRoute("/_authenticated/filtro")({
  head: () => ({
    meta: [
      { title: "Filter Effectiveness — Quant Terminal" },
      {
        name: "description",
        content:
          "Forward validation do Engine 1.0: aprovados versus shadow trades rejeitadas, calibração de score, protection, confiança, regime e timeframe.",
      },
      { property: "og:title", content: "Filter Effectiveness — Quant Terminal" },
      {
        property: "og:description",
        content: "O filtro realmente melhora a qualidade das oportunidades? Evidência prospectiva.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: FilterEffectiveness,
});

async function load() {
  const { data } = await supabase
    .from("candidate_outcomes")
    .select(
      "details, id, decision_status, is_shadow, gate_decision, opportunity_score, protection_score, confidence_grade, regime, timeframe, status, first_hit, outcome, result_r, mfe_r, mae_r, sample_size, engine_version, analysis_mode, generated_at, sample_cohort, episode_id, episode_role, episode_seq, signal_candle_at, decision_created_at, observation_started_at",
    )
    .is("backtest_run_id", null)
    .order("generated_at", { ascending: false })
    .limit(5000);
  return (data ?? []) as unknown as (OutcomeRow & {
    id: string;
    engine_version: string;
    generated_at: string;
  })[];
}

function FilterEffectiveness() {
  const { data, isLoading } = useQuery({ queryKey: ["filter-effectiveness"], queryFn: load });
  const [cohort, setCohort] = useState<SampleCohort>("forward");
  const [freshness, setFreshness] = useState<FreshnessFilter>("all");
  const all = data ?? [];
  const cohortRows = all.filter((r) => (cohort === "forward" ? isForward(r) : !isForward(r)));
  // Qualidade do dado usado na decisão — filtro de amostra, não de decisão.
  const rawRows = applyFreshnessFilter(cohortRows, freshness);
  const freshCount = cohortRows.filter((r) => freshnessState(r) === "fresh").length;
  const staleCount = cohortRows.filter((r) => freshnessState(r) === "stale").length;
  const unknownCount = cohortRows.filter((r) => freshnessState(r) === "unknown").length;
  const shape = sampleShape(rawRows);
  // Amostra efetiva: apenas o sinal primário de cada episódio de oportunidade.
  // Reforços continuam registrados e auditáveis, mas não inflam N/expectancy/Protected R.
  const rows = primaryOnly(rawRows);
  const counts = {
    forward: all.filter(isForward).length,
    historical: all.filter((r) => !isForward(r)).length,
  };

  const approved = rows.filter(isApproved);
  const rejected = rows.filter(isRejected);
  const observe = rows.filter((r) => r.decision_status === "OBSERVAR");

  const appStats = computeGroupStats(approved);
  const rejStats = computeGroupStats(rejected);
  const protectedR = rejStats.totalR < 0 ? -rejStats.totalR : 0;

  return (
    <AppShell>
      <PageHeader
        title="Filter Effectiveness"
        subtitle="O FILTRO REALMENTE ESTÁ MELHORANDO A QUALIDADE DAS OPORTUNIDADES? Comparação prospectiva entre o que o Engine 1.0 aprovou e o que recusou."
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {(["forward", "historical"] as SampleCohort[]).map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setCohort(c)}
            className={`label-caps rounded-md border px-3 py-1.5 text-xs transition-colors ${
              cohort === c
                ? "border-primary bg-primary/10 text-primary"
                : "border-border text-muted-foreground hover:text-foreground"
            }`}
          >
            {c === "forward" ? "Forward (prospectiva)" : "Historical / baseline"} ·{" "}
            <span className="num">{counts[c]}</span>
          </button>
        ))}
        <span className="text-xs text-muted-foreground">
          {cohort === "forward"
            ? "Somente decisões criadas após o início oficial da Forward Validation."
            : "Decisões criadas antes do início oficial da validação — nunca misturadas à amostra prospectiva."}
        </span>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <FreshnessToggle value={freshness} onChange={setFreshness} />
        <span className="text-xs text-muted-foreground">
          Qualidade do dado na decisão: <span className="num text-success">{freshCount}</span>{" "}
          fresco(s) · <span className="num text-warning">{staleCount}</span> atrasado(s) ·{" "}
          <span className="num">{unknownCount}</span> desconhecido(s) (anterior à instrumentação).
          Critério: {FRESHNESS_CRITERION}
        </span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Stat
          label="Raw signals"
          value={String(shape.rawSignals)}
          hint="Decisões registradas pelo Engine 1.0 (inclui reforços do mesmo episódio)"
        />
        <Stat
          label="Independent opportunities"
          value={String(shape.independentOpportunities)}
          hint={`Tamanho efetivo da amostra · ${shape.reinforcements} reforço(s) fora do N`}
        />
        <Stat
          label="Reforços / continuações"
          value={String(shape.reinforcements)}
          hint="Sinais consecutivos do mesmo ativo, timeframe, direção e setup"
        />
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Aprovados acompanhados"
          value={String(appStats.n)}
          hint={`${appStats.closed} concluídos · ${appStats.tracking} em acompanhamento`}
        />
        <Stat
          label="Rejeitados (shadow trades)"
          value={String(rejStats.n)}
          hint={`${rejStats.closed} concluídos · ${observe.length} em observação`}
        />
        <Stat
          label="Diferença de expectancy"
          value={
            appStats.expectancy !== null && rejStats.expectancy !== null
              ? `${fmtNum(appStats.expectancy - rejStats.expectancy, 2)}R`
              : "—"
          }
          hint="Aprovados menos rejeitados"
          tone={
            appStats.expectancy !== null &&
            rejStats.expectancy !== null &&
            appStats.expectancy > rejStats.expectancy
              ? "text-success"
              : "text-muted-foreground"
          }
        />
        <Stat
          label="Protected R"
          value={protectedR > 0 ? `+${fmtNum(protectedR, 1)}R` : "0,0R"}
          hint="Prejuízo contrafactual evitado"
          tone={protectedR > 0 ? "text-success" : "text-muted-foreground"}
        />
      </div>

      <div className="panel mt-4 border-warning/30 p-4">
        <p className="text-xs text-muted-foreground">
          <span className="num text-warning">ATENÇÃO:</span> Shadow Trades e Protected R são{" "}
          <strong>resultados contrafactuais/simulados</strong>. Nenhuma dessas operações foi
          executada e o valor <strong>não representa dinheiro efetivamente economizado</strong>. Os
          rejeitados usam exatamente os mesmos critérios de entrada, stop, alvo e encerramento dos
          aprovados.
        </p>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel title="Aprovados x rejeitados">
          {rows.length === 0 && !isLoading ? (
            <EmptyState text="Nenhum candidato acompanhado ainda. O Outcome Engine registra os desfechos automaticamente após cada ciclo." />
          ) : (
            <CompareTable a={appStats} b={rejStats} />
          )}
        </Panel>

        <Panel title="Distribuição por decisão original">
          {rows.length === 0 ? (
            <EmptyState text="Sem candidatos registrados." />
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="label-caps border-b border-border text-left">
                  <th className="pb-2">Decisão</th>
                  <th className="pb-2 text-right">N</th>
                  <th className="pb-2 text-right">Concluídos</th>
                  <th className="pb-2 text-right">Win rate</th>
                  <th className="pb-2 text-right">Expectancy</th>
                </tr>
              </thead>
              <tbody>
                {groupByKey(rows, (r) => r.decision_status, DECISION_ORDER).map((g) => {
                  const s = computeGroupStats(g.rows);
                  return (
                    <tr key={g.key} className="border-b border-border/60 last:border-0">
                      <td className="py-2 text-xs">{g.key}</td>
                      <td className="num py-2 text-right">{s.n}</td>
                      <td className="num py-2 text-right text-muted-foreground">{s.closed}</td>
                      <td className="num py-2 text-right">{pct(s.winRate)}</td>
                      <td className="num py-2 text-right">{rr(s.expectancy)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Panel>
      </div>

      <Panel title="Score calibration — o Opportunity Score significa algo?" className="mt-4">
        <CalibrationTable
          groupLabel="Faixa de Opportunity Score"
          groups={bucketBy(rows, (r) => r.opportunity_score)}
        />
      </Panel>

      <Panel
        title="Protection Score calibration — protection maior significa menos dano?"
        className="mt-4"
      >
        <CalibrationTable
          groupLabel="Faixa de Protection Score"
          columns="protection"
          groups={bucketBy(rows, (r) => r.protection_score)}
        />
      </Panel>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel title="Confidence calibration">
          <CalibrationTable
            groupLabel="Confiança"
            groups={groupByKey(rows, (r) => r.confidence_grade, [
              "A+",
              "A",
              "B",
              "C",
              "D",
            ])}
          />
        </Panel>
        <Panel title="Validação por timeframe">
          <CalibrationTable
            groupLabel="Timeframe"
            groups={groupByKey(rows, (r) => r.timeframe, ["15m", "1h", "1d"])}
          />
        </Panel>
      </div>

      <Panel title="Validação por regime de mercado" className="mt-4">
        <CalibrationTable
          groupLabel="Regime"
          groups={groupByKey(rows, (r) =>
            r.regime ? REGIME_LABELS[r.regime] ?? r.regime : "Sem regime",
          )}
        />
      </Panel>
    </AppShell>
  );
}
