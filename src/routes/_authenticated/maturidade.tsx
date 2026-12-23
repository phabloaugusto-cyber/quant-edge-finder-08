import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { AppShell, PageHeader, Panel, Stat } from "@/components/app-shell";
import { MaturityBadge } from "@/components/maturity-badge";
import { ResearchForwardPanel } from "@/components/research-forward-panel";
import { ResearchMonthlyPanel } from "@/components/research-monthly-panel";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { isProminent, sortMaturity, STAGE_META, summarizeEngine2 } from "@/lib/maturity/stage";
import { TIER_META, tierKey, type UsageTier } from "@/lib/maturity/tier";
import { fmtDateTime } from "@/lib/quant";

type Maturity = Database["public"]["Views"]["v_setup_maturity_latest"]["Row"];
type Quality = Database["public"]["Views"]["v_data_quality_latest"]["Row"];
type E2 = Database["public"]["Tables"]["engine2_signal_results"]["Row"];
type Tier = Database["public"]["Views"]["v_setup_usage_tier_latest"]["Row"];
type Holdout = Database["public"]["Tables"]["setup_holdout_results"]["Row"];
type ReadResult<T> = { rows: T[]; failed: boolean };
async function readPages<T>(getPage: (offset: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<ReadResult<T>> {
  const rows: T[] = [];
  try {
    for (let offset = 0; ; offset += 500) {
      const { data, error } = await getPage(offset);
      if (error) return { rows: [], failed: true };
      rows.push(...(data ?? []));
      if ((data?.length ?? 0) < 500) return { rows, failed: false };
    }
  } catch { return { rows: [], failed: true }; }
}
const options = queryOptions({
  queryKey: ["maturity-page"], staleTime: 30_000, refetchInterval: 60_000,
  queryFn: async () => {
    const [maturity, engine2, quality, tiers, holdout] = await Promise.all([
      readPages<Maturity>((o) => supabase.from("v_setup_maturity_latest").select("*").order("id").range(o, o + 499)),
      readPages<E2>((o) => supabase.from("engine2_signal_results").select("*").order("id").range(o, o + 499)),
      readPages<Quality>((o) => supabase.from("v_data_quality_latest").select("*").order("id").range(o, o + 499)),
      readPages<Tier>((o) => supabase.from("v_setup_usage_tier_latest").select("*").order("id").range(o, o + 499)),
      readPages<Holdout>((o) => supabase.from("setup_holdout_results").select("*").eq("method_version", "holdout-2").order("id").range(o, o + 499)),
    ]);
    return { maturity, engine2, quality, tiers, holdout };
  },
});
export const Route = createFileRoute("/_authenticated/maturidade")({
  head: () => ({ meta: [
    { title: "Maturidade dos setups — Quant Terminal" },
    { name: "description", content: "Maturidade estatística dos setups, comparação dos Engines 1.0 e 2.0 e qualidade dos dados armazenados." },
    { property: "og:title", content: "Maturidade dos setups — Quant Terminal" },
    { property: "og:description", content: "Resultados históricos e prospectivos, estágios de pesquisa e alertas de qualidade de dados." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" },
  ] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(options),
  component: Maturidade,
});
const number = (v: number | string | null | undefined) => v == null || !Number.isFinite(Number(v)) ? "—" : Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
const pct = (v: number | string | null | undefined) => v == null || !Number.isFinite(Number(v)) ? "—" : `${number(v)}%`;
const resultTone = (v: number | string | null) => v == null ? "text-muted-foreground" : Number(v) > 0 ? "text-success" : Number(v) < 0 ? "text-destructive" : "text-foreground";
const tableClass = "w-full text-sm [&_th]:px-3 [&_th]:py-3 [&_th]:text-left [&_th]:font-medium [&_th]:text-muted-foreground [&_td]:px-3 [&_td]:py-3 [&_td]:align-top [&_tr]:border-b [&_tr]:border-border";
function Filter({ label, value, onChange, items }: { label: string; value: string; onChange: (v: string) => void; items: { value: string; label: string }[] }) {
  return <div className="min-w-36"><span className="mb-1 block text-xs text-muted-foreground">{label}</span><Select value={value} onValueChange={onChange}><SelectTrigger aria-label={label}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Todos</SelectItem>{items.map((i) => <SelectItem key={i.value} value={i.value}>{i.label}</SelectItem>)}</SelectContent></Select></div>;
}
const TIER_TONE: Record<UsageTier, string> = {
  pleno: "border-success/40 bg-success/10 text-success",
  piloto: "border-success/40 bg-success/10 text-success",
  pre_piloto: "border-warning/40 bg-warning/10 text-warning",
  pesquisa: "border-border bg-muted text-muted-foreground",
};
function TierBadge({ tier }: { tier: Tier | undefined }) {
  const t = (tier?.usage_tier ?? "pesquisa") as UsageTier;
  const meta = TIER_META[t] ?? TIER_META.pesquisa;
  const label = t === "pre_piloto" ? `${meta.label} · ${tier?.fwd_progress ?? 0}/${tier?.fwd_required ?? 10}` : meta.label;
  return <span title={tier?.reason ?? "Faixa de uso ainda não calculada."} className={`inline-flex whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium ${TIER_TONE[t] ?? TIER_TONE.pesquisa}`}>{label}</span>;
}
function ReadNotice({ failed, empty }: { failed: boolean; empty: boolean }) {
  return failed ? <p role="status" className="py-5 text-sm text-warning">Não foi possível ler os dados desta seção.</p> : empty ? <p className="py-5 text-sm text-muted-foreground">Nenhum registro disponível.</p> : null;
}
function Maturidade() {
  const { data } = useSuspenseQuery(options);
  const [all, setAll] = useState(false);
  const [market, setMarket] = useState("all"), [tf, setTf] = useState("all"), [engine, setEngine] = useState("all"), [stage, setStage] = useState("all");
  const tierBy = new Map(data.tiers.rows.map((t) => [tierKey(t.setup_id, t.engine_version, t.market, t.timeframe), t] as const));
  const tierOf = (r: { setup_id: string | null; engine_version: string | null; market: string | null; timeframe: string | null }) => tierBy.get(tierKey(r.setup_id, r.engine_version, r.market, r.timeframe));
  const usable = (t: Tier | undefined) => !!t && t.usage_tier !== "pesquisa";
  const rows = sortMaturity(data.maturity.rows.map((r) => ({ ...r, stage: r.stage ?? "", market: r.market ?? "", timeframe: r.timeframe ?? "", n_hist: r.n_hist == null ? null : Number(r.n_hist) })));
  const filtered = rows.filter((r) => (all || isProminent(r.stage) || usable(tierOf(r))) && (market === "all" || market === r.market) && (tf === "all" || tf === r.timeframe) && (engine === "all" || engine === r.engine_version) && (stage === "all" || stage === r.stage));
  const meta = [...rows].sort((a, b) => (b.computed_at ?? "").localeCompare(a.computed_at ?? ""))[0];
  const summaries = summarizeEngine2(data.engine2.rows);
  const qualities = data.quality.rows;
  const important = qualities.filter((r) => r.severity === "critical" || r.severity === "warn").sort((a, b) => (a.severity === "critical" ? 0 : 1) - (b.severity === "critical" ? 0 : 1));
  const info = qualities.filter((r) => r.severity === "info");
  const choices = (values: (string | null)[]) => [...new Set(values.filter((v): v is string => !!v))].sort().map((v) => ({ value: v, label: v }));
  return <AppShell>
    <PageHeader title="Maturidade" subtitle="Setups · resultados líquidos históricos e prospectivos" />
    <div className="mb-6 flex flex-wrap gap-x-6 gap-y-2 border-y border-border py-3 text-xs text-muted-foreground">
      <span>Data de referência: {meta?.as_of_date ?? "—"}</span><span>Calculado: {meta?.computed_at ? fmtDateTime(meta.computed_at) : "—"}</span><span>Origem: {meta?.trigger ?? "—"}</span>
    </div>
    <div className="mb-6 grid gap-4 sm:grid-cols-4"><Stat label="Em destaque" value={String(rows.filter((r) => isProminent(r.stage)).length)} tone="text-success" /><Stat label="Piloto / pré-piloto" value={`${data.tiers.rows.filter((t) => t.usage_tier === "piloto" || t.usage_tier === "pleno").length} / ${data.tiers.rows.filter((t) => t.usage_tier === "pre_piloto").length}`} tone="text-warning" /><Stat label="Em pesquisa" value={String(rows.filter((r) => !isProminent(r.stage)).length)} /><Stat label="Decisões comparadas" value={String(data.engine2.rows.length)} /></div>
    <Panel title="Maturidade dos setups" action={<div className="flex items-center gap-2 text-xs"><span>{all ? "Todas" : "Destaque"}</span><Switch aria-label="Todas" checked={all} onCheckedChange={setAll} /></div>}>
      <div className="mb-4 flex flex-wrap gap-3">
        <Filter label="Mercado" value={market} onChange={setMarket} items={choices(rows.map((r) => r.market))} />
        <Filter label="Timeframe" value={tf} onChange={setTf} items={choices(rows.map((r) => r.timeframe))} />
        <Filter label="Engine" value={engine} onChange={setEngine} items={choices(rows.map((r) => r.engine_version))} />
        <Filter label="Estágio" value={stage} onChange={setStage} items={Object.entries(STAGE_META).map(([value, m]) => ({ value, label: m.label }))} />
      </div>
      <ReadNotice failed={data.maturity.failed} empty={!rows.length} />
      {!data.maturity.failed && rows.length > 0 && !filtered.length && <p className="py-5 text-sm text-muted-foreground">Nenhum setup nos filtros selecionados.</p>}
      {filtered.length > 0 && <div className="overflow-x-auto"><table aria-label="Maturidade dos setups" className={`${tableClass} min-w-[2100px]`}><thead><tr>{["Setup", "Engine", "Mercado", "TF", "Uso", "Maturidade", "N hist.", "Média líquida hist.", "IC95 [lo; hi]", "Média stress", "Janelas pos./válidas", "N prospectivo", "Média líquida prospectiva", "dq_flags", "Motivo do uso", "Motivo", "Testes múltiplos"].map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{filtered.map((r, i) => <tr key={r.id ?? i}>
        <td className="font-mono font-semibold">{r.setup_code ?? "—"}</td><td>{r.engine_version}</td><td>{r.market}</td><td>{r.timeframe}</td><td><TierBadge tier={tierOf(r)} /></td><td><MaturityBadge stage={r.stage} reason={r.reason} /></td><td>{number(r.n_hist)}</td>
        <td className={resultTone(r.hist_net_mean_pct)}>{pct(r.hist_net_mean_pct)}</td><td className="whitespace-nowrap">[{pct(r.hist_net_ci_lo_pct)}; {pct(r.hist_net_ci_hi_pct)}]</td><td className={resultTone(r.hist_stress_mean_pct)}>{pct(r.hist_stress_mean_pct)}</td>
        <td>{number(r.wf_windows_pos)}/{number(r.wf_windows_valid)} · {pct(r.wf_pct_windows_pos)}</td><td>{number(r.n_fwd)}</td><td className={resultTone(r.fwd_net_mean_pct)}>{pct(r.fwd_net_mean_pct)}</td><td className="max-w-60 break-words">{r.dq_flags?.join(", ") || "—"}</td><td className="min-w-64 max-w-80 break-words">{tierOf(r)?.reason ?? "Faixa de uso ainda não calculada."}</td><td className="min-w-64 max-w-80 break-words">{r.reason ?? "—"}</td><td className="min-w-64 max-w-80 break-words">{r.multiple_testing_note ?? "—"}</td>
      </tr>)}</tbody></table></div>}
    </Panel>
    <div className="mt-6"><Panel title="Hold-out (histórico diário nunca visto no sistema)">
      <p className="mb-3 text-xs text-muted-foreground">Sinais diários do Engine 1.0 antes da 1ª barra que já existiu no sistema (B3: 2024-09-02; EUA: 2022-09-30), após aquecimento de 900 barras. Custos B3 (premissa cost-b3-2): base = 0,05% + mediana anual do spread de fechamento do ativo (COTAHIST oficial da B3); estresse = 0,10% + p90 anual. EUA: custos inalterados. p unilateral da média líquida &gt; 0 com correção de Holm nas {data.holdout.rows[0]?.cells_tested ?? "—"} células. Piloto exige Holm &lt; 0,05, IC95 inferior sob estresse &gt; 0, as duas metades positivas e forward consistente (N ≥ 10).</p>
      <ReadNotice failed={data.holdout.failed} empty={!data.holdout.rows.length} />
      {data.holdout.rows.length > 0 && <div className="overflow-x-auto"><table aria-label="Hold-out" className={`${tableClass} min-w-[1200px]`}><thead><tr>{["Setup", "Mercado", "Período", "N", "Média base", "IC95 base", "p", "p Holm", "Média estresse", "IC95 estresse", "Janelas pos./válidas", "1ª / 2ª metade", "Compra / venda"].map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{[...data.holdout.rows].sort((a, b) => (a.market + a.setup_code).localeCompare(b.market + b.setup_code)).map((h) => <tr key={h.id}>
        <td className="font-mono font-semibold">{h.setup_code}</td><td>{h.market} {h.timeframe}</td><td className="whitespace-nowrap">{h.range_start} → {h.cutoff_date}</td><td>{number(h.n)}</td>
        <td className={resultTone(h.base_mean_pct)}>{pct(h.base_mean_pct)}</td><td className="whitespace-nowrap">[{pct(h.base_ci_lo_pct)}; {pct(h.base_ci_hi_pct)}]</td><td>{number(h.p_one_sided_base)}</td><td className={Number(h.holm_p_base) < 0.05 ? "text-success" : ""}>{number(h.holm_p_base)}</td>
        <td className={resultTone(h.stress_mean_pct)}>{pct(h.stress_mean_pct)}</td><td className="whitespace-nowrap">[{pct(h.stress_ci_lo_pct)}; {pct(h.stress_ci_hi_pct)}]</td><td>{number(h.windows_pos)}/{number(h.windows_valid)}</td>
        <td className="whitespace-nowrap">{pct(h.h1_mean_pct)} ({number(h.h1_n)}) / {pct(h.h2_mean_pct)} ({number(h.h2_n)})</td><td className="whitespace-nowrap">{pct(h.long_mean_pct)} ({number(h.long_n)}) / {pct(h.short_mean_pct)} ({number(h.short_n)})</td>
      </tr>)}</tbody></table></div>}
    </Panel></div>
    <div className="mt-6"><ResearchForwardPanel /></div>
    <div className="mt-6"><ResearchMonthlyPanel /></div>
    <div className="mt-6"><Panel title="Engine 1.0 × 2.0 (Shadow)">
      <ReadNotice failed={data.engine2.failed} empty={!summaries.length} />
      {summaries.map((s) => <section key={`${s.market}|${s.mode}`} className="border-t border-border py-4 first:border-t-0">
        <h3 className="mb-3 font-semibold">{s.market} · {s.mode}</h3>
        <dl className="mb-3 flex flex-wrap gap-x-6 gap-y-2 text-sm"><div><dt className="text-xs text-muted-foreground">Decisões</dt><dd>{s.decisions}</dd></div><div><dt className="text-xs text-muted-foreground">Permitidas / bloqueadas</dt><dd>{s.allowed} / {s.blocked}</dd></div><div><dt className="text-xs text-muted-foreground">Concordância</dt><dd>{pct(s.agreementPct)}</dd></div><div><dt className="text-xs text-muted-foreground">Abertas / excluídas</dt><dd>{s.open} / {s.excluded}</dd></div></dl>
        <p className="mb-3 break-words text-xs text-muted-foreground">Bloqueadas por motivo: {Object.entries(s.blockedBy).map(([k, n]) => `${k}: ${n}`).join(" · ") || "Nenhuma"}</p>
        <div className="overflow-x-auto"><table className={`${tableClass} min-w-[480px]`}><thead><tr><th>Modelo</th><th>N com resultado</th><th>Média líquida</th><th>Acerto</th></tr></thead><tbody>{[{ label: "Engine 1.0", agg: s.e1 }, { label: "Engine 2.0", agg: s.e2 }, { label: "O que o 2.0 evitou", agg: s.avoidedByE2 }].map(({ label, agg }) => <tr key={label}><td>{label}</td><td>{agg.n}</td><td className={resultTone(agg.meanPct)}>{pct(agg.meanPct)}</td><td>{pct(agg.winRatePct)}</td></tr>)}</tbody></table></div>
      </section>)}
    </Panel></div>
    <section className="mt-6"><h2 className="mb-4 text-lg font-semibold">Qualidade de dado</h2>
      <div className="mb-4 grid gap-4 sm:grid-cols-3">{[{ severity: "critical", label: "Críticos", tone: "text-destructive" }, { severity: "warn", label: "Avisos", tone: "text-warning" }, { severity: "info", label: "Informativos", tone: "text-muted-foreground" }].map((s) => <Stat key={s.severity} label={s.label} value={String(qualities.filter((r) => r.severity === s.severity).length)} tone={s.tone} />)}</div>
      <Panel title="Alertas de qualidade"><ReadNotice failed={data.quality.failed} empty={!qualities.length} />{!data.quality.failed && qualities.length > 0 && !important.length && <p className="py-3 text-sm text-muted-foreground">Nenhum alerta crítico ou aviso.</p>}{important.length > 0 && <QualityTable rows={important} />}
        <details className="mt-4 border-t border-border pt-3"><summary className="cursor-pointer text-sm text-muted-foreground">Informativos ({info.length})</summary>{info.length ? <QualityTable rows={info} /> : <p className="py-3 text-sm text-muted-foreground">Nenhum registro informativo.</p>}</details>
      </Panel>
    </section>
  </AppShell>;
}
function QualityTable({ rows }: { rows: Quality[] }) {
  return <div className="overflow-x-auto"><table aria-label="Qualidade de dado" className={`${tableClass} min-w-[700px]`}><thead><tr>{["Severidade", "Ativo", "Timeframe", "check_code", "N afetados", "Mensagem"].map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={r.id ?? i}><td className={r.severity === "critical" ? "text-destructive" : r.severity === "warn" ? "text-warning" : "text-muted-foreground"}>{r.severity}</td><td>{r.symbol ?? "—"}</td><td>{r.timeframe ?? "—"}</td><td>{r.check_code}</td><td>{number(r.n_affected)}</td><td className="min-w-64 max-w-xl break-words">{r.message}</td></tr>)}</tbody></table></div>;
}
