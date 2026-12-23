import { afterEach, describe, expect, mock, test } from "bun:test";

type FakeResponse = { data: unknown; error: { message: string } | null };
type UpsertCapture = { rows: unknown; options: unknown };

let irxSeriesExists = true;
let irxUpserts: UpsertCapture[] = [];
let rebalanceUpserts: UpsertCapture[] = [];
let snapshotUpserts: UpsertCapture[] = [];
let candleQueries: FakeQuery[] = [];

class FakeQuery {
  readonly filters = new Map<string, unknown>();
  operation = "select";
  payload: unknown = null;
  options: unknown = null;
  limitValue: number | null = null;
  orderAscending: boolean | null = null;
  single = false;

  constructor(readonly table: string) {}

  select() { return this; }
  eq(field: string, value: unknown) { this.filters.set(field, value); return this; }
  in(field: string, value: unknown) { this.filters.set(field, value); return this; }
  gte(field: string, value: unknown) { this.filters.set(field, value); return this; }
  not(field: string, operator: string, value: unknown) { this.filters.set(field, { operator, value }); return this; }
  order(_field: string, options: { ascending: boolean }) { this.orderAscending = options.ascending; return this; }
  limit(value: number) { this.limitValue = value; return this; }
  maybeSingle() { this.single = true; return Promise.resolve(this.execute()); }
  upsert(payload: unknown, options: unknown) {
    this.operation = "upsert";
    this.payload = payload;
    this.options = options;
    return Promise.resolve(this.execute());
  }
  then<TResult1 = FakeResponse, TResult2 = never>(
    onfulfilled?: ((value: FakeResponse) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ) {
    return Promise.resolve(this.execute()).then(onfulfilled, onrejected);
  }

  private execute(): FakeResponse {
    if (this.table === "external_series") {
      return { data: irxSeriesExists ? { id: "series-irx" } : null, error: null };
    }
    if (this.table === "external_series_points") {
      if (this.operation === "upsert") {
        irxUpserts.push({ rows: this.payload, options: this.options });
        return { data: this.payload, error: null };
      }
      return {
        data: [
          { ts: "2026-12-18T21:00:00.000Z", value: 4.5 },
          { ts: "2026-12-21T21:00:00.000Z", value: -0.25 },
        ],
        error: null,
      };
    }
    if (this.table === "assets") {
      return {
        data: ["SPY", "QQQ", "IWM", "DIA", "GLD", "TLT"].map((symbol) => ({ id: `id-${symbol}`, symbol })),
        error: null,
      };
    }
    if (this.table === "candles") {
      candleQueries.push(this);
      const assetId = String(this.filters.get("asset_id"));
      const symbol = assetId.replace("id-", "");
      const rows = [];
      for (let time = Date.parse("2025-03-03T00:00:00Z"); time <= Date.parse("2026-12-22T00:00:00Z"); time += 86_400_000) {
        const date = new Date(time);
        if (date.getUTCDay() === 0 || date.getUTCDay() === 6) continue;
        const day = date.toISOString().slice(0, 10);
        rows.push({ ts: `${day}T21:00:00.000Z`, open: 100, close: symbol === "SPY" && day === "2026-12-22" ? 110 : 100 });
      }
      return { data: rows, error: null };
    }
    if (this.table === "v_research_forward_episodes") {
      return {
        data: [{
          setup_code: "L2_03_BB2",
          symbol: "SPY",
          entry_ts: "2026-12-02T14:30:00.000Z",
          exit_ts: "2026-12-03T14:30:00.000Z",
        }],
        error: null,
      };
    }
    if (this.table === "research_monthly_rebalances" && this.operation === "upsert") {
      rebalanceUpserts.push({ rows: this.payload, options: this.options });
      return { data: this.payload, error: null };
    }
    if (this.table === "research_monthly_snapshots" && this.operation === "upsert") {
      snapshotUpserts.push({ rows: this.payload, options: this.options });
      return { data: this.payload, error: null };
    }
    throw new Error(`Consulta não simulada: ${this.table} (${this.operation})`);
  }
}

const supabaseAdmin = { from: (table: string) => new FakeQuery(table) };
mock.module("@/integrations/supabase/client.server", () => ({ supabaseAdmin }));

const { ingestUsIrxSeries } = await import("../../src/lib/us-research/live.server");
const { runL3MonthlyObservation } = await import("../../src/lib/research-setups/l3-monthly.server");
const originalFetch = globalThis.fetch;

function resetFakes() {
  irxSeriesExists = true;
  irxUpserts = [];
  rebalanceUpserts = [];
  snapshotUpserts = [];
  candleQueries = [];
  globalThis.fetch = originalFetch;
}

afterEach(resetFakes);

describe("ingestão automática do ^IRX", () => {
  test("aceita taxa zero e negativa, deduplica pelo dia e ignora pontos inválidos ou futuros", async () => {
    const stamps = [
      Date.parse("2026-12-21T15:00:00Z") / 1000,
      Date.parse("2026-12-21T16:00:00Z") / 1000,
      Date.parse("2026-12-22T15:00:00Z") / 1000,
      Date.parse("2026-12-22T16:00:00Z") / 1000,
      Date.parse("2026-12-23T15:00:00Z") / 1000,
      Date.parse("2026-12-20T15:00:00Z") / 1000,
    ];
    globalThis.fetch = mock(async () => new Response(JSON.stringify({
      chart: { result: [{ timestamp: stamps, indicators: { quote: [{ close: [4, -0.25, 0, null, 3, Number.NaN] }] } }] },
    }), { status: 200 })) as unknown as typeof fetch;

    const result = await ingestUsIrxSeries(Date.parse("2026-12-22T22:00:00Z"));
    expect(result).toEqual({ ok: true, points: 2, lastDay: "2026-12-22", lastValue: 0 });
    expect(irxUpserts).toHaveLength(1);
    const rows = irxUpserts[0]!.rows as Array<{ value: number; ts: string; metadata: { day: string } }>;
    expect(rows.map((row) => row.value)).toEqual([-0.25, 0]);
    expect(rows[0]!.metadata.day).toBe("2026-12-21");
    expect(rows[0]!.ts).toBe("2026-12-21T21:00:00.000Z");
    expect(irxUpserts[0]!.options).toEqual({ onConflict: "series_id,ts" });
  });

  test("informa série ausente sem consultar o Yahoo", async () => {
    irxSeriesExists = false;
    let fetchCalls = 0;
    globalThis.fetch = mock(async () => { fetchCalls++; return new Response(null, { status: 500 }); }) as unknown as typeof fetch;
    expect(await ingestUsIrxSeries()).toEqual({ ok: false, inserted: 0, reason: "series_not_found" });
    expect(fetchCalls).toBe(0);
  });
});

describe("runner de observação mensal do Lote 3", () => {
  test("lê cada ETF separadamente e grava meses base/estresse e os dois snapshots", async () => {
    const now = Date.parse("2026-12-23T12:00:00Z");
    const result = await runL3MonthlyObservation(now);

    expect(result.ok).toBe(true);
    expect(result.asOfDate).toBe("2026-12-22");
    expect(result.irxDate).toBe("2026-12-21");
    expect(result.irxRatePct).toBe(-0.25);
    expect(result.portfolios.map((portfolio) => portfolio.code)).toEqual(["L3_01_FABER_SMA200", "L3_04_INVVOL_TREND"]);
    expect(candleQueries).toHaveLength(6);
    expect(new Set(candleQueries.map((query) => query.filters.get("asset_id"))).size).toBe(6);
    for (const query of candleQueries) {
      expect(query.filters.get("timeframe")).toBe("1d");
      expect(query.filters.get("ts")).toBe("2025-03-01T00:00:00Z");
      expect(query.orderAscending).toBe(true);
      expect(query.limitValue).toBe(2000);
    }

    expect(rebalanceUpserts).toHaveLength(2);
    expect(snapshotUpserts).toHaveLength(2);
    for (const capture of rebalanceUpserts) {
      expect(capture.options).toEqual({ onConflict: "portfolio_code,month_key" });
      const rows = capture.rows as Array<Record<string, unknown>>;
      const current = rows.find((row) => row["month_key"] === "2026-12")!;
      const earlier = rows.find((row) => row["month_key"] === "2026-11")!;
      expect(current["is_live"]).toBe(true);
      expect(earlier["is_live"]).toBe(false);
      expect(current["computed_at"]).toBe("2026-12-23T12:00:00.000Z");
      expect(current["nav_base"]).not.toBeNull();
      expect(current["nav_stress"]).not.toBeNull();
    }
    for (const capture of snapshotUpserts) {
      const row = capture.rows as Record<string, unknown>;
      expect(capture.options).toEqual({ onConflict: "portfolio_code" });
      expect(row["as_of_date"]).toBe("2026-12-22");
      expect(row["current_month"]).toBe("2026-12");
      expect(row["irx_rate_pct"]).toBe(-0.25);
      const currentWeights = row["current_weights"] as Record<string, unknown>;
      expect(currentWeights["signalDate"]).toBe("2026-11-30");
      expect(currentWeights["execDate"]).toBe("2026-12-01");
      const combined = row["combined_70_30"] as { base: Record<string, unknown>; stress: Record<string, unknown> };
      expect(combined.base["tacticalEpisodesCount"]).toBe(1);
      expect(combined.base["wCore"]).toBe(0.7);
      expect(combined.stress["wTactical"]).toBe(0.3);
    }
  });
});
