import { describe, expect, test } from "bun:test";
import { indexMaturity, isProminent, maturityKey, maturityTag, sortMaturity, summarizeEngine2 } from "../../src/lib/maturity/stage";

describe("maturity stage helpers", () => {
  test("labels and research flag", () => {
    expect(maturityTag("candidato")).toMatchObject({ label: "Candidato", research: false });
    expect(maturityTag("maduro")).toMatchObject({ label: "Maduro", research: false });
    for (const s of ["embrionario", "em_observacao", "inconclusivo", "degradado"]) expect(maturityTag(s).research).toBe(true);
    expect(maturityTag(null)).toMatchObject({ label: "Sem maturidade", research: true });
    expect(maturityTag("xyz").stage).toBeNull();
    expect(isProminent("candidato")).toBe(true); expect(isProminent("inconclusivo")).toBe(false);
  });
  test("index by setup × engine × market × timeframe", () => {
    const idx = indexMaturity([{ setup_id: "s", engine_version: "1.0", market: "B3", timeframe: "1d", stage: "candidato" }]);
    expect(idx.get(maturityKey("s", "1.0", "B3", "1d"))?.stage).toBe("candidato");
    expect(idx.get(maturityKey("s", "1.0", "B3", "1h"))).toBeUndefined();
  });
  test("prominent first", () => {
    const rows = sortMaturity([
      { stage: "inconclusivo", n_hist: 900, market: "B3", timeframe: "1d", setup_code: "A" },
      { stage: "candidato", n_hist: 300, market: "B3", timeframe: "1d", setup_code: "B" },
      { stage: "degradado", n_hist: 50, market: "US", timeframe: "1d", setup_code: "C" },
    ]);
    expect(rows.map((r) => r.setup_code)).toEqual(["B", "A", "C"]);
  });
  test("engine 2.0 comparison summary", () => {
    const s = summarizeEngine2([
      { market: "B3", mode: "intraday", e2_allowed: false, e2_block_reason: "setup_blocked", status: "closed", net_ret1: -0.01, net_ret2: null },
      { market: "B3", mode: "intraday", e2_allowed: true, e2_block_reason: null, status: "closed", net_ret1: 0.02, net_ret2: "0.03" },
      { market: "B3", mode: "intraday", e2_allowed: true, e2_block_reason: null, status: "open", net_ret1: null, net_ret2: null },
      { market: "B3", mode: "intraday", e2_allowed: true, e2_block_reason: "overnight_gap_gt_limit", status: "excluded", net_ret1: 0.5, net_ret2: 0.5 },
    ]);
    expect(s.length).toBe(1);
    const g = s[0];
    if (!g) throw new Error("Missing summary group");
    expect(g.decisions).toBe(4); expect(g.allowed).toBe(3); expect(g.blocked).toBe(1); expect(g.agreementPct).toBeCloseTo(75, 10);
    expect(g.blockedBy).toEqual({ setup_blocked: 1, overnight_gap_gt_limit: 1 });
    expect(g.open).toBe(1); expect(g.excluded).toBe(1);
    expect(g.e1.n).toBe(2); expect(g.e1.meanPct).toBeCloseTo(0.5, 10);
    expect(g.e2.n).toBe(1); expect(g.e2.meanPct).toBeCloseTo(3, 10);
    expect(g.avoidedByE2.n).toBe(1); expect(g.avoidedByE2.meanPct).toBeCloseTo(-1, 10);
  });
});
