import { readStoredFreshness, type FreshnessState } from "@/lib/analysis/freshness";

// Estatística de Forward Validation — apenas leitura/derivação sobre os
// desfechos registrados pelo Outcome Engine. Nenhuma decisão é recalculada.

export interface OutcomeRow {
  decision_status: string;
  is_shadow: boolean;
  gate_decision: string | null;
  opportunity_score: number | string | null;
  protection_score: number | string | null;
  confidence_grade: string | null;
  regime: string | null;
  timeframe: string;
  status: string;
  first_hit: string | null;
  outcome: string | null;
  result_r: number | string | null;
  mfe_r: number | string | null;
  mae_r: number | string | null;
  sample_size?: number | null;
  /** "forward" = decidido após o início oficial da validação prospectiva. */
  sample_cohort?: string | null;
  signal_candle_at?: string | null;
  decision_created_at?: string | null;
  observation_started_at?: string | null;
  /** Episódio de oportunidade (agrupamento estatístico de sinais consecutivos). */
  episode_id?: string | null;
  /** "primary" = primeira decisão do episódio; "continuation" = reforço. */
  episode_role?: string | null;
  episode_seq?: number | null;
  /** Snapshot do desfecho, contém data_freshness (instrumentação de frescor). */
  details?: unknown;
}

/** Estado de frescor do dado usado na decisão (instrumentação, nunca filtro do Engine). */
export function freshnessState(r: OutcomeRow): FreshnessState {
  return readStoredFreshness(r.details)?.state ?? "unknown";
}
export function isFreshDecision(r: OutcomeRow) {
  return freshnessState(r) === "fresh";
}
export type FreshnessFilter = "all" | "fresh_only";
/** Aplica o filtro de amostra por qualidade do dado usado na decisão. */
export function applyFreshnessFilter(rows: OutcomeRow[], filter: FreshnessFilter) {
  return filter === "fresh_only" ? rows.filter(isFreshDecision) : rows;
}

/** Sinal que abre o episódio — única observação estatisticamente independente. */
export function isPrimarySignal(r: OutcomeRow) {
  return (r.episode_role ?? "primary") === "primary";
}
export function isContinuationSignal(r: OutcomeRow) {
  return !isPrimarySignal(r);
}
/** Somente sinais primários entram no N das métricas de validação. */
export function primaryOnly(rows: OutcomeRow[]) {
  return rows.filter(isPrimarySignal);
}
/** Diferença entre decisões registradas e tamanho efetivo da amostra. */
export function sampleShape(rows: OutcomeRow[]) {
  const primaries = primaryOnly(rows);
  return {
    rawSignals: rows.length,
    independentOpportunities: primaries.length,
    reinforcements: rows.length - primaries.length,
  };
}

export type SampleCohort = "forward" | "historical";

export const COHORT_LABEL: Record<string, string> = {
  forward: "FORWARD (prospectiva)",
  historical: "HISTORICAL / BASELINE",
};

/** Amostra prospectiva: decisão criada em ou após o início da Forward Validation. */
export function isForward(r: OutcomeRow) {
  return (r.sample_cohort ?? "historical") === "forward";
}
export function isHistorical(r: OutcomeRow) {
  return !isForward(r);
}

export interface GroupStats {
  n: number;
  closed: number;
  tracking: number;
  wins: number;
  losses: number;
  winRate: number | null;
  lossRate: number | null;
  expectancy: number | null;
  payoff: number | null;
  profitFactor: number | null;
  avgR: number | null;
  totalR: number;
  avgMFE: number | null;
  avgMAE: number | null;
  maxDrawdown: number | null;
  maxLossStreak: number;
  stopRate: number | null;
  targetRate: number | null;
}

const num = (v: number | string | null | undefined): number | null => {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function computeGroupStats(rows: OutcomeRow[]): GroupStats {
  const closedRows = rows.filter((r) => r.status === "closed" && num(r.result_r) !== null);
  const rs = closedRows.map((r) => num(r.result_r)!);
  const wins = rs.filter((r) => r > 0);
  const losses = rs.filter((r) => r < 0);

  let peak = 0;
  let cum = 0;
  let maxDd = 0;
  let streak = 0;
  let maxStreak = 0;
  for (const r of rs) {
    cum += r;
    if (cum > peak) peak = cum;
    const dd = peak - cum;
    if (dd > maxDd) maxDd = dd;
    if (r < 0) {
      streak += 1;
      if (streak > maxStreak) maxStreak = streak;
    } else streak = 0;
  }

  const grossWin = wins.reduce((a, b) => a + b, 0);
  const grossLoss = Math.abs(losses.reduce((a, b) => a + b, 0));
  const avgWin = avg(wins);
  const avgLoss = losses.length ? Math.abs(avg(losses)!) : null;
  const withHit = rows.filter((r) => r.status === "closed" && r.first_hit);

  return {
    n: rows.length,
    closed: closedRows.length,
    tracking: rows.filter((r) => r.status === "tracking").length,
    wins: wins.length,
    losses: losses.length,
    winRate: rs.length ? (wins.length / rs.length) * 100 : null,
    lossRate: rs.length ? (losses.length / rs.length) * 100 : null,
    expectancy: avg(rs),
    payoff: avgWin !== null && avgLoss ? avgWin / avgLoss : null,
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? Infinity : null,
    avgR: avg(rs),
    totalR: rs.reduce((a, b) => a + b, 0),
    avgMFE: avg(rows.map((r) => num(r.mfe_r)).filter((v): v is number => v !== null)),
    avgMAE: avg(rows.map((r) => num(r.mae_r)).filter((v): v is number => v !== null)),
    maxDrawdown: rs.length ? maxDd : null,
    maxLossStreak: maxStreak,
    stopRate: withHit.length ? (withHit.filter((r) => r.first_hit === "stop").length / withHit.length) * 100 : null,
    targetRate: withHit.length ? (withHit.filter((r) => r.first_hit === "target").length / withHit.length) * 100 : null,
  };
}

export const APPROVED_STATUSES = ["APROVADO", "APROVADO COM RESSALVAS"];

export function isApproved(r: OutcomeRow) {
  return APPROVED_STATUSES.includes(r.decision_status);
}
export function isRejected(r: OutcomeRow) {
  return r.decision_status === "REJEITADO" || r.decision_status === "DADOS INSUFICIENTES";
}

export const SCORE_BUCKETS = [
  { key: "0–49", min: 0, max: 49.999 },
  { key: "50–59", min: 50, max: 59.999 },
  { key: "60–69", min: 60, max: 69.999 },
  { key: "70–79", min: 70, max: 79.999 },
  { key: "80–89", min: 80, max: 89.999 },
  { key: "90–100", min: 90, max: 100 },
] as const;

export function bucketBy(
  rows: OutcomeRow[],
  pick: (r: OutcomeRow) => number | string | null,
): { key: string; rows: OutcomeRow[] }[] {
  return SCORE_BUCKETS.map((b) => ({
    key: b.key,
    rows: rows.filter((r) => {
      const v = num(pick(r));
      return v !== null && v >= b.min && v <= b.max;
    }),
  }));
}

export function groupByKey(
  rows: OutcomeRow[],
  pick: (r: OutcomeRow) => string | null,
  order?: string[],
): { key: string; rows: OutcomeRow[] }[] {
  const map = new Map<string, OutcomeRow[]>();
  for (const r of rows) {
    const k = pick(r) ?? "—";
    const list = map.get(k) ?? [];
    list.push(r);
    map.set(k, list);
  }
  const keys = [...map.keys()].sort((a, b) => {
    if (order) {
      const ia = order.indexOf(a);
      const ib = order.indexOf(b);
      if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    }
    return a.localeCompare(b);
  });
  return keys.map((k) => ({ key: k, rows: map.get(k)! }));
}

export type ValidationStatus =
  | "AMOSTRA INSUFICIENTE"
  | "COLETANDO DADOS"
  | "EVIDÊNCIA PRELIMINAR"
  | "EVIDÊNCIA CONSISTENTE"
  | "POSSÍVEL DEGRADAÇÃO";

export interface ValidationThresholds {
  min_sample_preliminary: number;
  min_sample_consistent: number;
  degradation_expectancy: number;
}

export const DEFAULT_VALIDATION_THRESHOLDS: ValidationThresholds = {
  min_sample_preliminary: 30,
  min_sample_consistent: 100,
  degradation_expectancy: -0.05,
};

/** Nunca declara vantagem com amostra pequena. */
export function validationStatus(
  approved: GroupStats,
  thresholds: ValidationThresholds = DEFAULT_VALIDATION_THRESHOLDS,
): { status: ValidationStatus; detail: string } {
  const closed = approved.closed;
  if (closed === 0) {
    return {
      status: "AMOSTRA INSUFICIENTE",
      detail: "Nenhum desfecho concluído ainda. A validação começa quando os primeiros candidatos encerrarem.",
    };
  }
  if (closed < thresholds.min_sample_preliminary) {
    return {
      status: "COLETANDO DADOS",
      detail: `${closed} de ${thresholds.min_sample_preliminary} desfechos necessários para qualquer leitura preliminar.`,
    };
  }
  const exp = approved.expectancy ?? 0;
  if (closed >= thresholds.min_sample_preliminary && exp < thresholds.degradation_expectancy) {
    return {
      status: "POSSÍVEL DEGRADAÇÃO",
      detail: `Expectancy de ${exp.toFixed(2)}R nas aprovadas com N=${closed}. Investigar antes de qualquer mudança.`,
    };
  }
  if (closed >= thresholds.min_sample_consistent) {
    return {
      status: "EVIDÊNCIA CONSISTENTE",
      detail: `N=${closed} desfechos concluídos. Ainda assim, evidência estatística não é garantia de resultado futuro.`,
    };
  }
  return {
    status: "EVIDÊNCIA PRELIMINAR",
    detail: `N=${closed}. Sinal inicial, insuficiente para afirmar vantagem estatística.`,
  };
}

export function statusTone(s: ValidationStatus) {
  switch (s) {
    case "EVIDÊNCIA CONSISTENTE":
      return "text-success";
    case "EVIDÊNCIA PRELIMINAR":
      return "text-primary";
    case "POSSÍVEL DEGRADAÇÃO":
      return "text-destructive";
    case "COLETANDO DADOS":
      return "text-warning";
    default:
      return "text-muted-foreground";
  }
}

export const DECISION_ORDER = [
  "APROVADO",
  "APROVADO COM RESSALVAS",
  "OBSERVAR",
  "REJEITADO",
  "DADOS INSUFICIENTES",
];
