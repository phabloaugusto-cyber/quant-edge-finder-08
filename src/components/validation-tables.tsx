import { fmtNum } from "@/lib/quant";
import { computeGroupStats, type GroupStats, type OutcomeRow } from "@/lib/validation";

export const pct = (v: number | null) => (v === null ? "—" : `${fmtNum(v, 1)}%`);
export const rr = (v: number | null) =>
  v === null ? "—" : `${v > 0 ? "+" : ""}${fmtNum(v, 2)}R`;
export const pf = (v: number | null) =>
  v === null ? "—" : v === Infinity ? "∞" : fmtNum(v, 2);

/** Tabela genérica de calibração: uma linha por grupo, sempre com N visível. */
export function CalibrationTable({
  groups,
  groupLabel,
  columns = "full",
}: {
  groups: { key: string; rows: OutcomeRow[] }[];
  groupLabel: string;
  columns?: "full" | "protection";
}) {
  const stats = groups.map((g) => ({ key: g.key, s: computeGroupStats(g.rows) }));
  const any = stats.some((g) => g.s.n > 0);

  if (!any) {
    return (
      <p className="py-6 text-center text-sm text-muted-foreground">
        Nenhum candidato acompanhado ainda. A calibração aparece quando o Outcome Engine registrar
        desfechos.
      </p>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="label-caps border-b border-border text-left">
            <th className="pb-2">{groupLabel}</th>
            <th className="pb-2 text-right">N</th>
            <th className="pb-2 text-right">Concluídos</th>
            {columns === "full" ? (
              <>
                <th className="pb-2 text-right">Win rate</th>
                <th className="pb-2 text-right">Expectancy</th>
                <th className="pb-2 text-right">Profit factor</th>
                <th className="pb-2 text-right">MFE méd.</th>
                <th className="pb-2 text-right">MAE méd.</th>
                <th className="pb-2 text-right">R médio</th>
              </>
            ) : (
              <>
                <th className="pb-2 text-right">MAE méd.</th>
                <th className="pb-2 text-right">MFE méd.</th>
                <th className="pb-2 text-right">% stop</th>
                <th className="pb-2 text-right">Drawdown</th>
                <th className="pb-2 text-right">Seq. perdas</th>
                <th className="pb-2 text-right">Expectancy</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {stats.map(({ key, s }) => (
            <tr key={key} className="border-b border-border/60 last:border-0">
              <td className="num py-2">{key}</td>
              <td className="num py-2 text-right">{s.n}</td>
              <td className="num py-2 text-right text-muted-foreground">{s.closed}</td>
              {columns === "full" ? (
                <>
                  <td className="num py-2 text-right">{pct(s.winRate)}</td>
                  <td className="num py-2 text-right">{rr(s.expectancy)}</td>
                  <td className="num py-2 text-right">{pf(s.profitFactor)}</td>
                  <td className="num py-2 text-right">{rr(s.avgMFE)}</td>
                  <td className="num py-2 text-right">{rr(s.avgMAE)}</td>
                  <td className="num py-2 text-right">{rr(s.avgR)}</td>
                </>
              ) : (
                <>
                  <td className="num py-2 text-right">{rr(s.avgMAE)}</td>
                  <td className="num py-2 text-right">{rr(s.avgMFE)}</td>
                  <td className="num py-2 text-right">{pct(s.stopRate)}</td>
                  <td className="num py-2 text-right">{rr(s.maxDrawdown)}</td>
                  <td className="num py-2 text-right">{s.maxLossStreak}</td>
                  <td className="num py-2 text-right">{rr(s.expectancy)}</td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-xs text-muted-foreground">
        Amostras pequenas não comprovam nada. Leia sempre a coluna N antes de qualquer conclusão.
      </p>
    </div>
  );
}

/** Comparativo direto aprovados x rejeitados (shadow trades). */
export function CompareTable({ a, b }: { a: GroupStats; b: GroupStats }) {
  const rows: [string, string, string][] = [
    ["N da amostra", String(a.n), String(b.n)],
    ["Desfechos concluídos", String(a.closed), String(b.closed)],
    ["Em acompanhamento", String(a.tracking), String(b.tracking)],
    ["Win rate", pct(a.winRate), pct(b.winRate)],
    ["Loss rate", pct(a.lossRate), pct(b.lossRate)],
    ["Expectancy", rr(a.expectancy), rr(b.expectancy)],
    ["Payoff", a.payoff === null ? "—" : fmtNum(a.payoff, 2), b.payoff === null ? "—" : fmtNum(b.payoff, 2)],
    ["Profit factor", pf(a.profitFactor), pf(b.profitFactor)],
    ["Resultado médio (R)", rr(a.avgR), rr(b.avgR)],
    ["MFE médio (R)", rr(a.avgMFE), rr(b.avgMFE)],
    ["MAE médio (R)", rr(a.avgMAE), rr(b.avgMAE)],
    ["Drawdown máximo (R)", rr(a.maxDrawdown), rr(b.maxDrawdown)],
    ["Sequência máxima de perdas", String(a.maxLossStreak), String(b.maxLossStreak)],
  ];
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="label-caps border-b border-border text-left">
            <th className="pb-2">Métrica</th>
            <th className="pb-2 text-right">Aprovados</th>
            <th className="pb-2 text-right">Rejeitados (shadow)</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, x, y]) => (
            <tr key={label} className="border-b border-border/60 last:border-0">
              <td className="py-2">{label}</td>
              <td className="num py-2 text-right">{x}</td>
              <td className="num py-2 text-right text-muted-foreground">{y}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
