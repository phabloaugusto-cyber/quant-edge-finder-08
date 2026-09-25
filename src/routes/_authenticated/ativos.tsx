import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { AppShell, PageHeader, Panel } from "@/components/app-shell";
import { EmptyState } from "./painel";

export const Route = createFileRoute("/_authenticated/ativos")({
  head: () => ({
    meta: [
      { title: "Ativos monitorados — Quant Terminal" },
      {
        name: "description",
        content: "Lista de ativos acompanhados pelo motor quantitativo, com mercado, setor e status.",
      },
      { property: "og:title", content: "Ativos monitorados — Quant Terminal" },
      { property: "og:description", content: "Ativos acompanhados pelo motor quantitativo." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Ativos,
});

function Ativos() {
  const { data } = useQuery({
    queryKey: ["assets"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("assets")
        .select("id, symbol, name, market, sector, is_active")
        .eq("market", "B3")
        .order("symbol");
      if (error) throw error;
      return data;
    },
  });

  return (
    <AppShell>
      <PageHeader title="Ativos" subtitle="Universo monitorado pelo motor de análise." />
      <Panel>
        {!data || data.length === 0 ? (
          <EmptyState text="Nenhum ativo cadastrado. Adicione em Administração." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="label-caps border-b border-border text-left">
                  <th className="pb-2">Ativo</th>
                  <th className="pb-2">Nome</th>
                  <th className="pb-2">Mercado</th>
                  <th className="pb-2">Setor</th>
                  <th className="pb-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {data.map((a) => (
                  <tr key={a.id} className="border-b border-border/60 last:border-0">
                    <td className="py-2">
                      <Link
                        to="/ativos/$symbol"
                        params={{ symbol: a.symbol }}
                        className="num font-medium hover:text-primary"
                      >
                        {a.symbol}
                      </Link>
                    </td>
                    <td className="py-2 text-muted-foreground">{a.name}</td>
                    <td className="py-2">{a.market}</td>
                    <td className="py-2 text-muted-foreground">{a.sector ?? "—"}</td>
                    <td className="py-2 text-xs">
                      {a.is_active ? (
                        <span className="text-success">Ativo</span>
                      ) : (
                        <span className="text-muted-foreground">Inativo</span>
                      )}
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
