// Consulta de operação: análogos históricos, contexto, risco e veredito calibrado fora da amostra (DESIGN.md pré-declarado).
// Só leitura. Não interfere no Engine 1.0/2.0, setups, sinais ou carteiras.
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { AppShell, PageHeader, Panel, Stat } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { runConsultaFn } from "@/lib/consulta.functions";
import type { Direction, MaxLoss, StatsRow } from "@/lib/consulta/consulta";
import type { ConsultaResult } from "@/lib/consulta/consulta.server";
import { CONSULTA_SYMBOLS } from "@/lib/consulta/features";

export const Route = createFileRoute("/_authenticated/consulta")({
  head: () => ({ meta: [
    { title: "Consulta de operação — Quant Terminal" },
    { name: "description", content: "Situações parecidas no histórico, risco e veredito calibrado fora da amostra para uma operação." },
    { property: "og:title", content: "Consulta de operação — Quant Terminal" },
    { property: "og:description", content: "Situações parecidas no histórico, risco e veredito calibrado fora da amostra para uma operação." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: Consulta,
});

const nf = (v: number | null | undefined, d = 2) => (v == null || !Number.isFinite(v) ? "—" : v.toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d }));
const pc = (v: number | null | undefined, d = 2) => (v == null || !Number.isFinite(v) ? "—" : `${nf(v * 100, d)}%`);
const tone = (v: number | null | undefined) => (v == null ? "" : v > 0 ? "text-success" : v < 0 ? "text-destructive" : "");
const tableClass = "w-full text-sm [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_th]:font-medium [&_th]:text-muted-foreground [&_td]:px-3 [&_td]:py-2 [&_td]:align-top [&_tr]:border-b [&_tr]:border-border";
const BUCKET: Record<string, string> = { a_favor: "A favor", neutro: "Neutro", contra: "Contra", incondicional: "Todas (incondicional)" };
const STATUS: Record<string, { label: string; cls: string }> = {
  comprovado_ambos: { label: "Comprovado (retorno e risco)", cls: "text-success" },
  comprovado_retorno: { label: "Comprovado (retorno)", cls: "text-success" },
  comprovado_risco: { label: "Comprovado como alerta de risco", cls: "text-warning" },
  sem_poder: { label: "Sem poder preditivo comprovado", cls: "text-muted-foreground" },
};
const CELL_LABEL = (c: string | null | undefined) => {
  if (!c) return "—";
  const [r, s, v] = c.split("|");
  return `Tendência de ${r} (vs. SMA200) · RSI ${s} · volatilidade ${v === "media" ? "média" : v}`;
};

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block min-w-36"><span className="mb-1 block text-xs text-muted-foreground">{label}</span>{children}</label>;
}

function AnalogTable({ rows }: { rows: { label: string; r: StatsRow | null }[] }) {
  return <div className="overflow-x-auto"><table className={`${tableClass} min-w-[1000px]`}><thead><tr>{["Conjunto", "N obs.", "N efetivo", "% favorável (líq.)", "Média líq.", "IC95 da média", "Mediana líq.", "10% piores (p10)", "Pior", "MAE mediana", "MAE 10% piores", "Stop 2×ATR atingido", "Período"].map((h) => <th key={h}>{h}</th>)}</tr></thead>
    <tbody>{rows.map(({ label, r }) => <tr key={label}><td className="whitespace-nowrap font-medium">{label}</td>
      {r && r.n > 1 ? <>
        <td>{nf(r.n, 0)}</td><td>{nf(r.n_eff, 0)}</td><td>{pc(r.pct_fav, 1)}</td><td className={tone(r.mean_net)}>{pc(r.mean_net)}</td>
        <td className="whitespace-nowrap">[{pc(r.ci_lo)}; {pc(r.ci_hi)}]</td><td className={tone(r.median_net)}>{pc(r.median_net)}</td><td className={tone(r.p10_net)}>{pc(r.p10_net)}</td>
        <td className={tone(r.worst_net)}>{pc(r.worst_net)}</td><td>{pc(r.mae_median)}</td><td>{pc(r.mae_p90)}</td><td>{pc(r.stop_rate, 1)}</td><td className="whitespace-nowrap text-xs">{r.first_date} → {r.last_date}</td>
      </> : <td colSpan={12} className="text-muted-foreground">Nenhuma situação parecida no histórico.</td>}
    </tr>)}</tbody></table></div>;
}

function CalibrationOverview() {
  const q = useQuery({
    queryKey: ["consulta-calibration"], staleTime: 300_000,
    queryFn: async () => {
      const run = await supabase.from("consulta_runs").select("run_id, data_through, design_sha256").order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (run.error) throw new Error(run.error.message);
      if (!run.data) return null;
      const [p, c] = await Promise.all([
        supabase.from("consulta_power").select("*").eq("run_id", run.data.run_id).order("market").order("horizon").order("direction"),
        supabase.from("consulta_calibration").select("*").eq("run_id", run.data.run_id),
      ]);
      if (p.error || c.error) throw new Error((p.error ?? c.error)!.message);
      return { run: run.data, power: (p.data ?? []) as Record<string, unknown>[], cal: (c.data ?? []) as Record<string, unknown>[] };
    },
  });
  const x = (v: unknown) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));
  return <Panel title="Onde o veredito funciona (walk-forward fora da amostra)">
    <p className="mb-3 text-xs text-muted-foreground">Para cada pregão do histórico, o veredito foi calculado só com situações parecidas cuja saída já tinha ocorrido (janela expansiva, embargo = horizonte), e comparado com o resultado real, já com custo. Retorno: média de "a favor" − média do resto. Risco: p10 do resto − p10 de "contra" (positivo = "contra" evitou a pior cauda). p unicaudal por bootstrap em blocos de 6 meses, Holm em 24 testes; exige N efetivo ≥ 30 e efeito positivo nas duas metades do período.</p>
    {q.isLoading && <p className="text-sm text-muted-foreground">Carregando…</p>}
    {q.isError && <p className="text-sm text-warning">Não foi possível ler a calibração.</p>}
    {q.data && <div className="overflow-x-auto"><table className={`${tableClass} min-w-[1100px]`}><thead><tr>{["Mercado", "Horizonte", "Direção", "Status", "Retorno: dif. (p Holm)", "Risco: dif. p10 (p Holm)", "Contra: média / p10 / MAE med.", "Todas: média / p10 / MAE med.", "A favor: média / p10 / MAE med.", "Período"].map((h) => <th key={h}>{h}</th>)}</tr></thead>
      <tbody>{q.data.power.map((p) => {
        const b = (k: string) => q.data!.cal.find((c) => c["market"] === p["market"] && c["horizon"] === p["horizon"] && c["direction"] === p["direction"] && c["bucket"] === k);
        const trio = (r: Record<string, unknown> | undefined) => r && Number(r["n"]) > 0 ? `${pc(x(r["mean_net"]))} / ${pc(x(r["p10_net"]))} / ${pc(x(r["mae_median"]))} (N ${nf(x(r["n"]), 0)})` : "sem casos";
        const st = STATUS[String(p["status"])] ?? STATUS["sem_poder"]!;
        return <tr key={String(p["id"])}><td>{String(p["market"])}</td><td>{String(p["horizon"])} pregões</td><td>{String(p["direction"])}</td><td className={`whitespace-nowrap ${st.cls}`}>{st.label}</td>
          <td className="whitespace-nowrap">{pc(x(p["d1"]))} ({nf(x(p["p1_holm"]), 3)})</td><td className="whitespace-nowrap">{pc(x(p["d2"]))} ({nf(x(p["p2_holm"]), 3)})</td>
          <td className="whitespace-nowrap text-xs">{trio(b("contra"))}</td><td className="whitespace-nowrap text-xs">{trio(b("incondicional"))}</td><td className="whitespace-nowrap text-xs">{trio(b("a_favor"))}</td>
          <td className="whitespace-nowrap text-xs">{String(p["period_start"])} → {String(p["period_end"])}</td></tr>;
      })}</tbody></table>
      <p className="mt-2 text-xs text-muted-foreground">Dados até {String(q.data.run.data_through)} · desenho pré-declarado sha256 {String(q.data.run.design_sha256).slice(0, 12)}…</p></div>}
  </Panel>;
}

function Consulta() {
  const [symbol, setSymbol] = useState("PETR4");
  const [direction, setDirection] = useState<Direction>("compra");
  const [horizon, setHorizon] = useState("10");
  const [lossKind, setLossKind] = useState<"none" | "valor" | "pct">("none");
  const [amount, setAmount] = useState(""), [pct, setPct] = useState(""), [capital, setCapital] = useState("");
  const m = useMutation({ mutationFn: (data: { symbol: string; direction: Direction; horizon: number; maxLoss: MaxLoss }) => runConsultaFn({ data }) });
  const parse = (s: string) => Number(s.replace(/\./g, "").replace(",", "."));
  const submit = () => {
    const maxLoss: MaxLoss = lossKind === "valor" ? { kind: "valor", amount: parse(amount) } : lossKind === "pct" ? { kind: "pct", pct: parse(pct), capital: parse(capital) } : null;
    m.mutate({ symbol, direction, horizon: Number(horizon), maxLoss });
  };
  const r = m.data as ConsultaResult | undefined;
  const cur = r?.market === "US" ? "US$" : "R$";
  return <AppShell>
    <PageHeader title="Consulta de operação" subtitle="O que o histórico diz sobre uma operação parecida com a sua, hoje" />
    <div role="note" className="mb-6 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">Estatística histórica de situações parecidas, não é garantia nem recomendação de investimento. O passado pode não se repetir; o sistema não conhece seu prazo, impostos nem sua tolerância a risco.</div>
    <Panel title="Operação">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Ativo"><Select value={symbol} onValueChange={setSymbol}><SelectTrigger aria-label="Ativo"><SelectValue /></SelectTrigger><SelectContent>{[...CONSULTA_SYMBOLS.B3, ...CONSULTA_SYMBOLS.US].map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent></Select></Field>
        <Field label="Direção"><Select value={direction} onValueChange={(v) => setDirection(v as Direction)}><SelectTrigger aria-label="Direção"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="compra">Compra</SelectItem><SelectItem value="venda">Venda (vendido)</SelectItem></SelectContent></Select></Field>
        <Field label="Horizonte"><Select value={horizon} onValueChange={setHorizon}><SelectTrigger aria-label="Horizonte"><SelectValue /></SelectTrigger><SelectContent>{["5", "10", "20"].map((h) => <SelectItem key={h} value={h}>{h} pregões</SelectItem>)}</SelectContent></Select></Field>
        <Field label="Perda máxima"><Select value={lossKind} onValueChange={(v) => setLossKind(v as "none" | "valor" | "pct")}><SelectTrigger aria-label="Perda máxima"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">Não informar</SelectItem><SelectItem value="valor">Valor</SelectItem><SelectItem value="pct">% do capital</SelectItem></SelectContent></Select></Field>
        {lossKind === "valor" && <Field label="Valor (moeda do ativo)"><Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="500" /></Field>}
        {lossKind === "pct" && <><Field label="% do capital"><Input inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value)} placeholder="1" /></Field><Field label="Capital"><Input inputMode="decimal" value={capital} onChange={(e) => setCapital(e.target.value)} placeholder="50000" /></Field></>}
        <Button onClick={submit} disabled={m.isPending}>{m.isPending ? "Consultando…" : "Consultar"}</Button>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">Premissas fixas: decisão no fechamento do último pregão final, entrada na abertura seguinte, saída no fechamento do último pregão do horizonte. Venda = venda a descoberto, sem custo de aluguel. Custo round-trip medido (B3: 0,05% + spread medido no COTAHIST; EUA: 0,01% + spread medido).</p>
      {m.isError && <p role="status" className="mt-3 text-sm text-warning">{(m.error as Error).message}</p>}
    </Panel>

    {r && <>
      {r.dq.length > 0 && <div role="status" className="mt-6 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm"><p className="font-medium">Qualidade de dado</p><ul className="mt-1 list-disc pl-5">{r.dq.map((d) => <li key={d}>{d}</li>)}</ul></div>}
      <div className="mt-6 grid gap-4 sm:grid-cols-4">
        <Stat label="Veredito" value={r.verdict?.label ?? "—"} tone={r.verdict?.key === "contra" ? "text-destructive" : r.verdict?.key === "a_favor" ? "text-success" : "text-muted-foreground"} {...(r.analogs.market?.confidence != null ? { hint: r.analogs.market.confidence } : {})} />
        <Stat label="% favorável (situações parecidas)" value={pc(r.analogs.market?.pct_fav, 1)} hint={`Todas as datas: ${pc(r.analogs.baselineMarket?.pct_fav, 1)}`} />
        <Stat label="10% piores resultados" value={pc(r.analogs.market?.p10_net)} tone={tone(r.analogs.market?.p10_net)} hint={`Todas as datas: ${pc(r.analogs.baselineMarket?.p10_net)}`} />
        <Stat label="Stop 2×ATR atingido no prazo" value={pc(r.analogs.market?.stop_rate, 1)} hint={`Todas as datas: ${pc(r.analogs.baselineMarket?.stop_rate, 1)}`} />
      </div>
      {r.verdict && <p className="mt-3 text-sm text-muted-foreground">{r.verdict.explanation} {r.power ? <>Calibração desta combinação ({r.market} · {r.input.horizon} pregões · {r.input.direction}): <span className={STATUS[r.power.status ?? "sem_poder"]?.cls}>{STATUS[r.power.status ?? "sem_poder"]?.label}</span>.</> : null}</p>}

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Panel title="Estado atual">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
            <div><dt className="text-xs text-muted-foreground">Último pregão final</dt><dd>{r.asOf?.date ?? "—"} · {cur} {nf(r.asOf?.close)}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Situação (célula)</dt><dd>{CELL_LABEL(r.state?.cell)}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Regime (SMA200)</dt><dd>{r.state ? `${r.state.regime === "alta" ? "Acima" : "Abaixo"} da média de 200 dias (${cur} ${nf(r.state.sma200)})` : "—"}</dd></div>
            <div><dt className="text-xs text-muted-foreground">RSI(14)</dt><dd>{nf(r.state?.rsi, 1)}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Volatilidade 20d (percentil 3 anos)</dt><dd>{pc(r.state?.volPct, 0)}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Retorno 20 pregões / distância à SMA50</dt><dd>{pc(r.state?.ret20)} / {r.state && r.asOf ? pc(r.asOf.close / r.state.sma50 - 1) : "—"}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Custo round-trip</dt><dd>{nf(r.context.costBps, 1)} bps · {pc(r.context.costShareOfMove, 0)} do movimento típico em {r.input.horizon} pregões ({pc(r.context.typicalMove)})</dd></div>
            <div><dt className="text-xs text-muted-foreground">Eventos no horizonte</dt><dd>{r.context.events.total === 0 ? "Sem calendário de eventos cadastrado (economic_events vazia): eventos não verificados." : r.context.events.upcoming.length ? r.context.events.upcoming.map((e) => `${e.scheduled_at.slice(0, 10)} ${e.country} ${e.title}`).join(" · ") : "Nenhum evento cadastrado no horizonte."}</dd></div>
          </dl>
        </Panel>
        <Panel title="Risco e tamanho da posição">
          {r.risk ? <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
            <div><dt className="text-xs text-muted-foreground">Referência de entrada</dt><dd>{cur} {nf(r.risk.entryRef)}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Stop sugerido (2×ATR14)</dt><dd>{cur} {nf(r.risk.stopPrice)} ({pc(r.risk.stopDistancePct)} de distância)</dd></div>
            <div><dt className="text-xs text-muted-foreground">Perda máxima informada</dt><dd>{r.risk.maxLoss == null ? "Não informada" : `${cur} ${nf(r.risk.maxLoss)}`}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Quantidade máxima</dt><dd>{r.risk.quantity == null ? "—" : `${nf(r.risk.quantity, 0)} ${r.market === "B3" ? "ações (fracionário se < 100)" : "cotas"} · ${cur} ${nf(r.risk.notional)}`}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Perda se o stop for executado</dt><dd>{r.risk.lossAtStop == null ? "—" : `${cur} ${nf(r.risk.lossAtStop)} (inclui custo)`}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Prob. histórica de tocar o stop no prazo</dt><dd>{pc(r.analogs.market?.stop_rate, 1)} (só {r.input.symbol}: {pc(r.analogs.asset?.stop_rate, 1)})</dd></div>
            <p className="col-span-2 text-xs text-muted-foreground">Gaps podem executar o stop pior que o previsto: nas situações parecidas, a excursão contra dos 10% piores casos foi {pc(r.analogs.market?.mae_p90)}, contra {pc(-r.risk.stopDistancePct)} do stop.</p>
          </dl> : <p className="text-sm text-muted-foreground">Sem dados suficientes.</p>}
        </Panel>
      </div>

      <div className="mt-6"><Panel title={`Situações parecidas no histórico · ${r.input.direction} · ${r.input.horizon} pregões`}>
        <p className="mb-3 text-xs text-muted-foreground">Mesma célula (regime × RSI × volatilidade), resultado líquido do custo atual de {r.input.symbol}. N efetivo conta datas sem sobreposição (dias com vários ativos contam 1). MAE = pior excursão contra durante a posição. Histórico até {r.run.dataThrough}.</p>
        <AnalogTable rows={[{ label: `Mercado ${r.market} (base do veredito)`, r: r.analogs.market }, { label: `Só ${r.input.symbol}`, r: r.analogs.asset }, { label: `Todas as datas · mercado ${r.market}`, r: r.analogs.baselineMarket }, { label: `Todas as datas · ${r.input.symbol}`, r: r.analogs.baselineAsset }]} />
      </Panel></div>

      <div className="mt-6"><Panel title="Calibração desta combinação (fora da amostra)">
        {r.power?.status === "sem_poder" && <p className="mb-3 text-sm text-muted-foreground">Sem poder preditivo comprovado: nesta combinação, seguir o veredito não melhorou o resultado nem evitou perdas piores no walk-forward. Os números acima são só descritivos.</p>}
        <div className="overflow-x-auto"><table className={`${tableClass} min-w-[800px]`}><thead><tr>{["Veredito no passado", "N obs.", "N efetivo", "Média líq.", "% favorável", "MAE mediana", "MAE 10% piores", "p10 líq.", "Pior", "Stop atingido"].map((h) => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>{["a_favor", "neutro", "contra", "incondicional"].map((b) => { const c = r.calibration.find((x) => x.bucket === b); return <tr key={b}><td>{BUCKET[b]}</td>{c && (c.n ?? 0) > 0 ? <><td>{nf(c.n, 0)}</td><td>{nf(c.n_eff, 0)}</td><td className={tone(c.mean_net)}>{pc(c.mean_net)}</td><td>{pc(c.pct_fav, 1)}</td><td>{pc(c.mae_median)}</td><td>{pc(c.mae_p90)}</td><td className={tone(c.p10_net)}>{pc(c.p10_net)}</td><td className={tone(c.worst_net)}>{pc(c.worst_net)}</td><td>{pc(c.stop_rate, 1)}</td></> : <td colSpan={9} className="text-muted-foreground">Sem casos.</td>}</tr>; })}</tbody></table></div>
      </Panel></div>
    </>}
    <div className="mt-6"><CalibrationOverview /></div>
  </AppShell>;
}
