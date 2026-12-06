// Registro forward do DIÁRIO dos EUA (Engine 1.0, regras inalteradas).
// O ciclo americano já avalia o 1d uma vez por barra: a chave única
// (ativo, timeframe, generated_at, engine_version) guarda só a 1ª decisão,
// tomada no 1º ciclo após o fechamento de NY. Esta decisão só entra no
// Outcome Engine quando a barra diária já é FINAL (a ingestão da manhã seguinte
// reescreve as 2 últimas barras) E o preço da decisão é igual ao fechamento final.
// Decisão tomada sobre barra depois revisada fica de fora (não vira forward).
export const US_DAILY_FINAL_MIN_AGE_MS = 18 * 3600_000; // fechamento + 18h: já passou a ingestão da manhã seguinte
export const US_DAILY_FINAL_MAX_REL_DIFF = 1e-6;

export type UsDailyFinality = "pending" | "final" | "not_final";

export function usDailyDecisionFinality(x: { generatedAtMs: number; nowMs: number; decisionPrice: number | null; finalClose: number | null }): UsDailyFinality {
  if (x.nowMs - x.generatedAtMs < US_DAILY_FINAL_MIN_AGE_MS) return "pending";
  if (x.decisionPrice == null || x.finalClose == null || !Number.isFinite(x.decisionPrice) || !Number.isFinite(x.finalClose) || x.finalClose <= 0) return "not_final";
  return Math.abs(x.decisionPrice - x.finalClose) / x.finalClose <= US_DAILY_FINAL_MAX_REL_DIFF ? "final" : "not_final";
}

/** Junta listas de candidatos sem repetir id (a base tem prioridade). */
export function mergeById<T extends { id: string }>(base: readonly T[], extra: readonly T[]): T[] {
  const seen = new Set(base.map((r) => r.id));
  const out = [...base];
  for (const r of extra) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    out.push(r);
  }
  return out;
}
