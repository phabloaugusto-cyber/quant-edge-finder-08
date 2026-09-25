import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { AppShell, PageHeader, Panel } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { importAdminStatusFn, lockImportFn, unlockImportFn } from "@/lib/us-research/admin.functions";
import { importUsDayFn } from "@/lib/us-research/import.functions";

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
  const [cpf, setCpf] = useState("");
  const [password, setPassword] = useState("");
  const [symbol, setSymbol] = useState<"SPY" | "QQQ">("SPY");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const getAccess = useServerFn(importAdminStatusFn);
  const unlock = useServerFn(unlockImportFn);
  const lock = useServerFn(lockImportFn);
  const importDay = useServerFn(importUsDayFn);
  const access = useQuery({ queryKey: ["us-import-access"], queryFn: () => getAccess() });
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
      {access.isPending ? <p className="text-sm text-muted-foreground">Verificando acesso…</p> : access.data?.unlocked ? <div className="space-y-4">
        <div className="flex items-center justify-between gap-3"><p className="text-sm text-muted-foreground">Acesso administrativo ativo apenas para importar arquivos.</p><Button variant="outline" size="sm" onClick={async () => { await lock(); await access.refetch(); setFeedback(""); }}>Sair</Button></div>
        <div className="grid gap-3 sm:grid-cols-2"><label className="text-sm">Ativo<select aria-label="Ativo para importar" value={symbol} onChange={(e) => setSymbol(e.target.value as "SPY" | "QQQ")} className="mt-1 h-9 w-full rounded-md border border-input bg-background px-3"><option value="SPY">SPY</option><option value="QQQ">QQQ</option></select></label><label className="text-sm">Arquivo CSV<Input className="mt-1" type="file" accept=".csv,text/csv" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label></div>
        <Button disabled={!file || busy} onClick={async () => {
          if (!file) return;
          setBusy(true); setFeedback("");
          try {
            const text = await file.text();
            const lines = text.replace(/^\uFEFF/, "").trim().split(/\r?\n/);
            const header = lines.shift();
            if (!header || !/timestamp/i.test(header)) throw new Error("Cabeçalho CSV não reconhecido.");
            const byDay = new Map<string, string[]>();
            for (const line of lines) {
              if (!line.trim()) continue;
              const day = line.match(/\d{4}[-/]\d{2}[-/]\d{2}/)?.[0];
              if (!day) throw new Error("Arquivo contém data inválida.");
              const group = byDay.get(day) ?? []; group.push(line); byDay.set(day, group);
            }
            if (!byDay.size) throw new Error("Arquivo sem linhas para importar.");
            let inserted = 0, duplicates = 0, invalid = 0;
            for (const [day, rows] of byDay) {
              if (rows.length > 5000) throw new Error(`Pregão ${day} ultrapassou o limite seguro de linhas.`);
              const result = await importDay({ data: { symbol, filename: file.name, text: [header, ...rows].join("\n") } });
              inserted += result.inserted; duplicates += result.duplicates; invalid += result.invalid;
              setFeedback(`${byDay.size} pregões · processando ${day} · ${inserted} barras novas`);
            }
            setFeedback(`Concluído: ${byDay.size} pregões · ${inserted} barras novas · ${duplicates} duplicadas · ${invalid} inválidas. Confira a cobertura abaixo.`);
            await status.refetch();
          } catch (error) { setFeedback(error instanceof Error ? error.message : "Não foi possível importar o arquivo."); }
          finally { setBusy(false); }
        }}>Importar CSV</Button>
        {feedback && <p role="status" className="text-sm text-muted-foreground">{feedback}</p>}
      </div> : <form className="grid max-w-sm gap-3" onSubmit={async (event) => {
        event.preventDefault(); setBusy(true); setFeedback("");
        try { const result = await unlock({ data: { cpf: cpf.replace(/\D/g, ""), password } }); if (result.ok) { setPassword(""); setCpf(""); await access.refetch(); } else setFeedback("CPF ou senha incorretos."); }
        catch (error) { setFeedback(error instanceof Error ? error.message : "Não foi possível verificar o acesso."); }
        finally { setBusy(false); }
      }}><p className="text-sm text-muted-foreground">A consulta é pública. Somente a importação exige acesso administrativo.</p><label className="text-sm">CPF<Input className="mt-1" inputMode="numeric" autoComplete="username" value={cpf} maxLength={14} onChange={(e) => setCpf(e.target.value)} required /></label><label className="text-sm">Senha<Input className="mt-1" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label><Button type="submit" disabled={busy}>Acessar importação</Button>{feedback && <p role="alert" className="text-sm text-destructive">{feedback}</p>}</form>}
    </Panel>
    <p className="mt-5 text-sm text-muted-foreground">Após conferir os arquivos importados, execute a pesquisa em <Link to="/backtest" className="text-primary underline">Teste Histórico</Link>, escolhendo o universo US. Nenhuma decisão ao vivo da B3 é alterada.</p>
  </AppShell>;
}
