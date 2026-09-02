import { FUNNEL_STAGES, type FunnelRow } from "@/lib/decision";
import { Panel } from "@/components/app-shell";

export function OpportunityFunnel({
  run,
  emptyText = "Nenhuma execução de análise registrada ainda. O funil é calculado a partir dos números reais de cada rodada.",
}: {
  run: (FunnelRow & { started_at?: string; engine_version?: string }) | null;
  emptyText?: string;
}) {
  if (!run) {
    return (
      <Panel title="Opportunity funnel">
        <p className="py-6 text-center text-sm text-muted-foreground">{emptyText}</p>
      </Panel>
    );
  }

  const top = Math.max(1, Number(run.combinations_analyzed) || 1);

  return (
    <Panel
      title="Opportunity funnel"
      action={
        run.engine_version ? (
          <span className="num text-[11px] text-muted-foreground">Engine {run.engine_version}</span>
        ) : null
      }
    >
      <p className="mb-4 text-xs text-muted-foreground">
        O valor da plataforma está no que ela elimina. Cada etapa abaixo descarta candidatos de baixa
        qualidade — números reais da última rodada de análise.
      </p>
      <ul className="space-y-2">
        {FUNNEL_STAGES.map((stage, i) => {
          const value = Number(run[stage.key] ?? 0);
          const prev = i === 0 ? value : Number(run[FUNNEL_STAGES[i - 1]!.key] ?? 0);
          const eliminated = Math.max(0, prev - value);
          const width = Math.max(2, (value / top) * 100);
          const last = i === FUNNEL_STAGES.length - 1;
          return (
            <li key={stage.key}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className={last ? "font-semibold" : ""}>{stage.label}</span>
                <span className={`num font-semibold ${last ? "text-success" : ""}`}>
                  {value.toLocaleString("pt-BR")}
                </span>
              </div>
              <div className="mt-1 h-2 rounded-full bg-secondary">
                <div
                  className={`h-2 rounded-full ${last ? "bg-success" : "bg-primary/70"}`}
                  style={{ width: `${width}%` }}
                />
              </div>
              {i > 0 && eliminated > 0 && (
                <div className="mt-0.5 text-[11px] text-muted-foreground">
                  −{eliminated.toLocaleString("pt-BR")} eliminados nesta etapa
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
