import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { AppShell, PageHeader, Panel, Stat } from "@/components/app-shell";
import { EmptyState } from "./painel";
import { fmtDateTime } from "@/lib/quant";

export const Route = createFileRoute("/_authenticated/saude")({
  head: () => ({
    meta: [
      { title: "System Health — Quant Terminal" },
      {
        name: "description",
        content:
          "Estado do banco, provedores de dados, última atualização de candles, última análise executada e erros recentes.",
      },
      { property: "og:title", content: "System Health — Quant Terminal" },
      { property: "og:description", content: "Saúde operacional da plataforma quantitativa." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Saude,
});

function Saude() {
  const { data, isError } = useQuery({
    queryKey: ["health"],
    refetchInterval: 60_000,
    queryFn: async () => {
      const [candle, signal, logs, providers, staleAssets] = await Promise.all([
        supabase.from("candles").select("ts, created_at").order("ts", { ascending: false }).limit(1),
        supabase.from("signals").select("generated_at").neq("analysis_mode", "us_forward_validation").order("generated_at", { ascending: false }).limit(1),
        supabase
          .from("system_logs")
          .select("id, level, source, message, created_at")
          .order("created_at", { ascending: false })
          .limit(20),
        supabase.from("data_providers").select("code, name, is_active, last_success_at, last_error"),
        supabase.from("assets").select("id", { count: "exact", head: true }).eq("is_active", true),
      ]);
      return {
        lastCandle: candle.data?.[0] ?? null,
        lastSignal: signal.data?.[0] ?? null,
        logs: logs.data ?? [],
        providers: providers.data ?? [],
        activeAssets: staleAssets.count ?? 0,
      };
    },
  });

  const errors = (data?.logs ?? []).filter((l) => l.level === "error");

  return (
    <AppShell>
      <PageHeader title="System Health" subtitle="Se algo parar, você identifica aqui sem abrir código." />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Banco de dados"
          value={isError ? "Falha" : "Operacional"}
          tone={isError ? "text-destructive" : "text-success"}
        />
        <Stat label="Último candle recebido" value={fmtDateTime(data?.lastCandle?.ts)} hint="Dado de mercado mais recente" />
        <Stat label="Última análise executada" value={fmtDateTime(data?.lastSignal?.generated_at)} />
        <Stat
          label="Erros recentes"
          value={String(errors.length)}
          tone={errors.length ? "text-destructive" : "text-success"}
          hint="Nos últimos registros"
        />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel title="Provedores de dados">
          {(data?.providers.length ?? 0) === 0 ? (
            <EmptyState text="Nenhum provedor cadastrado." />
          ) : (
            <ul className="space-y-2 text-sm">
              {data?.providers.map((p) => (
                <li key={p.code} className="flex items-center justify-between gap-2">
                  <span>{p.name}</span>
                  <span className="text-xs text-muted-foreground">{fmtDateTime(p.last_success_at)}</span>
                  <span className={`text-xs ${p.is_active ? "text-success" : "text-muted-foreground"}`}>
                    {p.is_active ? "ativo" : "inativo"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Logs do sistema">
          {(data?.logs.length ?? 0) === 0 ? (
            <EmptyState text="Nenhum log registrado ainda." />
          ) : (
            <ul className="space-y-2 text-xs">
              {data?.logs.map((l) => (
                <li key={l.id} className="flex gap-2">
                  <span
                    className={
                      l.level === "error"
                        ? "text-destructive"
                        : l.level === "warn"
                          ? "text-warning"
                          : "text-muted-foreground"
                    }
                  >
                    [{l.level}]
                  </span>
                  <span className="num text-muted-foreground">{l.source}</span>
                  <span className="flex-1">{l.message}</span>
                  <span className="text-muted-foreground">{fmtDateTime(l.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </AppShell>
  );
}
