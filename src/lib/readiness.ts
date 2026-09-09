// Placar de Prontidão — camada de LEITURA pura sobre candidate_outcomes.
// Não altera nenhuma regra, peso, filtro ou decisão do Engine 1.0.

import { isApproved, isForward, isPrimarySignal, type OutcomeRow } from "@/lib/validation";

export type Light = "red" | "yellow" | "green";

export interface Criterion {
  light: Light;
  value: string;
  detail: string;
}

export interface ReadinessRow extends Record<string, unknown> {
  key: string;
  symbol: string;
  timeframe: string;
  setupLabel: string;
  direction: string;
  sample: Criterion;
  regimes: Criterion;
  expectancy: Criterion;
  protectedR: Criterion;
  ready: boolean;
  worst: Light;
}

export interface ReadinessInput extends OutcomeRow {
  symbol: string;
  setup_label: string;
}

const num = (v: number | string | null | undefined): number | null => {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const worstOf = (ls: Light[]): Light =>
  ls.includes("red") ? "red" : ls.includes("yellow") ? "yellow" : "green";

const closedR = (rows: ReadinessInput[]) =>
  rows.filter((r) => r.status === "closed" && num(r.result_r) !== null);

function sampleCriterion(n: number): Criterion {
  const light: Light = n >= 30 ? "green" : n >= 15 ? "yellow" : "red";
  return {
    light,
    value: `N = ${n}`,
    detail:
      light === "green"
        ? "Amostra suficiente para leitura estatística."
        : light === "yellow"
          ? `Faltam ${30 - n} oportunidades concluídas para amostra sólida.`
          : `Amostra muito pequena (mínimo 15 para leitura preliminar).`,
  };
}

function regimeCriterion(rows: ReadinessInput[]): Criterion {
  const byRegime = new Map<string, number[]>();
  for (const r of rows) {
    const k = r.regime ?? "indefinido";
    const v = num(r.result_r);
    if (v === null) continue;
    byRegime.set(k, [...(byRegime.get(k) ?? []), v]);
  }
  const tested = [...byRegime.keys()];
  const positives = tested.filter((k) => (avg(byRegime.get(k)!) ?? 0) > 0);
  const hasNegative = tested.some((k) => (avg(byRegime.get(k)!) ?? 0) <= 0);
  let light: Light = "red";
  if (!hasNegative && positives.length >= 3) light = "green";
  else if (!hasNegative && positives.length === 2) light = "yellow";
  return {
    light,
    value: `${positives.length}/${tested.length} regimes positivos`,
    detail:
      tested.length === 0
        ? "Nenhum desfecho concluído para avaliar regimes."
        : hasNegative
          ? "Resultado negativo em pelo menos um regime testado."
          : `Testado em ${tested.length} regime(s) de mercado.`,
  };
}

function expectancyCriterion(rows: ReadinessInput[]): Criterion {
  const rs = closedR(rows).map((r) => num(r.result_r)!);
  const e = avg(rs);
  const light: Light = e === null || e <= 0 ? "red" : e > 0.3 ? "green" : "yellow";
  return {
    light,
    value: e === null ? "—" : `${e.toFixed(2)}R`,
    detail:
      e === null
        ? "Sem desfechos concluídos."
        : light === "green"
          ? "Resultado médio consistentemente acima do limite."
          : light === "yellow"
            ? "Resultado médio positivo, porém pequeno."
            : "Resultado médio nulo ou negativo.",
  };
}

function protectedCriterion(approved: ReadinessInput[], shadow: ReadinessInput[]): Criterion {
  const a = avg(closedR(approved).map((r) => num(r.result_r)!));
  const s = avg(closedR(shadow).map((r) => num(r.result_r)!));
  if (a === null || s === null) {
    return {
      light: "red",
      value: "—",
      detail: "Sem amostra comparável de rejeitados (shadow) para medir o filtro.",
    };
  }
  const diff = a - s;
  const light: Light = diff >= 0.3 ? "green" : diff > 0.05 ? "yellow" : "red";
  return {
    light,
    value: `${diff >= 0 ? "+" : ""}${diff.toFixed(2)}R`,
    detail: `Aprovados ${a.toFixed(2)}R vs rejeitados ${s.toFixed(2)}R (N shadow = ${closedR(shadow).length}).`,
  };
}

/** Uma célula por ativo + timeframe + setup + direção. */
export function computeReadiness(rows: ReadinessInput[]): ReadinessRow[] {
  const forward = rows.filter(isForward);
  const cells = new Map<string, ReadinessInput[]>();
  for (const r of forward) {
    const key = `${r.symbol}|${r.timeframe}|${r.setup_label}|${(r as { direction?: string }).direction ?? "—"}`;
    cells.set(key, [...(cells.get(key) ?? []), r]);
  }

  return [...cells.entries()]
    .map(([key, all]) => {
      const [symbol, timeframe, setupLabel, direction] = key.split("|") as [string, string, string, string];
      const primaries = all.filter(isPrimarySignal);
      const approved = primaries.filter((r) => !r.is_shadow && isApproved(r));
      const shadow = primaries.filter((r) => r.is_shadow);
      const approvedClosed = closedR(approved);

      const sample = sampleCriterion(approvedClosed.length);
      const regimes = regimeCriterion(approvedClosed);
      const expectancy = expectancyCriterion(approved);
      const protectedR = protectedCriterion(approved, shadow);
      const lights = [sample.light, regimes.light, expectancy.light, protectedR.light];

      return {
        key,
        symbol,
        timeframe,
        setupLabel,
        direction,
        sample,
        regimes,
        expectancy,
        protectedR,
        ready: lights.every((l) => l === "green"),
        worst: worstOf(lights),
      } satisfies ReadinessRow;
    })
    .sort((a, b) => {
      const rank = { green: 0, yellow: 1, red: 2 } as const;
      return rank[a.worst] - rank[b.worst] || a.symbol.localeCompare(b.symbol);
    });
}

export const LIGHT_EMOJI: Record<Light, string> = { red: "🔴", yellow: "🟡", green: "🟢" };
export const LIGHT_TONE: Record<Light, string> = {
  red: "text-destructive",
  yellow: "text-warning",
  green: "text-success",
};
