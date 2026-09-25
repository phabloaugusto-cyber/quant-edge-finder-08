import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { AppShell, PageHeader, Panel } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { importUsChunkFn } from "@/lib/us-research/import.functions";

export const Route = createFileRoute("/_authenticated/us-etfs")({
  head: () => ({ meta: [
    { title: "Universo Experimental — US ETFs | Quant Terminal" },
    { name: "description", content: "Pesquisa isolada de SPY e QQQ com dados intradiários em Nova York." },
    { property: "og:title", content: "Universo Experimental — US ETFs | Quant Terminal" },
    { property: "og:description", content: "Importação e pesquisa histórica de SPY e QQQ sem misturar resultados com a B3." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: UsEtfs,
});

function UsEtfs() {
  const send = useServerFn(importUsChunkFn);
  const [symbol, setSymbol] = useState<"SPY" | "QQQ">("SPY");
  const [file, setFile] = useState<File | null>(null);
  const [message, setMessage] = useState("");
  const [session, setSession] = useState(false);
  const [checking, setChecking] = useState(false);
  const status = useQuery({ queryKey: ["us-etf-status"], queryFn: async () => {
    const { data: assets } = await supabase.from("assets").select("id, symbol").eq("market", "US").in("symbol", ["SPY", "QQQ"]);
    const ids = (assets ?? []).map((a) => a.id);
    const { data } = ids.length ? await supabase.from("asset_data_status").select("asset_id, timeframe, candles_total, last_candle_ts, quality, gap_details").in("asset_id", ids) : { data: [] };
    return (assets ?? []).map((a) => ({ ...a, series: (data ?? []).filter((s) => s.asset_id === a.id) }));
  } });
  const importing = useMutation({ mutationFn: async () => {
    if (!file) throw new Error("Escolha um arquivo CSV.");
    const text = await file.text();
    // Keep each request under the server-function payload limit, splitting only on complete rows.
    const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
    const header = lines.shift() ?? "";
    let total = 0, inserted = 0, rejected = 0, duplicates = 0;
    const days = new Map<string, string[]>();
    for (const line of lines.filter(Boolean)) {
      const day = line.split(",")[0]?.slice(0, 10) ?? "unknown";
      days.set(day, [...(days.get(day) ?? []), line]);
    }
    let i = 0;
    for (const [day, chunk] of [...days].sort(([a], [b]) => a.localeCompare(b))) {
      if (!chunk.length) continue;
      if (chunk.length > 5000) throw new Error(`O dia ${day} ultrapassa o limite de linhas por envio.`);
      const result = await send({ data: { symbol, filename: `${file.name} (${day})`, text: [header, ...chunk].join("\n") } });
      total += result.received; inserted += result.inserted; rejected += result.rejected; duplicates += result.duplicates;
      setMessage(`${total.toLocaleString("pt-BR")} linhas verificadas; ${inserted.toLocaleString("pt-BR")} novas; ${rejected} inválidas.`);
      i += chunk.length;
    }
    await status.refetch();
    return { total, inserted, rejected, duplicates };
  }, onSuccess: (r) => setMessage(`Concluído: ${r.total} linhas; ${r.inserted} candles novos, ${r.duplicates} duplicados e ${r.rejected} rejeitados.`), onError: (e) => setMessage(e instanceof Error ? e.message : "Não foi possível importar.") });
  async function checkAccess() {
    setChecking(true);
    const { data } = await supabase.auth.getUser();
    setSession(!!data.user);
    setChecking(false);
    if (!data.user) setMessage("A importação exige uma conta de administrador já ativa. Sem acesso protegido, os arquivos não podem ser enviados com segurança.");
  }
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
      <p className="mb-3 text-sm text-muted-foreground">Arquivo CSV de 1 minuto com timestamp, open, high, low, close e volume. Horários no fuso de Nova York. O envio requer uma conta administrativa ativa; a tela pública continua sem senha.</p>
      {!session ? <Button variant="outline" disabled={checking} onClick={checkAccess}>{checking ? "Verificando…" : "Verificar acesso para importar"}</Button> : <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm">Ativo<select className="ml-2 border border-border bg-background p-2" value={symbol} onChange={(e) => setSymbol(e.target.value === "QQQ" ? "QQQ" : "SPY")}><option>SPY</option><option>QQQ</option></select></label>
        <input aria-label="Arquivo CSV" type="file" accept=".csv,text/csv" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <Button disabled={!file || importing.isPending} onClick={() => importing.mutate()}>{importing.isPending ? "Importando…" : "Importar CSV"}</Button>
      </div>}
      {message && <p role="status" className="mt-3 text-sm text-muted-foreground">{message}</p>}
    </Panel>
    <p className="mt-5 text-sm text-muted-foreground">Após importar, execute a pesquisa em <Link to="/backtest" className="text-primary underline">Teste Histórico</Link>, escolhendo o universo US. Nenhuma decisão ao vivo da B3 é alterada.</p>
  </AppShell>;
}
