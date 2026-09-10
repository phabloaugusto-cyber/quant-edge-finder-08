import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fmtDateTime } from "@/lib/quant";
import {
  DEFAULT_VALIDATION_THRESHOLDS,
  computeGroupStats,
  isApproved,
  isForward,
  isRejected,
  applyFreshnessFilter,
  freshnessState,
  type FreshnessFilter,
  primaryOnly,
  sampleShape,
  statusTone,
  validationStatus,
  type OutcomeRow,
  type ValidationThresholds,
} from "@/lib/validation";

async function load() {
  const [outcomes, engine, settings] = await Promise.all([
    supabase
      .from("candidate_outcomes")
      .select("details, decision_status, is_shadow, gate_decision, opportunity_score, protection_score, confidence_grade, regime, timeframe, status, first_hit, outcome, result_r, mfe_r, mae_r, sample_cohort, episode_id, episode_role, episode_seq")
      .is("backtest_run_id", null)
      .limit(5000),
    supabase
      .from("engine_versions")
      .select("version, label, frozen_at, validation_started_at, is_active")
      .eq("is_active", true)
      .order("frozen_at", { ascending: false })
      .limit(1),
    supabase.from("system_settings").select("key, value").eq("key", "validation_thresholds"),
  ]);

  return {
    rows: (outcomes.data ?? []) as unknown as OutcomeRow[],
    engine: engine.data?.[0] ?? null,
    thresholds:
      ((settings.data?.[0]?.value as ValidationThresholds | undefined) ??
        DEFAULT_VALIDATION_THRESHOLDS),
  };
}

export function ValidationStatusCard() {
  const { data } = useQuery({ queryKey: ["validation-status"], queryFn: load });
  const [freshness, setFreshness] = useState<FreshnessFilter>("all");
  const all = data?.rows ?? [];
  // Amostra prospectiva: apenas decisões criadas após o início oficial da Forward Validation.
  const forwardRows = all.filter(isForward);
  // Filtro de qualidade do dado (apresentação/validação, não altera decisões).
  const rawRows = applyFreshnessFilter(forwardRows, freshness);
  const staleCount = forwardRows.filter((r) => freshnessState(r) === "stale").length;
  const unknownCount = forwardRows.filter((r) => freshnessState(r) === "unknown").length;
  const shape = sampleShape(rawRows);
  // Amostra efetiva: um sinal por episódio de oportunidade (reforços não contam).
  const rows = primaryOnly(rawRows);
  const baseline = all.length - rawRows.length;
  const approved = rows.filter(isApproved);
  const rejected = rows.filter(isRejected);
  const appStats = computeGroupStats(approved);
  const closed = rows.filter((r) => r.status === "closed").length;
  const tracking = rows.length - closed;
  const { status, detail } = validationStatus(appStats, data?.thresholds);

  return (
    <div className="panel p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="label-caps">Validation status</h2>
        <div className="flex items-center gap-3">
          <FreshnessToggle value={freshness} onChange={setFreshness} />
          <span className={`num text-lg font-semibold ${statusTone(status)}`}>{status}</span>
        </div>
      </div>

      <div className="mt-3 grid gap-3 text-sm sm:grid-cols-3 lg:grid-cols-7">
        <Item label="Engine atual" value={data?.engine?.label ?? "Engine 1.0"} />
        <Item
          label="Validação desde"
          value={
            data?.engine?.validation_started_at
              ? fmtDateTime(data.engine.validation_started_at)
              : "—"
          }
        />
        <Item label="Raw signals (forward)" value={String(shape.rawSignals)} />
        <Item
          label="Independent opportunities"
          value={String(shape.independentOpportunities)}
        />
        <Item label="Aprovados (forward)" value={String(approved.length)} />
        <Item label="Rejeitados (forward)" value={String(rejected.length)} />
        <Item label="Concluídos / acompanhando" value={`${closed} / ${tracking}`} />
      </div>

      <p className="mt-3 text-xs text-muted-foreground">
        {shape.reinforcements > 0 ? (
          <>
            <span className="num">{shape.reinforcements}</span> sinal(is) de reforço/continuação
            preservados individualmente, mas fora do N estatístico (mesmo episódio de
            oportunidade).{" "}
          </>
        ) : null}
        {detail} N total da amostra concluída: <span className="num">{closed}</span>. Fora da
        amostra prospectiva: <span className="num">{baseline}</span> candidato(s) HISTORICAL /
        BASELINE (decisão criada antes do início oficial da validação).{" "}
        Qualidade do dado na decisão (forward): <span className="num">{staleCount}</span>{" "}
        atrasado(s) · <span className="num">{unknownCount}</span> sem frescor conhecido
        (anterior à instrumentação).{" "}
        <Link to="/filtro" className="text-primary hover:underline">
          Ver Filter Effectiveness →
        </Link>
      </p>
    </div>
  );
}

export function FreshnessToggle({
  value,
  onChange,
}: {
  value: FreshnessFilter;
  onChange: (v: FreshnessFilter) => void;
}) {
  return (
    <div className="flex items-center gap-1 text-[11px]">
      {(["all", "fresh_only"] as const).map((opt) => (
        <button
          key={opt}
          type="button"
          onClick={() => onChange(opt)}
          className={`rounded border px-2 py-0.5 ${
            value === opt
              ? "border-primary text-primary"
              : "border-border text-muted-foreground hover:text-foreground"
          }`}
          title="Filtra a amostra pela qualidade do dado usado na decisão. Não altera nenhuma decisão do Engine 1.0."
        >
          {opt === "all" ? "Amostra completa" : "Somente dados frescos"}
        </button>
      ))}
    </div>
  );
}

function Item({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="label-caps text-muted-foreground">{label}</p>
      <p className="num mt-0.5">{value}</p>
    </div>
  );
}
