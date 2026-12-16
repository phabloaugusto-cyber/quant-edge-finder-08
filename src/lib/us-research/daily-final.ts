// Registro forward do DIÁRIO dos EUA (Engine 1.0, regras inalteradas).
// O ciclo americano já avalia o 1d uma vez por barra: a chave única
// (ativo, timeframe, generated_at, engine_version) guarda só a 1ª decisão,
// tomada no 1º ciclo após o fechamento de NY. Esta decisão só entra no
// Outcome Engine quando a barra diária já é FINAL E o preço da decisão é igual
// ao fechamento final. Decisão tomada sobre barra depois revisada fica de fora.
//
// Barra FINAL: a ingestão americana reescreve as 2 últimas barras diárias fechadas
// (recent-overwrite, diário US). Logo a barra só deixa de mudar quando já existem
// 2 barras diárias MAIS NOVAS gravadas (ou, se a série parar, depois de 5 dias).
export const US_DAILY_FINAL_MIN_AGE_MS = 18 * 3600_000; // fechamento + 18h
export const US_DAILY_REWRITE_TAIL_BARS = 2;
export const US_DAILY_FINAL_FALLBACK_AGE_MS = 5 * 86400_000;
// Medição de 34 decisões: 26 idênticas e vão entre 1,74 e 4,70 bps; tolerância de 2 bps.
export const US_DAILY_FINAL_MAX_DIFF_BPS = 2;
export const US_DAILY_FINAL_MAX_REL_DIFF = US_DAILY_FINAL_MAX_DIFF_BPS / 10_000;
export const US_DAILY_RULE_VERSION = "us-daily-final-3";

export type UsDailyFinality = "pending" | "final" | "not_final";

/** A barra diária já não pode mais ser reescrita pela ingestão? */
export function usDailyBarIsFinal(x: { barMs: number; nowMs: number; newerBars: number }): boolean {
  const age = x.nowMs - x.barMs;
  if (age < US_DAILY_FINAL_MIN_AGE_MS) return false;
  return x.newerBars >= US_DAILY_REWRITE_TAIL_BARS || age >= US_DAILY_FINAL_FALLBACK_AGE_MS;
}

export function usDailyDecisionFinality(x: { generatedAtMs: number; nowMs: number; newerBars: number; decisionPrice: number | null; finalClose: number | null }): UsDailyFinality {
  if (!usDailyBarIsFinal({ barMs: x.generatedAtMs, nowMs: x.nowMs, newerBars: x.newerBars })) return "pending";
  if (x.decisionPrice == null || x.finalClose == null || !Number.isFinite(x.decisionPrice) || !Number.isFinite(x.finalClose) || x.finalClose <= 0) return "not_final";
  return Math.abs(x.decisionPrice - x.finalClose) / x.finalClose <= US_DAILY_FINAL_MAX_REL_DIFF ? "final" : "not_final";
}

/** Quantas barras (ts em ms, qualquer ordem) são mais novas que barMs. */
export function countNewerBars(tsMs: readonly number[], barMs: number): number {
  let n = 0;
  for (const t of tsMs) if (t > barMs) n += 1;
  return n;
}

export type UsDailyBarStatus = "sem_candidato" | "nao_avaliado" | "registrado" | "excluido_barra_revisada" | "aguardando_inscricao";

export function usDailyBarWasEvaluated(x: { barMs: number; nextBarMs: number | null; nowMs: number; runStartsMs: readonly number[] }): boolean {
  return x.runStartsMs.some((t) => t >= x.barMs && t < (x.nextBarMs ?? x.nowMs));
}

/**
 * Situação de uma barra diária FINAL no registro forward.
 * sem_candidato = houve ciclo americano com sucesso enquanto esta era a barra diária mais recente e não houve decisão;
 * nao_avaliado = nenhum ciclo nesse intervalo;
 * aguardando_inscricao = há decisão final ainda não inscrita (o próximo ciclo inscreve).
 */
export function classifyUsDailyBar(x: { evaluated: boolean; decisions: readonly { finality: UsDailyFinality; enrolled: boolean }[] }): UsDailyBarStatus {
  if (!x.decisions.length) return x.evaluated ? "sem_candidato" : "nao_avaliado";
  if (x.decisions.some((d) => d.enrolled)) return "registrado";
  if (x.decisions.every((d) => d.finality === "not_final")) return "excluido_barra_revisada";
  return "aguardando_inscricao";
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
