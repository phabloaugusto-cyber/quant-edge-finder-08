import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { AppShell, PageHeader, Panel, Stat } from "@/components/app-shell";
import { EmptyState, GateTag } from "./painel";
import { PartialScoreTag } from "@/components/partial-score-tag";
import { FACTOR_LABELS, REGIME_LABELS, fmtDateTime, fmtNum, scoreTone } from "@/lib/quant";
import { confidenceTone, protectionTone, verdictTone, REJECTION_STAGE_LABELS } from "@/lib/decision";

export const Route = createFileRoute("/_authenticated/ativos_/$symbol")({
  head: ({ params }) => ({
    meta: [
      { title: `${params.symbol} — análise quantitativa | Quant Terminal` },
      {
        name: "description",
        content: `Score, regime, setups detectados, risco e histórico de sinais do ativo ${params.symbol}.`,
      },
      { property: "og:title", content: `${params.symbol} — análise quantitativa` },
      {
        property: "og:description",
        content: `Score, regime e histórico de sinais de ${params.symbol}.`,
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AtivoPage,
});

function AtivoPage() {
  const { symbol } = Route.useParams();

  const { data } = useQuery({
    queryKey: ["asset", symbol],
    queryFn: async () => {
      const { data: asset } = await supabase
        .from("assets")
        .select("*")
        .eq("symbol", symbol)
        .maybeSingle();
      if (!asset)
        return {
          asset: null,
          signals: [],
          candles: [],
          regime: null,
          scores: [],
          factors: [],
          relations: [],
          rejected: [],
        };


      const [signals, candles, regime] = await Promise.all([
        supabase
          .from("signals")
          .select("*")
          .eq("asset_id", asset.id)
          .order("generated_at", { ascending: false })
          .limit(20),
        supabase
          .from("candles")
          .select("ts, open, high, low, close, volume")
          .eq("asset_id", asset.id)
          .order("ts", { ascending: false })
          .limit(1),
        supabase
          .from("market_regimes")
          .select("regime, confidence, ts")
          .eq("asset_id", asset.id)
          .order("ts", { ascending: false })
          .limit(1),
      ]);

      const last = signals.data?.[0];
      const [scoresRes, factorsRes, relationsRes, rejectedRes] = await Promise.all([
        last
          ? supabase.from("signal_scores").select("factor, score, weight").eq("signal_id", last.id)
          : Promise.resolve({ data: [] as { factor: string; score: number; weight: number }[] }),
        last
          ? supabase.from("signal_factors").select("kind, label, detail").eq("signal_id", last.id)
          : Promise.resolve({ data: [] as { kind: string; label: string; detail: string | null }[] }),
        supabase
          .from("asset_relations")
          .select("id, relation_type, weight, notes, external_series(code, name), related:assets!asset_relations_related_asset_id_fkey(symbol)")
          .eq("asset_id", asset.id),
        supabase
          .from("rejected_candidates")
          .select("id, generated_at, opportunity_score, rejected_stage, rejection_reasons, hypothetical_result_r")
          .eq("asset_id", asset.id)
          .order("generated_at", { ascending: false })
          .limit(10),
      ]);

      return {
        asset,
        signals: signals.data ?? [],
        candles: candles.data ?? [],
        regime: regime.data?.[0] ?? null,
        scores: scoresRes.data ?? [],
        factors: factorsRes.data ?? [],
        relations: relationsRes.data ?? [],
        rejected: rejectedRes.data ?? [],
      };
    },
  });


  const asset = data?.asset;
  const last = data?.signals?.[0];
  const candle = data?.candles?.[0];

  return (
    <AppShell>
      <PageHeader
        title={symbol}
        subtitle={asset ? `${asset.name ?? ""} · ${asset.market}${asset.sector ? ` · ${asset.sector}` : ""}` : "Ativo não encontrado"}
      />

      {last && (
        <Panel title="Decisão completa" className="mb-4">
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="space-y-1 text-sm">
              <Row label="Opportunity Score" value={`${fmtNum(Number(last.score), 0)}/100`} tone={scoreTone(Number(last.score))} />
              <Row
                label="Protection Score"
                value={last.protection_score === null ? "—" : `${fmtNum(Number(last.protection_score), 0)}/100`}
                tone={protectionTone(last.protection_score === null ? null : Number(last.protection_score))}
              />
              <div className="-mt-1">
                <PartialScoreTag snapshot={last.indicators_snapshot} />
              </div>
              <Row
                label="Confidence"
                value={`${last.confidence_grade ?? "—"} · N=${last.sample_size ?? 0}`}
                tone={confidenceTone(last.confidence_grade)}
              />
              <Row label="Regime" value={last.regime ? REGIME_LABELS[last.regime] ?? last.regime : "—"} />
              <Row label="Risco/retorno" value={last.risk_reward ? `1:${fmtNum(Number(last.risk_reward))}` : "—"} />
              <Row label="Engine" value={last.engine_version} />
            </div>
            <div>
              <div className="label-caps mb-2 text-success">Fatores favoráveis</div>
              <FactorList items={(data?.factors ?? []).filter((f) => f.kind === "positive")} empty="Nenhum registrado." />
            </div>
            <div>
              <div className="label-caps mb-2 text-destructive">Fatores contrários</div>
              <FactorList items={(data?.factors ?? []).filter((f) => f.kind !== "positive")} empty="Nenhum registrado." />
            </div>
          </div>
          <div className="mt-4 border-t border-border pt-3">
            <span className="label-caps">Decisão final</span>
            <div className={`num mt-1 text-lg font-semibold ${verdictTone(last.verdict)}`}>
              {last.verdict ?? (last.risk_gate_decision === "approved" ? "APROVADO" : "REJEITADO")}
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              {(last.gate_reasons ?? []).join(" · ") || "Sem motivo registrado."}
            </p>
          </div>
        </Panel>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">

        <Stat label="Último fechamento" value={candle ? fmtNum(Number(candle.close)) : "—"} hint={candle ? fmtDateTime(candle.ts) : "Sem candles"} />
        <Stat
          label="Score atual"
          value={last ? fmtNum(Number(last.score), 0) : "—"}
          tone={last ? scoreTone(Number(last.score)) : ""}
          hint={last?.classification ?? "Sem análise"}
        />
        <Stat
          label="Regime"
          value={data?.regime ? REGIME_LABELS[data.regime.regime] ?? "—" : "—"}
          hint={data?.regime ? fmtDateTime(data.regime.ts) : "Sem leitura"}
        />
        <Stat label="Risco/retorno" value={last ? fmtNum(Number(last.risk_reward)) : "—"} hint="Da última análise" />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel title="Subscores da última análise">
          {(data?.scores.length ?? 0) === 0 ? (
            <EmptyState text="Nenhuma análise gerada para este ativo ainda." />
          ) : (
            <ul className="space-y-2">
              {data?.scores.map((s) => (
                <li key={s.factor}>
                  <div className="flex justify-between text-sm">
                    <span>{FACTOR_LABELS[s.factor] ?? s.factor}</span>
                    <span className="num">{fmtNum(Number(s.score), 0)}/100</span>
                  </div>
                  <div className="mt-1 h-1.5 rounded bg-muted">
                    <div
                      className="h-1.5 rounded bg-primary"
                      style={{ width: `${Math.min(100, Number(s.score))}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Histórico de sinais">
          {(data?.signals.length ?? 0) === 0 ? (
            <EmptyState text="Sem sinais registrados para este ativo." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="label-caps border-b border-border text-left">
                    <th className="pb-2">Data</th>
                    <th className="pb-2">Direção</th>
                    <th className="pb-2">Score</th>
                    <th className="pb-2">Gate</th>
                  </tr>
                </thead>
                <tbody>
                  {data?.signals.map((s) => (
                    <tr key={s.id} className="border-b border-border/60 last:border-0">
                      <td className="py-2 text-xs text-muted-foreground">{fmtDateTime(s.generated_at)}</td>
                      <td className="py-2 uppercase">{s.direction}</td>
                      <td className={`num py-2 ${scoreTone(Number(s.score))}`}>{fmtNum(Number(s.score), 0)}</td>
                      <td className="py-2"><GateTag value={s.risk_gate_decision} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel title="Contexto do ativo">
          {(data?.relations.length ?? 0) === 0 ? (
            <EmptyState text="Nenhuma relação cadastrada. Aqui ficam os fatores que influenciam este ativo (Ibovespa, dólar, Brent, minério, curva de juros, setor)." />
          ) : (
            <ul className="space-y-2 text-sm">
              {data?.relations.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-3">
                  <span className="num">{r.related?.symbol ?? r.external_series?.code ?? "—"}</span>
                  <span className="text-xs text-muted-foreground">
                    {r.external_series?.name ?? r.relation_type}
                  </span>
                  <span className="num text-xs">peso {fmtNum(Number(r.weight), 1)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Oportunidades recusadas neste ativo">
          {(data?.rejected.length ?? 0) === 0 ? (
            <EmptyState text="Nenhuma oportunidade recusada registrada. Recusas também são acompanhadas para medir a qualidade do filtro." />
          ) : (
            <ul className="space-y-2 text-sm">
              {data?.rejected.map((r) => (
                <li key={r.id} className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs text-muted-foreground">{fmtDateTime(r.generated_at)}</div>
                    <div className="text-xs">
                      {REJECTION_STAGE_LABELS[r.rejected_stage] ?? r.rejected_stage}
                      {(r.rejection_reasons ?? []).length > 0 &&
                        ` · ${(r.rejection_reasons ?? []).join(" · ")}`}
                    </div>
                  </div>
                  <span className="num text-xs">
                    {fmtNum(Number(r.opportunity_score), 0)}
                    {r.hypothetical_result_r !== null && (
                      <span className="ml-2 text-muted-foreground">
                        {fmtNum(Number(r.hypothetical_result_r), 2)}R
                      </span>
                    )}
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

function Row({ label, value, tone = "" }: { label: string; value: string; tone?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className={`num font-medium ${tone}`}>{value}</span>
    </div>
  );
}

function FactorList({
  items,
  empty,
}: {
  items: { label: string; detail: string | null }[];
  empty: string;
}) {
  if (items.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="space-y-1.5 text-sm">
      {items.map((f, i) => (
        <li key={i}>
          <span>{f.label}</span>
          {f.detail && <span className="block text-xs text-muted-foreground">{f.detail}</span>}
        </li>
      ))}
    </ul>
  );
}
