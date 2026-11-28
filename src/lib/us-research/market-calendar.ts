// Interprets Alpaca's official /v2/calendar day so collection pauses quietly on holidays and early closes.
export type AlpacaCalendarDay = { date: string; open: string; close: string };

const toMinute = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

export function calendarSession(day: string, minute: number, calendar: AlpacaCalendarDay[]) {
  const entry = calendar.find((c) => c.date === day);
  if (!entry) return { open: false as const, reason: "market_closed_day" as const };
  const openMin = toMinute(entry.open);
  const closeMin = toMinute(entry.close);
  if (minute < openMin || minute > closeMin) return { open: false as const, reason: "outside_calendar_hours" as const, openMin, closeMin };
  return { open: true as const, openMin, closeMin };
}
