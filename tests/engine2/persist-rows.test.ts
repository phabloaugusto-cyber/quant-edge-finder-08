import { describe, expect, test } from "bun:test";
import { buildEngine2Row, legReturns, ENGINE2_NO_ENTRY_FINAL_MS, type E2Decision } from "../../src/lib/engine2/persist-rows";

const d = (over: Partial<E2Decision> = {}): E2Decision => ({ id: "s1", assetId: "a1", setupId: "st", setup: "Rompimento", market: "B3", timeframe: "1h", direction: "long", decidedAt: "2026-12-01T14:00:00.000Z", stop: 98, target: 104, outcomeId: "o1", ...over });
const now = Date.parse("2026-12-01T20:00:00.000Z");
const leg = (exit: number | null, maxGap = 0) => ({ entryAt: "2026-12-01T15:00:00.000Z", entry: 100, exitAt: exit === null ? null : "2026-12-01T18:00:00.000Z", exit, reason: exit === null ? null : "alvo", maxGap });

describe("Engine 2.0 persistence rows", () => {
  test("returns: gross, net = gross − policy cost, R", () => {
    const r = legReturns("long", 100, 98, 104, 0.0005);
    expect(r.gross).toBeCloseTo(0.04, 12); expect(r.net).toBeCloseTo(0.0395, 12); expect(r.r).toBeCloseTo(2, 12);
    const s = legReturns("short", 100, 102, 97, 0.0001);
    expect(s.gross).toBeCloseTo(0.03, 12); expect(s.net).toBeCloseTo(0.0299, 12); expect(s.r).toBeCloseTo(1.5, 12);
    expect(legReturns("long", 100, 98, null, 0.0005).net).toBeNull();
  });
  test("allowed decision: both legs, closed when E2 exits", () => {
    const row = buildEngine2Row({ decision: d(), mode: "intraday", leg1: leg(99), leg2: leg(104), leg1Expected: true, costRate: 0.0005, nowMs: now });
    expect(row.e2_allowed).toBe(true); expect(row.e2_block_reason).toBeNull(); expect(row.status).toBe("closed");
    expect(row.exit1_price).toBe(99); expect(row.exit2_price).toBe(104);
    expect(row.net_ret1).toBeCloseTo(-0.0105, 12); expect(row.net_ret2).toBeCloseTo(0.0395, 12);
    expect(row.cost_rate_round_trip).toBe(0.0005); expect(row.is_in_sample).toBe(false); expect(row.outcome_id).toBe("o1");
  });
  test("open while E2 leg has no exit", () => {
    expect(buildEngine2Row({ decision: d(), mode: "swing", leg1: leg(null), leg2: leg(null), leg1Expected: true, costRate: 0.0005, nowMs: now }).status).toBe("open");
  });
  test("blocked setup keeps the E1 counterfactual and no E2 exit", () => {
    const row = buildEngine2Row({ decision: d({ setup: "Continuação de tendência" }), mode: "intraday", leg1: leg(104), leg2: null, leg1Expected: true, costRate: 0.0005, nowMs: now });
    expect(row.e2_allowed).toBe(false); expect(row.e2_block_reason).toBe("setup_blocked");
    expect(row.exit2_price).toBeNull(); expect(row.net_ret2).toBeNull(); expect(row.exit1_price).toBe(104); expect(row.status).toBe("closed");
  });
  test("swing with overnight gap above limit is excluded", () => {
    const row = buildEngine2Row({ decision: d(), mode: "swing", leg1: leg(104, 0.3), leg2: leg(104, 0.3), leg1Expected: true, costRate: 0.0005, nowMs: now });
    expect(row.status).toBe("excluded"); expect(row.e2_block_reason).toBe("overnight_gap_gt_limit"); expect(row.max_gap_pct).toBeCloseTo(30, 10);
  });
  test("no entry: open while recent, excluded after the final window", () => {
    expect(buildEngine2Row({ decision: d(), mode: "intraday", leg1: null, leg2: null, leg1Expected: true, costRate: 0.0005, nowMs: now }).status).toBe("open");
    const late = Date.parse("2026-12-01T14:00:00.000Z") + ENGINE2_NO_ENTRY_FINAL_MS + 1;
    expect(buildEngine2Row({ decision: d(), mode: "intraday", leg1: null, leg2: null, leg1Expected: true, costRate: 0.0005, nowMs: late }).status).toBe("excluded");
  });
  test("US blocked decision without E1 simulation is closed immediately", () => {
    const row = buildEngine2Row({ decision: d({ market: "US", timeframe: "15m", setup: "Continuação de tendência" }), mode: "intraday", leg1: null, leg2: null, leg1Expected: false, costRate: 0.0001, nowMs: now });
    expect(row.status).toBe("closed"); expect(row.rule_params.us_from_minute_ny).toBe(600);
  });
});
