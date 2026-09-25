import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { AppShell, PageHeader, Panel, Stat } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { EmptyState } from "./painel";
import { fmtDateTime } from "@/lib/quant";
import { useAuth } from "@/hooks/useAuth";
import { ingestCandlesNow } from "@/lib/market-data.functions";

export const Route = createFileRoute("/_authenticated/dados")({
  head: () => ({
    meta: [
      { title: "Dados de mercado — Quant Terminal" },
      {
        name: "description",
        content:
          "Qualidade da ingestão de candles reais da B3: última atualização por ativo, gaps detectados, atrasos e falhas do provedor.",
      },
      { property: "og:title", content: "Dados de mercado — Quant Terminal" },
      {
        property: "og:description",
        content: "Status de ingestão, gaps e atrasos dos candles reais da B3.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Dados,
});

const QUALITY_LABEL: Record<string, string> = {
  ok: "OK",
  stale: "Desatualizado",
  gap: "Com gap",
  error: "Falha na API",
  unknown: "Sem dados",
};

function qualityTone(q: string) {
  if (q === "ok") return "text-success";
  if (q === "gap") return "text-warning";
  if (q === "stale" || q === "error") return "text-destructive";
  return "text-muted-foreground";
}

function Dados() {
  const { isAdmin } = useAuth();
  const queryClient = useQueryClient();
  const runIngest = useServerFn(ingestCandlesNow);
  const [running, setRunning] = useState(false);

  const { data } = useQuery({
    queryKey: ["data-status"],
    refetchInterval: 60_000,
    queryFn: async () => {
      const [status, runs, providers] = await Promise.all([
        supabase
          .from("asset_data_status")
          .select(
            "id, timeframe, provider, last_candle_ts, last_ingested_at, candles_total, gaps_detected, is_stale, staleness_minutes, quality, last_error, consecutive_failures, assets!inner(symbol, name, market)",
          )
          .eq("assets.market", "B3")
          .order("quality", { ascending: true }),
        supabase
          .from("ingestion_runs")
          .select(
            "id, provider, timeframe, trigger, status, started_at, duration_ms, candles_fetched, candles_inserted, duplicates_skipped, gaps_detected, error, assets!inner(symbol, market)",
          )
          .eq("assets.market", "B3")
          .order("started_at", { ascending: false })
          .limit(25),
        supabase.from("data_providers").select("code, name, is_active, priority, last_success_at, last_error").neq("code", "firstrate_csv"),
      ]);
      return {
        status: status.data ?? [],
        runs: runs.data ?? [],
        providers: providers.data ?? [],
      };
    },
  });

  const rows = data?.status ?? [];
  const okCount = rows.filter((r) => r.quality === "ok").length;
  const problems = rows.filter((r) => r.quality !== "ok");
  const totalCandles = rows.reduce((a, r) => a + (r.candles_total ?? 0), 0);

  async function handleRun() {
    setRunning(true);
    try {
      const result = await runIngest({ data: {} });
      const inserted = result.results.reduce((a, r) => a + r.inserted, 0);
      const errors = result.results.filter((r) => r.status === "error");
      toast.success(`Ingestão concluída: ${inserted} candles novos`, {
        description: errors.length ? `${errors.length} série(s) com falha — veja a tabela.` : undefined,
      });
      await queryClient.invalidateQueries({ queryKey: ["data-status"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao executar a ingestão");
    } finally {
      setRunning(false);
    }
  }

  return (
    <AppShell>
      <PageHeader
        title="Dados de mercado"
        subtitle="Candles reais da B3. Nenhum dado é simulado: quando a fonte falha, o sistema informa em vez de preencher."
      />

      {isAdmin && (
        <div className="mb-4">
          <Button size="sm" onClick={handleRun} disabled={running}>
            {running ? "Buscando..." : "Buscar dados agora"}
          </Button>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Séries monitoradas" value={String(rows.length)} hint="Ativo × timeframe" />
        <Stat
          label="Séries saudáveis"
          value={`${okCount}/${rows.length || 0}`}
          tone={rows.length && okCount === rows.length ? "text-success" : "text-warning"}
        />
        <Stat
          label="Com problema"
          value={String(problems.length)}
          tone={problems.length ? "text-destructive" : "text-success"}
          hint="Atraso, gap ou falha de API"
        />
        <Stat label="Candles armazenados" value={totalCandles.toLocaleString("pt-BR")} />
      </div>

      <div className="mt-4">
        <Panel title="Qualidade por ativo e timeframe">
          {rows.length === 0 ? (
            <EmptyState text="Nenhuma ingestão executada ainda. Um administrador pode iniciar em 'Buscar dados agora'." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="label-caps border-b border-border text-left">
                    <th className="pb-2">Ativo</th>
                    <th className="pb-2">TF</th>
                    <th className="pb-2">Último candle</th>
                    <th className="pb-2">Atraso</th>
                    <th className="pb-2">Gaps</th>
                    <th className="pb-2">Candles</th>
                    <th className="pb-2">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="border-b border-border/60 last:border-0">
                      <td className="num py-2">{r.assets?.symbol ?? "—"}</td>
                      <td className="py-2 text-xs uppercase text-muted-foreground">{r.timeframe}</td>
                      <td className="py-2 text-xs text-muted-foreground">{fmtDateTime(r.last_candle_ts)}</td>
                      <td className="num py-2 text-xs">
                        {r.staleness_minutes === null ? "—" : `${r.staleness_minutes} min`}
                      </td>
                      <td className={`num py-2 text-xs ${r.gaps_detected ? "text-warning" : ""}`}>
                        {r.gaps_detected}
                      </td>
                      <td className="num py-2 text-xs">{(r.candles_total ?? 0).toLocaleString("pt-BR")}</td>
                      <td className={`py-2 text-xs ${qualityTone(r.quality)}`}>
                        {QUALITY_LABEL[r.quality] ?? r.quality}
                        {r.last_error && (
                          <span className="block max-w-[220px] truncate text-muted-foreground">{r.last_error}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel title="Provedores de dados">
          <ul className="space-y-2 text-sm">
            {data?.providers.map((p) => (
              <li key={p.code} className="flex items-center justify-between gap-2">
                <span>{p.name}</span>
                <span className="text-xs text-muted-foreground">{fmtDateTime(p.last_success_at)}</span>
                <span className={`text-xs ${p.is_active ? "text-success" : "text-muted-foreground"}`}>
                  {p.is_active ? `ativo · prioridade ${p.priority}` : "inativo"}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted-foreground">
            A fonte é acessada por uma camada de abstração. Trocar de provedor não exige mudar os motores de
            análise.
          </p>
        </Panel>

        <Panel title="Últimas execuções de ingestão">
          {(data?.runs.length ?? 0) === 0 ? (
            <EmptyState text="Nenhuma execução registrada." />
          ) : (
            <ul className="space-y-2 text-xs">
              {data?.runs.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-2">
                  <span className={r.status === "success" ? "text-success" : "text-destructive"}>
                    [{r.status}]
                  </span>
                  <span className="num">{r.assets?.symbol ?? "—"}</span>
                  <span className="uppercase text-muted-foreground">{r.timeframe}</span>
                  <span className="flex-1">
                    {r.error
                      ? r.error
                      : `${r.candles_inserted} novos · ${r.duplicates_skipped} duplicados ignorados · ${r.gaps_detected} gaps`}
                  </span>
                  <span className="text-muted-foreground">{fmtDateTime(r.started_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </AppShell>
  );
}
