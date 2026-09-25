import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { AppShell, PageHeader, Panel } from "@/components/app-shell";

export const Route = createFileRoute("/_authenticated/us-etfs")({
  head: () => ({ meta: [
    { title: "Universo Experimental — US ETFs | Quant Terminal" },
    { name: "description", content: "Pesquisa isolada de SPY e QQQ com dados intradiários em Nova York." },
    { property: "og:title", content: "Universo Experimental — US ETFs | Quant Terminal" },
    { property: "og:description", content: "Pesquisa histórica separada de SPY e QQQ, ainda aguardando arquivos e acesso administrativo para importação." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: UsEtfs,
});

function UsEtfs() {
  const status = useQuery({ queryKey: ["us-etf-status"], queryFn: async () => {
    const { data: assets } = await supabase.from("assets").select("id, symbol").eq("market", "US").in("symbol", ["SPY", "QQQ"]);
    const ids = (assets ?? []).map((a) => a.id);
    const { data } = ids.length ? await supabase.from("asset_data_status").select("asset_id, timeframe, candles_total, last_candle_ts, quality, gap_details").in("asset_id", ids) : { data: [] };
    return (assets ?? []).map((a) => ({ ...a, series: (data ?? []).filter((s) => s.asset_id === a.id) }));
  } });
  return <AppShell>
    <PageHeader title="Universo Experimental — US ETFs" subtitle="SPY e QQQ · pesquisa separada da B3" />
    <Panel title="Cobertura dos dados">
      <div className="grid gap-3 sm:grid-cols-2">{(status.data ?? []).map((a) => <div key={a.id} className="border border-border p-3 text-sm">
        <strong>{a.symbol}</strong><span className="ml-2 text-muted-foreground">Mercado: US · USD</span>
        {a.series.length ? a.series.map((s) => <p key={s.timeframe} className="mt-1 text-muted-foreground">{s.timeframe}: {s.candles_total.toLocaleString("pt-BR")} candles · última barra {s.last_candle_ts ? new Date(s.last_candle_ts).toLocaleString("pt-BR") : "—"} · qualidade {s.quality}</p>) : <p className="mt-2 text-muted-foreground">Ainda sem dados históricos importados.</p>}
      </div>)}</div>
      <p className="mt-3 text-xs text-muted-foreground">Sessão regular 09h30–16h, Nova York. Barras fora do pregão não entram na pesquisa. Feriados e encerramentos antecipados precisam de conferência antes de interpretar lacunas.</p>
    </Panel>
    <Panel title="Importar histórico FirstRate Data" className="mt-4">
      <p className="text-sm text-muted-foreground">O envio de arquivos está bloqueado enquanto o acesso administrativo estiver adiado. A tela pública continua sem senha; nenhum visitante pode importar dados. Quando houver acesso protegido e arquivos CSV do SPY e QQQ, poderemos validar a importação de 1 minuto e os testes históricos.</p>
    </Panel>
    <p className="mt-5 text-sm text-muted-foreground">Quando a importação estiver disponível e os arquivos tiverem sido conferidos, execute a pesquisa em <Link to="/backtest" className="text-primary underline">Teste Histórico</Link>, escolhendo o universo US. Nenhuma decisão ao vivo da B3 é alterada.</p>
  </AppShell>;
}
