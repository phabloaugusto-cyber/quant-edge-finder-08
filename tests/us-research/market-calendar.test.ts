import { describe, expect, it } from "bun:test";
import { calendarSession } from "../../src/lib/us-research/market-calendar";
import { hourShadowSummary } from "../../src/lib/us-research/hour-shadow";

describe("calendário oficial Alpaca", () => {
  it("feriado (data ausente no calendário) pausa a coleta", () => {
    expect(calendarSession("2026-11-26", 700, [])).toMatchObject({ open: false, reason: "market_closed_day" });
  });
  it("pregão curto de 27/11 pausa após 13:00 NY", () => {
    const cal = [{ date: "2026-11-27", open: "09:30", close: "13:00" }];
    expect(calendarSession("2026-11-27", 780, cal).open).toBe(true);
    expect(calendarSession("2026-11-27", 781, cal)).toMatchObject({ open: false, reason: "outside_calendar_hours" });
  });
});

describe("shadow de horários", () => {
  it("filtra entradas a partir das 10:00 e 11:00 NY", () => {
    const trades = [
      { selected_at: "2026-11-25T14:45:00Z", status: "closed", net_result: -0.9 }, // 09:45 NY
      { selected_at: "2026-11-25T15:15:00Z", status: "closed", net_result: -1.47 }, // 10:15 NY
      { selected_at: "2026-11-25T16:30:00Z", status: "closed", net_result: 2 }, // 11:30 NY
      { selected_at: "2026-11-25T17:00:00Z", status: "open", net_result: null },
    ];
    const [o, a, b] = hourShadowSummary(trades);
    expect(o?.trades).toBe(3);
    expect(a?.trades).toBe(2);
    expect(b?.trades).toBe(1);
    expect(b?.net).toBe(2);
  });
});
