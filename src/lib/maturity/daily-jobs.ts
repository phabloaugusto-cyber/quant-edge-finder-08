// Quando rodar os jobs diários pós-ciclo (DQ + maturidade): uma vez por dia útil, após 18:30 BRT
// (B3 e EUA fechados). O ciclo das 21:30/21:45 UTC dispara; a 2ª chamada no mesmo dia não roda.
export const DAILY_JOBS_FROM_BRT_MINUTE = 18 * 60 + 30;

export function brtParts(ms: number) {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23" });
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { date: `${p["year"]}-${p["month"]}-${p["day"]}`, minute: Number(p["hour"]) * 60 + Number(p["minute"]), weekday: String(p["weekday"]) };
}

export function shouldRunDailyJobs(nowMs: number, lastCronDate: string | null): boolean {
  const b = brtParts(nowMs);
  if (b.weekday === "Sat" || b.weekday === "Sun") return false;
  if (b.minute < DAILY_JOBS_FROM_BRT_MINUTE) return false;
  return lastCronDate !== b.date;
}
