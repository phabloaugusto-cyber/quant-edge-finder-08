// Exibição somente leitura das duas alocações mensais pré-registradas do Lote 3.
import { useQuery } from "@tanstack/react-query";
import { Panel } from "@/components/app-shell";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { fmtDateTime } from "@/lib/quant";

const SYMBOLS = ["SPY", "QQQ", "IWM", "DIA", "GLD", "TLT"] as const;
const RULE_TAGS: Record<string, string> = {
  L3_01_FABER_SMA200: "Vencedora pré-registrada · mais defensiva",
  L3_04_INVVOL_TREND: "Maior retorno histórico",
};

type Portfolio = Database["public"]["Tables"]["research_monthly_portfolios"]["Row"];
type Snapshot = Database["public"]["Tables"]["research_monthly_snapshots"]["Row"];
type Rebalance = Database["public"]["Tables"]["research_monthly_rebalances"]["Row"];
type SignalData = {
  weights: Record<string, unknown>;
  assetSignals: Record<string, Record<string, unknown>>;
  signalDate: string | null;
  execDate: string | null;
};

const tableClass = "w-full text-sm [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_th]:font-medium [&_th]:text-muted-foreground [&_td]:px-3 [&_td]:py-2 [&_td]:align-top [&_tr]:border-b [&_tr]:border-border";
const n = (value: unknown) => value == null || !Number.isFinite(Number(value)) ? null : Number(value);
const fmt = (value: unknown, digits = 2) => n(value) == null ? "—" : n(value)!.toLocaleString("pt-BR", { maximumFractionDigits: digits });
const pct = (value: unknown) => n(value) == null ? "—" : `${fmt(value)}%`;
const weightPct = (value: unknown) => n(value) == null ? "—" : pct(n(value)! * 100);
const tone = (value: unknown) => n(value) == null ? "text-muted-foreground" : n(value)! > 0 ? "text-success" : n(value)! < 0 ? "text-destructive" : "text-foreground";
const record = (value: unknown): Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const text = (value: unknown) => typeof value === "string" ? value : null;
const fmtDate = (value: unknown) => {
  const raw = text(value);
  return raw && /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10).split("-").reverse().join("/") : "—";
};

function signalData(value: unknown): SignalData {
  const raw = record(value);
  const assetSignals: SignalData["assetSignals"] = {};
  for (const [symbol, signal] of Object.entries(record(raw["assetSignals"]))) assetSignals[symbol] = record(signal);
  return {
    weights: record(raw["weights"]),
    assetSignals,
    signalDate: text(raw["signalDate"]),
    execDate: text(raw["execDate"]),
  };
}

function CostComparison({ label, base, stress }: { label: string; base: unknown; stress: unknown }) {
  return <div className="border-t border-border py-2 first:border-t-0">
    <dt className="text-xs text-muted-foreground">{label}</dt>
    <dd className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
      <span>Custo base: <strong className={tone(base)}>{pct(base)}</strong></span>
      <span>Custo estressado: <strong className={tone(stress)}>{pct(stress)}</strong></span>
    </dd>
  </div>;
}

function AllocationTable({ code, current }: { code: string; current: SignalData }) {
  const cash = n(current.weights["TBILL"]) ?? 0;
  const fullCash = cash >= 0.999999;
  return <>
    <p className={`mb-3 rounded-md border px-3 py-2 text-sm ${fullCash ? "border-warning/40 bg-warning/10 text-warning" : "border-border bg-muted/30 text-muted-foreground"}`}>
      {fullCash ? "Proteção total: a carteira está 100% em caixa, rendendo títulos curtos dos EUA." : `Caixa atual: ${weightPct(cash)} em títulos curtos dos EUA; o restante está distribuído entre os fundos.`}
    </p>
    <div className="overflow-x-auto">
      <table aria-label={`Alocação vigente ${code}`} className={`${tableClass} min-w-[760px]`}>
        <thead><tr>{["Ativo", "Peso vigente", "Fechamento (sinal)", "Média 200 pregões", "Situação"].map((heading) => <th key={heading}>{heading}</th>)}</tr></thead>
        <tbody>
          {SYMBOLS.map((symbol) => {
            const signal = current.assetSignals[symbol] ?? {};
            return <tr key={symbol}>
              <td className="font-mono font-semibold">{symbol}</td>
              <td>{weightPct(current.weights[symbol])}</td>
              <td>{fmt(signal["close"])}</td>
              <td>{fmt(signal["sma200"])}</td>
              <td className={signal["aboveSma200"] === true ? "text-success" : "text-muted-foreground"}>{signal["aboveSma200"] === true ? "Acima da média" : "Abaixo da média"}</td>
            </tr>;
          })}
          <tr className="bg-muted/40 font-medium">
            <td>Caixa (títulos curtos EUA)</td><td>{weightPct(cash)}</td><td>—</td><td>—</td>
            <td className={fullCash ? "text-warning" : "text-muted-foreground"}>{fullCash ? "Proteção total" : "Dinheiro parado rendendo"}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </>;
}

function Performance({ snapshot }: { snapshot: Snapshot }) {
  const core = record(snapshot.core_metrics);
  const coreBase = record(core["base"]);
  const coreStress = record(core["stress"]);
  const combined = record(snapshot.combined_70_30);
  const combinedBase = record(combined["base"]);
  const combinedStress = record(combined["stress"]);
  return <div className="grid gap-4 md:grid-cols-2">
    <section className="rounded-lg border border-border p-4">
      <h4 className="mb-1 font-semibold">Núcleo mensal sozinho</h4>
      <p className="mb-3 text-xs text-muted-foreground">Resultados líquidos desde o início do acompanhamento calculado.</p>
      <dl>
        <CostComparison label="Retorno acumulado líquido" base={coreBase["totalReturnPct"]} stress={coreStress["totalReturnPct"]} />
        <CostComparison label="Retorno do mês" base={coreBase["currentMonthReturnPct"]} stress={coreStress["currentMonthReturnPct"]} />
        <CostComparison label="Maior queda" base={coreBase["maxDrawdownPct"]} stress={coreStress["maxDrawdownPct"]} />
        <div className="border-t border-border py-2 text-sm">
          <dt className="text-xs text-muted-foreground">Comparação com o caixa em títulos curtos</dt>
          <dd className="mt-1">Caixa no mesmo período: <strong>{pct(coreBase["tbillTotalReturnPct"])}</strong></dd>
          <dd className="mt-1 text-xs text-muted-foreground">Diferença da regra para o caixa · base: <span className={tone(coreBase["excessOverTbillPct"])}>{pct(coreBase["excessOverTbillPct"])}</span> · estressado: <span className={tone(coreStress["excessOverTbillPct"])}>{pct(coreStress["excessOverTbillPct"])}</span></dd>
        </div>
      </dl>
    </section>
    <section className="rounded-lg border border-border p-4">
      <h4 className="mb-1 font-semibold">Carteira combinada 70/30</h4>
      <p className="mb-3 text-xs text-muted-foreground">70% no núcleo mensal + 30% no tático diário L2_03_BB2 + NS3. O dinheiro parado rende títulos curtos dos EUA.</p>
      <dl>
        <CostComparison label="Retorno acumulado líquido" base={combinedBase["totalReturnPct"]} stress={combinedStress["totalReturnPct"]} />
        <CostComparison label="Maior queda" base={combinedBase["maxDrawdownPct"]} stress={combinedStress["maxDrawdownPct"]} />
        <div className="border-t border-border py-2 text-sm"><dt className="text-xs text-muted-foreground">Episódios táticos usados</dt><dd className="mt-1 font-semibold">{fmt(combinedBase["tacticalEpisodesCount"], 0)}</dd></div>
      </dl>
    </section>
  </div>;
}

function MonthlyHistory({ code, rows }: { code: string; rows: Rebalance[] }) {
  return <details className="mt-4 border-t border-border pt-3">
    <summary className="cursor-pointer text-sm text-muted-foreground">Histórico mensal de rebalanceamentos ({rows.length} meses)</summary>
    {rows.length ? <div className="mt-3 overflow-x-auto">
      <table aria-label={`Histórico mensal ${code}`} className={`${tableClass} min-w-[900px]`}>
        <thead><tr>{["Mês", "Execução", "% em fundos", "% em caixa", "Retorno base", "Retorno estressado", "Títulos curtos", "Modo"].map((heading) => <th key={heading}>{heading}</th>)}</tr></thead>
        <tbody>{rows.map((row) => {
          const cash = n(record(row.weights)["TBILL"]) ?? 0;
          return <tr key={row.id}>
            <td className="font-mono">{row.month_key}</td><td>{fmtDate(row.exec_date)}</td>
            <td>{weightPct(1 - cash)}</td><td>{weightPct(cash)}</td>
            <td className={tone(row.month_return_base_pct)}>{pct(row.month_return_base_pct)}</td>
            <td className={tone(row.month_return_stress_pct)}>{pct(row.month_return_stress_pct)}</td>
            <td>{pct(row.tbill_return_pct)}</td>
            <td><span className={row.is_live ? "text-success" : "text-muted-foreground"}>{row.is_live ? "Ao vivo" : "Histórico"}</span></td>
          </tr>;
        })}</tbody>
      </table>
    </div> : <p className="py-3 text-sm text-muted-foreground">Nenhum mês gravado ainda.</p>}
  </details>;
}

export function ResearchMonthlyPanel() {
  const q = useQuery({
    queryKey: ["research-monthly"],
    staleTime: 30_000,
    refetchInterval: 60_000,
    queryFn: async () => {
      const [portfolios, snapshots, rebalances] = await Promise.all([
        supabase.from("research_monthly_portfolios").select("*").order("code"),
        supabase.from("research_monthly_snapshots").select("*"),
        supabase.from("research_monthly_rebalances").select("*").order("month_key", { ascending: false }).limit(60),
      ]);
      if (portfolios.error || snapshots.error || rebalances.error) throw new Error((portfolios.error ?? snapshots.error ?? rebalances.error)!.message);
      return {
        portfolios: (portfolios.data ?? []).filter((portfolio) => RULE_TAGS[portfolio.code] !== undefined),
        snapshots: snapshots.data ?? [],
        rebalances: rebalances.data ?? [],
      };
    },
  });

  const latestIrx = q.data?.snapshots.length ? [...q.data.snapshots].sort((a, b) => (b.irx_date ?? "").localeCompare(a.irx_date ?? ""))[0] : undefined;
  const latestCalculation = q.data?.snapshots.length ? [...q.data.snapshots].sort((a, b) => b.computed_at.localeCompare(a.computed_at))[0] : undefined;

  return <Panel title="Alocação mensal nos EUA · observação ao vivo (Lote 3)">
    <p className="mb-4 text-xs text-muted-foreground">As duas regras vencedoras do Lote 3 rodam em paralelo sobre seis fundos de índice dos EUA (SPY, QQQ, IWM, DIA, GLD e TLT). O sinal usa o fechamento do último pregão do mês, o ajuste acontece na abertura do primeiro pregão seguinte e o dinheiro parado rende títulos curtos americanos (^IRX).</p>

    {latestIrx && <div className="mb-5 grid gap-4 rounded-lg border border-border bg-muted/30 p-4 sm:grid-cols-2">
      <div><p className="text-xs text-muted-foreground">Taxa atual do caixa (títulos curtos EUA · ^IRX)</p><p className="mt-1 text-2xl font-semibold">{pct(latestIrx.irx_rate_pct)} <span className="text-sm font-normal text-muted-foreground">a.a.</span></p><p className="mt-1 text-xs text-muted-foreground">Data de referência: {fmtDate(latestIrx.irx_date)}</p></div>
      <div className="sm:text-right"><p className="text-xs text-muted-foreground">Última atualização dos cálculos</p><p className="mt-1 text-sm font-medium">{latestCalculation ? fmtDateTime(latestCalculation.computed_at) : "—"}</p><p className="mt-1 text-xs text-muted-foreground">Preços considerados até {fmtDate(latestCalculation?.as_of_date)}</p></div>
    </div>}

    {q.isLoading && <p className="py-3 text-sm text-muted-foreground">Carregando…</p>}
    {q.isError && <p role="status" className="py-3 text-sm text-warning">Não foi possível ler os dados desta seção.</p>}
    {q.data && !q.data.snapshots.length && <p className="rounded-md border border-border bg-muted/30 px-4 py-5 text-sm text-muted-foreground">Aguardando primeira execução da rotina de observação mensal.</p>}
    {q.data && q.data.snapshots.length > 0 && !q.data.portfolios.length && <p className="py-3 text-sm text-muted-foreground">Nenhuma regra mensal cadastrada.</p>}

    {q.data && q.data.snapshots.length > 0 && q.data.portfolios.map((portfolio) => {
      const snapshot = q.data.snapshots.find((item) => item.portfolio_code === portfolio.code);
      if (!snapshot) return <section key={portfolio.code} className="border-t border-border py-4 first:border-t-0"><h3 className="font-semibold">{portfolio.name}</h3><p className="mt-2 text-sm text-muted-foreground">Aguardando primeira execução da rotina de observação mensal.</p></section>;
      const current = signalData(snapshot.current_weights);
      const next = signalData(snapshot.next_signal_preview);
      const nextCash = n(next.weights["TBILL"]) ?? 0;
      const nextFunds = SYMBOLS.filter((symbol) => (n(next.weights[symbol]) ?? 0) > 0.0000001);
      const history = q.data.rebalances.filter((row) => row.portfolio_code === portfolio.code);
      const holdout = record(portfolio.holdout);
      return <section key={portfolio.code} className="border-t border-border py-5 first:border-t-0">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <h3 className="font-semibold">{portfolio.name}</h3>
          <span className="font-mono text-xs text-muted-foreground">{portfolio.code}</span>
          <span className="inline-flex rounded-full border border-success/40 bg-success/10 px-2 py-0.5 text-xs font-medium text-success">Em observação ao vivo</span>
          <span className="inline-flex rounded-full border border-border bg-muted px-2 py-0.5 text-xs text-muted-foreground">{RULE_TAGS[portfolio.code]}</span>
        </div>
        <p className="mb-4 text-xs text-muted-foreground">Resumo do estudo histórico com custo estressado: retorno composto anual de <strong>{pct(holdout["val_stress_cagr_pct"])}</strong> e maior queda de <strong className={tone(holdout["val_stress_max_dd_pct"])}>{pct(holdout["val_stress_max_dd_pct"])}</strong>.</p>

        <div className="mb-4">
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2"><h4 className="font-semibold">Alocação vigente do mês atual ({snapshot.current_month})</h4><p className="text-xs text-muted-foreground">Sinal: {fmtDate(current.signalDate)} · Execução: {fmtDate(current.execDate)}</p></div>
          <AllocationTable code={portfolio.code} current={current} />
        </div>

        <div className="mb-5 rounded-md border border-border bg-muted/20 p-3">
          <h4 className="text-sm font-semibold">Prévia para o próximo mês</h4>
          <p className="mt-1 text-sm">Caixa: <strong>{weightPct(nextCash)}</strong> · Fundos que estariam alocados: <strong>{nextFunds.length ? nextFunds.join(", ") : "nenhum — proteção total em caixa"}</strong>.</p>
          <p className="mt-1 text-xs text-muted-foreground">É apenas uma prévia calculada com o fechamento de {fmtDate(next.signalDate ?? snapshot.as_of_date)}. O sinal só vale no fechamento do último pregão do mês e pode mudar até lá.</p>
        </div>

        <Performance snapshot={snapshot} />
        <MonthlyHistory code={portfolio.code} rows={history} />
      </section>;
    })}
  </Panel>;
}
