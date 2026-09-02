// Camada de decisão e proteção: Protection Engine, Confidence Grade,
// veredito adversarial e métricas de eficiência do filtro.
// Tudo aqui é leitura/derivação — nenhum cálculo usa informação futura.

export type ConfidenceGrade = "A+" | "A" | "B+" | "B" | "C" | "D";

export const CONFIDENCE_LABEL: Record<ConfidenceGrade, string> = {
  "A+": "Muito alta",
  A: "Alta",
  "B+": "Moderada-alta",
  B: "Moderada",
  C: "Baixa",
  D: "Muito baixa",
};

export function confidenceTone(grade?: string | null) {
  switch (grade) {
    case "A+":
    case "A":
      return "text-success";
    case "B+":
    case "B":
      return "text-primary";
    case "C":
      return "text-warning";
    case "D":
      return "text-destructive";
    default:
      return "text-muted-foreground";
  }
}

export type ConfidenceRules = {
  min_sample_a: number;
  min_sample_b: number;
  min_sample_c: number;
  max_model_divergence: number;
  min_oos_ratio: number;
};

export const DEFAULT_CONFIDENCE_RULES: ConfidenceRules = {
  min_sample_a: 400,
  min_sample_b: 150,
  min_sample_c: 40,
  max_model_divergence: 20,
  min_oos_ratio: 0.8,
};

/**
 * Nota de confiança. Nunca depende só do score: amostra, divergência entre
 * modelos e desempenho fora da amostra pesam mais que a força do sinal.
 */
export function gradeConfidence(input: {
  sampleSize: number;
  modelDivergence?: number | null;
  oosRatio?: number | null;
  rules?: ConfidenceRules;
}): { grade: ConfidenceGrade; reasons: string[] } {
  const r = input.rules ?? DEFAULT_CONFIDENCE_RULES;
  const reasons: string[] = [];
  let tier = 0; // 0 = D

  if (input.sampleSize >= r.min_sample_a) tier = 4;
  else if (input.sampleSize >= r.min_sample_b) tier = 3;
  else if (input.sampleSize >= r.min_sample_c) tier = 2;
  else if (input.sampleSize > 0) tier = 1;
  else reasons.push("Sem ocorrências históricas comparáveis.");

  if (input.sampleSize > 0 && input.sampleSize < r.min_sample_b) {
    reasons.push(`Apenas ${input.sampleSize} ocorrências históricas semelhantes (N pequeno).`);
  }

  const div = input.modelDivergence ?? null;
  if (div !== null && div > r.max_model_divergence) {
    tier -= 1;
    reasons.push(`Divergência entre modelos de ${div.toFixed(0)} pontos, acima do tolerado.`);
  }

  const oos = input.oosRatio ?? null;
  if (oos !== null && oos < r.min_oos_ratio) {
    tier -= 1;
    reasons.push("Desempenho fora da amostra abaixo do backtest.");
  }

  const scale: ConfidenceGrade[] = ["D", "C", "B", "B+", "A"];
  const grade = scale[Math.max(0, Math.min(scale.length - 1, tier))] as ConfidenceGrade;
  if (reasons.length === 0) reasons.push("Amostra, consistência e concordância entre modelos adequadas.");
  return { grade, reasons };
}

export type Verdict =
  | "APROVADO"
  | "APROVADO COM RESSALVAS"
  | "OBSERVAR"
  | "REJEITADO"
  | "DADOS INSUFICIENTES";

export const VERDICT_TONE: Record<Verdict, string> = {
  APROVADO: "text-success",
  "APROVADO COM RESSALVAS": "text-primary",
  OBSERVAR: "text-warning",
  REJEITADO: "text-destructive",
  "DADOS INSUFICIENTES": "text-muted-foreground",
};

export function verdictTone(v?: string | null) {
  return VERDICT_TONE[(v ?? "") as Verdict] ?? "text-muted-foreground";
}

export function protectionTone(score: number | null | undefined, warn = 65, min = 55) {
  if (score === null || score === undefined) return "text-muted-foreground";
  if (score >= warn) return "text-success";
  if (score >= min) return "text-warning";
  return "text-destructive";
}

/** Etapas do funil de filtragem, na ordem em que eliminam candidatos. */
export const FUNNEL_STAGES = [
  { key: "combinations_analyzed", label: "Combinações ativo/timeframe analisadas" },
  { key: "technical_signals", label: "Sinais técnicos encontrados" },
  { key: "valid_setups", label: "Setups válidos" },
  { key: "statistical_edge", label: "Com vantagem estatística" },
  { key: "regime_compatible", label: "Compatíveis com o regime atual" },
  { key: "risk_accepted", label: "Com risco aceitável" },
  // Esta etapa NÃO exige "alta confiança": ela verifica se o grau de confiança
  // convertido em escala numérica atinge o mínimo exigido (min_confidence).
  { key: "high_confidence", label: "Confiança ≥ mínimo exigido" },
  { key: "approved", label: "Aprovados" },
] as const;

export type FunnelRow = Record<(typeof FUNNEL_STAGES)[number]["key"], number>;

export const REJECTION_STAGE_LABELS: Record<string, string> = {
  technical: "Sem sinal técnico",
  setup: "Setup inválido",
  statistical: "Sem vantagem estatística",
  regime: "Incompatível com o regime",
  risk_engine: "Risk Engine",
  risk_gate: "Risk Gate",
  protection: "Protection Engine",
  confidence: "Confiança insuficiente",
  data: "Dados insuficientes",
};

export type OutcomeRow = {
  result_r: number | null;
  was_correct: boolean | null;
};

export type OutcomeStats = {
  n: number;
  evaluated: number;
  winRate: number | null;
  expectancy: number | null;
  profitFactor: number | null;
  totalR: number;
};

/** Estatísticas em R de um conjunto de operações (reais, simuladas ou hipotéticas). */
export function outcomeStats(rows: OutcomeRow[], n?: number): OutcomeStats {
  const withR = rows.filter((r) => r.result_r !== null && !Number.isNaN(Number(r.result_r)));
  const evaluated = withR.length;
  if (evaluated === 0) {
    return { n: n ?? rows.length, evaluated: 0, winRate: null, expectancy: null, profitFactor: null, totalR: 0 };
  }
  const values = withR.map((r) => Number(r.result_r));
  const wins = values.filter((v) => v > 0);
  const losses = values.filter((v) => v < 0);
  const totalR = values.reduce((a, b) => a + b, 0);
  const grossWin = wins.reduce((a, b) => a + b, 0);
  const grossLoss = Math.abs(losses.reduce((a, b) => a + b, 0));
  return {
    n: n ?? rows.length,
    evaluated,
    winRate: (wins.length / evaluated) * 100,
    expectancy: totalR / evaluated,
    profitFactor: grossLoss === 0 ? (grossWin > 0 ? Infinity : null) : grossWin / grossLoss,
    totalR,
  };
}

export const ENVIRONMENT_LABELS: Record<string, string> = {
  backtest: "Backtest",
  out_of_sample: "Fora da amostra",
  paper: "Paper trading",
  real: "Validação real",
};

export const ENGINE_STATUS_LABELS: Record<string, string> = {
  normal: "Normal",
  attention: "Atenção",
  degrading: "Degradando",
  suspended: "Suspenso",
  insufficient_data: "Sem dados suficientes",
};

export function engineStatusTone(status?: string | null) {
  switch (status) {
    case "normal":
      return "text-success";
    case "attention":
      return "text-warning";
    case "degrading":
    case "suspended":
      return "text-destructive";
    default:
      return "text-muted-foreground";
  }
}

/**
 * Compara o desempenho atual (paper/real) com o backtest da mesma versão
 * e devolve o status de degradação sugerido.
 */
export function degradationStatus(
  backtestWinRate: number | null,
  currentWinRate: number | null,
  sample: number,
  rules = { warn_drop_pct: 10, degrade_drop_pct: 20, min_sample_to_judge: 30 },
): { status: keyof typeof ENGINE_STATUS_LABELS; reason: string } {
  if (backtestWinRate === null || currentWinRate === null || sample < rules.min_sample_to_judge) {
    return {
      status: "insufficient_data",
      reason: `Amostra insuficiente para julgar (N = ${sample}).`,
    };
  }
  const drop = ((backtestWinRate - currentWinRate) / backtestWinRate) * 100;
  if (drop >= rules.degrade_drop_pct)
    return { status: "degrading", reason: `Queda de ${drop.toFixed(1)}% frente ao backtest.` };
  if (drop >= rules.warn_drop_pct)
    return { status: "attention", reason: `Queda de ${drop.toFixed(1)}% frente ao backtest.` };
  return { status: "normal", reason: "Desempenho atual coerente com o histórico." };
}
