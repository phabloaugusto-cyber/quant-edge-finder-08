// Read-only time-of-day shadow over recorded US trades; never changes official entries.
import { usClock } from "./live-policy";

export const HOUR_SHADOW_SCENARIOS = [
  { key: "official", label: "Oficial · todas (09:45+ NY)", fromMinute: 0 },
  { key: "from10", label: "Shadow 10h · a partir das 10:00 NY", fromMinute: 600 },
  { key: "from11", label: "Shadow 11h · a partir das 11:00 NY", fromMinute: 660 },
] as const;

type ShadowTrade = { selected_at: string; status: string; net_result: number | null };

export function hourShadowSummary(trades: ShadowTrade[]) {
  const closed = trades.filter((t) => t.status === "closed");
  return HOUR_SHADOW_SCENARIOS.map((s) => {
    const rows = closed.filter((t) => usClock(Date.parse(t.selected_at)).minute >= s.fromMinute);
    const nets = rows.map((t) => Number(t.net_result ?? 0));
    return {
      ...s,
      trades: rows.length,
      wins: nets.filter((n) => n > 0).length,
      losses: nets.filter((n) => n < 0).length,
      net: nets.reduce((a, b) => a + b, 0),
    };
  });
}
