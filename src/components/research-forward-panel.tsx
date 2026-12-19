// Painel dos setups de pesquisa PRÉ-REGISTRADOS com registro forward próprio (NS3 e L2_03_BB2, EUA 1d).
// Só leitura de research_setups e v_research_forward_episodes. Não interfere no resto da tela Maturidade.
import { useQuery } from "@tanstack/react-query";
import { Panel } from "@/components/app-shell";
import { supabase } from "@/integrations/supabase/client";
import { ns3Clusters, ns3ForwardStatus, NS3_CODE } from "@/lib/research-setups/ns3";
import { L2_BB2_CODE, l2Bb2ForwardStatus } from "@/lib/research-setups/l2-bb2";
import { fmtDateTime } from "@/lib/quant";

type Setup = { code: string; name: string; market: string; timeframe: string; usage_tier: string; fwd_required: number; forward_from: string; prereg_sha256: string; rules: { universe?: unknown } | null; holdout: Record<string, unknown> };
type Episode = { setup_code: string | null; symbol: string | null; signal_ts: string | null; entry_ts: string | null; exit_ts: string | null; exit_reason: string | null; bars_held: number | null; net_base_pct: number | string | null; net_stress_pct: number | string | null; status: string | null; overlaps_other_symbol: boolean | null };

const n = (v: unknown) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));
const fmt = (v: unknown, d = 2) => (n(v) == null ? "—" : n(v)!.toLocaleString("pt-BR", { maximumFractionDigits: d }));
const pct = (v: unknown) => (n(v) == null ? "—" : `${fmt(v)}%`);
const tone = (v: unknown) => (n(v) == null ? "text-muted-foreground" : n(v)! > 0 ? "text-success" : n(v)! < 0 ? "text-destructive" : "");
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const tableClass = "w-full text-sm [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_th]:font-medium [&_th]:text-muted-foreground [&_td]:px-3 [&_td]:py-2 [&_td]:align-top [&_tr]:border-b [&_tr]:border-border";

export function ResearchForwardPanel() {
  const q = useQuery({
    queryKey: ["research-forward"], staleTime: 30_000, refetchInterval: 60_000,
    queryFn: async () => {
      const [s, e] = await Promise.all([
        supabase.from("research_setups").select("code, name, market, timeframe, usage_tier, fwd_required, forward_from, prereg_sha256, rules, holdout").order("code"),
        supabase.from("v_research_forward_episodes").select("*").order("signal_ts", { ascending: false }).limit(500),
      ]);
      if (s.error || e.error) throw new Error((s.error ?? e.error)!.message);
      return { setups: (s.data ?? []) as unknown as Setup[], episodes: (e.data ?? []) as unknown as Episode[] };
    },
  });
  return <Panel title="Setups pré-registrados · forward de pesquisa">
    <p className="mb-3 text-xs text-muted-foreground">Setups novos testados num hold-out pré-registrado (regras e parâmetros fixados antes de ver os dados), fora do Engine 1.0 e do Engine 2.0. Registro só com barras diárias finais (fechamento + 18h e 2 barras diárias mais novas gravadas, ou 5 dias se a série parar). Pré-piloto = não operar até 10 episódios forward fechados sem acionar a regra de parada.</p>
    {q.isLoading && <p className="py-3 text-sm text-muted-foreground">Carregando…</p>}
    {q.isError && <p role="status" className="py-3 text-sm text-warning">Não foi possível ler os dados desta seção.</p>}
    {q.data && !q.data.setups.length && <p className="py-3 text-sm text-muted-foreground">Nenhum setup pré-registrado.</p>}
    {q.data?.setups.map((s) => {
      const eps = q.data.episodes.filter((e) => e.setup_code === s.code);
      const closed = eps.filter((e) => e.status === "closed" && n(e.net_base_pct) != null);
      const nets = closed.map((e) => n(e.net_base_pct)!);
      const st = s.code === NS3_CODE ? ns3ForwardStatus(nets, Date.now(), Date.parse(s.forward_from)) : s.code === L2_BB2_CODE ? l2Bb2ForwardStatus(nets, Date.now(), Date.parse(s.forward_from)) : null;
      const withEntry = eps.filter((e) => e.entry_ts).map((e) => ({ entryTs: e.entry_ts!, exitTs: e.exit_ts }));
      const effN = ns3Clusters(withEntry.filter((e) => e.exitTs)).clusters.length;
      const h = s.holdout;
      const killed = st?.killed === true;
      const tierLabel = killed ? "Pesquisa (parada acionada)" : st?.tier === "avaliar_piloto" ? "Avaliar piloto" : `Pré-piloto · ${closed.length}/${s.fwd_required}`;
      const ci = Array.isArray(h["base_ci95_pct"]) ? (h["base_ci95_pct"] as unknown[]) : [];
      const exc = Array.isArray(h["excess_vs_bh_ci95_pct"]) ? (h["excess_vs_bh_ci95_pct"] as unknown[]) : [];
      const universe = Array.isArray(s.rules?.universe) ? s.rules.universe.filter((x): x is string => typeof x === "string").join(", ") : typeof s.rules?.universe === "string" ? s.rules.universe : "—";
      const holm = n(h["holm_family18"]) != null ? `Holm (18 testes) ${fmt(h["holm_family18"], 4)}` : n(h["holm_family8"]) != null ? `Holm (8 testes) ${fmt(h["holm_family8"], 4)}` : "Holm —";
      return <section key={s.code} className="border-t border-border py-4 first:border-t-0">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <h3 className="font-mono font-semibold">{s.code}</h3><span className="text-sm">{s.name} · {s.market} {s.timeframe}</span>
          <span className="text-xs text-muted-foreground">Ativos: {universe}</span>
          <span className={`inline-flex whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium ${killed ? "border-border bg-muted text-muted-foreground" : "border-warning/40 bg-warning/10 text-warning"}`}>{tierLabel}</span>
        </div>
        <dl className="mb-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-3 lg:grid-cols-6">
          <div><dt className="text-xs text-muted-foreground">Episódios reais fechados</dt><dd>{closed.length}/{s.fwd_required}</dd></div>
          <div><dt className="text-xs text-muted-foreground">N efetivo (sem sobreposição)</dt><dd>{effN}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Média líquida base / estresse</dt><dd><span className={tone(mean(nets))}>{pct(mean(nets))}</span> / <span className={tone(mean(closed.map((e) => n(e.net_stress_pct) ?? 0)))}>{pct(mean(closed.map((e) => n(e.net_stress_pct) ?? 0)))}</span></dd></div>
          <div><dt className="text-xs text-muted-foreground">Abertos / sinais pendentes</dt><dd>{eps.filter((e) => e.status === "open").length} / {eps.filter((e) => e.status === "signal").length}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Forward desde</dt><dd>{fmtDateTime(s.forward_from)}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Pré-registro (sha256)</dt><dd className="font-mono text-xs">{s.prereg_sha256.slice(0, 12)}…</dd></div>
        </dl>
        <p className="mb-2 text-xs text-muted-foreground">Teste histórico {String(h["range"] ?? "")}: N {fmt(h["n"], 0)} ({fmt(h["rate_per_year"], 1)}/ano) · média base {pct(h["base_mean_pct"])} [{pct(ci[0])}; {pct(ci[1])}] · estresse {pct(h["stress_mean_pct"])} (IC inf {pct(h["stress_ci95_lo_pct"])}) · metades {pct(h["h1_mean_pct"])} / {pct(h["h2_mean_pct"])} · janelas {fmt(h["wf_windows_positive"], 0)}/{fmt(h["wf_windows_valid"], 0)} · {holm} · excesso sobre comprar e segurar {pct(h["excess_vs_bh_mean_pct"])} [{pct(exc[0])}; {pct(exc[1])}]</p>
        <p className="mb-3 text-xs"><span className="text-muted-foreground">Regra de parada: </span>{st?.reason ?? "—"}</p>
        {eps.length > 0 && <div className="overflow-x-auto"><table aria-label={`Episódios forward ${s.code}`} className={`${tableClass} min-w-[900px]`}><thead><tr>{["Ativo", "Sinal", "Entrada", "Saída", "Motivo", "Barras", "Líquido base", "Líquido estresse", "Sobrepõe outro ativo", "Status"].map((x) => <th key={x}>{x}</th>)}</tr></thead><tbody>
          {eps.map((e, i) => <tr key={`${e.symbol}-${e.signal_ts}-${i}`}><td className="font-mono">{e.symbol}</td><td className="whitespace-nowrap">{e.signal_ts ? fmtDateTime(e.signal_ts) : "—"}</td><td className="whitespace-nowrap">{e.entry_ts ? fmtDateTime(e.entry_ts) : "—"}</td><td className="whitespace-nowrap">{e.exit_ts ? fmtDateTime(e.exit_ts) : "—"}</td><td>{e.exit_reason ?? "—"}</td><td>{fmt(e.bars_held, 0)}</td><td className={tone(e.net_base_pct)}>{pct(e.net_base_pct)}</td><td className={tone(e.net_stress_pct)}>{pct(e.net_stress_pct)}</td><td>{e.overlaps_other_symbol ? "sim" : "não"}</td><td>{e.status}</td></tr>)}
        </tbody></table></div>}
        {!eps.length && <p className="text-sm text-muted-foreground">Nenhum episódio forward ainda.</p>}
      </section>;
    })}
  </Panel>;
}
