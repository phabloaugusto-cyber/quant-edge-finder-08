// Consulta de operação: montagem do resultado (veredito exibido, risco e tamanho de posição). Puro, sem banco.
// Regras fixas em DESIGN.md §5, §7 e §8. Valores em FRAÇÃO (0,01 = 1%).
import { CONSULTA_ATR_K, type FeatureState } from "./features";

export type Direction = "compra" | "venda";
export type PowerStatus = "comprovado_ambos" | "comprovado_retorno" | "comprovado_risco" | "sem_poder";
export type StatsRow = {
  scope: string; cell: string; horizon: number; direction: string; cost_bps: number; n: number; n_eff: number;
  mean_net: number | null; sd_net: number | null; ci_lo: number | null; ci_hi: number | null; z: number | null; pct_fav: number | null;
  median_net: number | null; p10_net: number | null; p90_net: number | null; worst_net: number | null; mae_median: number | null; mae_p90: number | null;
  stop_rate: number | null; median_abs_gross: number | null; verdict: string | null; confidence: string | null; first_date: string | null; last_date: string | null;
};
export type DisplayVerdict = { key: "a_favor" | "contra" | "neutro" | "sem_alerta" | "sem_poder"; label: string; explanation: string; ruleVerdict: string | null };

const num = (v: unknown): number | null => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
export function toStatsRow(r: Record<string, unknown>): StatsRow {
  const k = ["cost_bps", "n", "n_eff", "mean_net", "sd_net", "ci_lo", "ci_hi", "z", "pct_fav", "median_net", "p10_net", "p90_net", "worst_net", "mae_median", "mae_p90", "stop_rate", "median_abs_gross", "horizon"] as const;
  const out: Record<string, unknown> = { ...r };
  for (const key of k) out[key] = num(r[key]);
  out["n"] = num(r["n"]) ?? 0; out["n_eff"] = num(r["n_eff"]) ?? 0; out["cost_bps"] = num(r["cost_bps"]) ?? 0;
  return out as unknown as StatsRow;
}

/** Veredito exibido = regra (§5) filtrada pelo que a calibração fora da amostra comprovou (§7). */
export function displayVerdict(ruleVerdict: string | null, confidence: string | null, status: PowerStatus | null): DisplayVerdict {
  if (!status || status === "sem_poder") return { key: "sem_poder", label: "Sem poder preditivo comprovado", ruleVerdict,
    explanation: "No walk-forward fora da amostra, o veredito desta combinação (mercado × horizonte × direção) não separou resultados melhores de piores. Use só as estatísticas descritivas abaixo." };
  if (confidence === "amostra insuficiente") return { key: "neutro", label: "Neutro (amostra insuficiente)", ruleVerdict,
    explanation: "Menos de 20 situações parecidas independentes no histórico. Não há base para opinar." };
  if (status === "comprovado_risco") {
    return ruleVerdict === "contra"
      ? { key: "contra", label: "Contra (risco elevado)", ruleVerdict, explanation: "Validado fora da amostra como alerta de risco: situações assim tiveram cauda de perda (10% piores) e excursão contra piores que o restante. Não comprovado como sinal de retorno." }
      : { key: "sem_alerta", label: "Sem alerta de risco", ruleVerdict, explanation: "O alerta de risco (validado fora da amostra) não disparou. Isso NÃO significa retorno acima da média: a parte 'a favor' do veredito não foi comprovada nesta combinação." };
  }
  if (status === "comprovado_retorno" && ruleVerdict === "contra") return { key: "neutro", label: "Neutro", ruleVerdict, explanation: "Só o lado 'a favor' foi comprovado nesta combinação; 'contra' não é exibido." };
  const key = ruleVerdict === "a_favor" ? "a_favor" : ruleVerdict === "contra" ? "contra" : "neutro";
  return { key, label: key === "a_favor" ? "A favor" : key === "contra" ? "Contra" : "Neutro", ruleVerdict, explanation: "Veredito com poder comprovado fora da amostra nesta combinação." };
}

export type MaxLoss = { kind: "valor"; amount: number } | { kind: "pct"; pct: number; capital: number } | null;
export type Risk = {
  entryRef: number; atr: number; stopDistance: number; stopDistancePct: number; stopPrice: number; costPerShare: number;
  maxLoss: number | null; quantity: number | null; lossAtStop: number | null; notional: number | null;
};

/** Stop = 2×ATR14 a partir do último fechamento; quantidade tal que (distância do stop + custo por ação) × qtd ≤ perda máxima. */
export function riskPlan(state: FeatureState, close: number, direction: Direction, costBps: number, maxLoss: MaxLoss): Risk {
  const stopDistance = CONSULTA_ATR_K * state.atr;
  const costPerShare = close * costBps / 1e4;
  const ml = maxLoss == null ? null : maxLoss.kind === "valor" ? maxLoss.amount : maxLoss.capital * maxLoss.pct / 100;
  const valid = ml != null && Number.isFinite(ml) && ml > 0;
  const quantity = valid ? Math.floor(ml! / (stopDistance + costPerShare)) : null;
  return {
    entryRef: close, atr: state.atr, stopDistance, stopDistancePct: stopDistance / close,
    stopPrice: direction === "compra" ? close - stopDistance : close + stopDistance, costPerShare,
    maxLoss: valid ? ml : null, quantity, lossAtStop: quantity == null ? null : quantity * (stopDistance + costPerShare), notional: quantity == null ? null : quantity * close,
  };
}

/** Custo round-trip como fração do movimento típico (mediana |retorno bruto| em h pregões do próprio ativo). */
export const costShareOfMove = (costBps: number, medianAbsGross: number | null) => (medianAbsGross && medianAbsGross > 0 ? costBps / 1e4 / medianAbsGross : null);
