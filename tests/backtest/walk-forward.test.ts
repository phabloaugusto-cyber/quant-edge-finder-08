import { describe, expect, test } from "bun:test";
import { buildWindows, computeWindows, grossReturn, meanCi, netReturns, poolStats, summarizeCell, walkForwardSpreads, windowIndexOf, type WfOutcomeRow, type WfParams } from "@/lib/backtest/walk-forward";

const A = "asset-a", B = "asset-b", S1 = "setup-1";
const cost = { policyRt: 0.0005, spreadBaseRt: 0.0003, spreadStressRt: 0.003 };
const costs = { [A]: cost, [B]: cost };
const base: WfParams = { testLenMonths: 12, stepMonths: 12, rangeStart: "2020-01-01T00:00:00.000Z", rangeEnd: "2022-06-30T23:59:59.999Z", warmupBars: 900, embargoBars: 20, nMinWindow: 2, exclusions: [], flagRanges: [] };
function row(o: Partial<WfOutcomeRow>): WfOutcomeRow {
  return { asset_id: A, setup_id: S1, direction: "long", generated_at: "2020-03-02T13:00:00.000Z", exit_ts: "2020-03-10T13:00:00.000Z", status: "closed", episode_role: "primary", entry_price: 100, exit_price: 102, result_r: 1, decision_status: "OBSERVAR", source: "signal", candles_available: 900, ...o };
}

describe("janelas (fronteiras)", () => {
  test("blocos anuais consecutivos [start,end) e última parcial", () => {
    const w = buildWindows(base.rangeStart, base.rangeEnd, 12, 12);
    expect(w.map((x) => [x.start.slice(0, 10), x.end.slice(0, 10), x.partial])).toEqual([
      ["2020-01-01", "2021-01-01", false],
      ["2021-01-01", "2022-01-01", false],
      ["2022-01-01", "2023-01-01", true],
    ]);
  });
  test("instante exatamente no fim pertence à janela seguinte", () => {
    const w = buildWindows(base.rangeStart, base.rangeEnd, 12, 12);
    expect(windowIndexOf(w, "2020-12-31T23:59:59.999Z")).toBe(0);
    expect(windowIndexOf(w, "2021-01-01T00:00:00.000Z")).toBe(1);
    expect(windowIndexOf(w, "2019-12-31T23:59:59.999Z")).toBe(-1);
  });
  test("janelas de 36 meses", () => {
    const w = buildWindows("1996-01-01T00:00:00Z", "2026-12-04T23:59:59Z", 36, 36);
    expect(w.length).toBe(11);
    expect(w[10]!.start.slice(0, 10)).toBe("2026-01-01");
    expect(w[10]!.partial).toBe(true);
  });
});

describe("purga/embargo e episódios", () => {
  test("operação cuja saída cruza o fim da janela é purgada e contada", () => {
    const rows = [
      row({ generated_at: "2020-12-20T13:00:00.000Z", exit_ts: "2021-01-05T13:00:00.000Z" }),
      row({ generated_at: "2020-12-01T13:00:00.000Z", exit_ts: "2020-12-15T13:00:00.000Z" }),
      row({ generated_at: "2020-11-01T13:00:00.000Z", exit_ts: "2020-11-09T13:00:00.000Z", exit_price: 98 }),
    ];
    const [w] = computeWindows(rows, costs, base);
    expect(w!.n_independent).toBe(3);
    expect(w!.n_crosses_boundary).toBe(1);
    expect(w!.n_embargo_dropped).toBe(1);
    expect(w!.n_closed).toBe(2);
  });
  test("saída exatamente no fim da janela também é purgada", () => {
    const rows = [row({ generated_at: "2020-12-20T13:00:00.000Z", exit_ts: "2021-01-01T00:00:00.000Z" }), row({}), row({ generated_at: "2020-05-04T13:00:00.000Z", exit_ts: "2020-05-08T13:00:00.000Z" })];
    const [w] = computeWindows(rows, costs, base);
    expect(w!.n_embargo_dropped).toBe(1);
    expect(w!.n_closed).toBe(2);
  });
  test("continuação nunca conta; duplicata do mesmo sinal conta uma vez; aquecimento exclui", () => {
    const rows = [
      row({}),
      row({}), // duplicata exata (mesmo ativo/direção/instante)
      row({ episode_role: "continuation", generated_at: "2020-03-03T13:00:00.000Z" }),
      row({ asset_id: B, generated_at: "2020-04-01T13:00:00.000Z", exit_ts: "2020-04-08T13:00:00.000Z" }),
      row({ asset_id: B, generated_at: "2020-06-01T13:00:00.000Z", candles_available: 899 }),
      row({ source: "rejected", generated_at: "2020-07-01T13:00:00.000Z" }),
    ];
    const [w] = computeWindows(rows, costs, base);
    expect(w!.n_raw).toBe(4); // 2 primárias iguais + continuação + B (aquecimento e rejeitado fora)
    expect(w!.n_independent).toBe(2);
    expect(w!.n_closed).toBe(2);
    expect(w!.n_assets).toBe(2);
  });
  test("exclusão por período (volume zero) remove e sinaliza", () => {
    const p = { ...base, exclusions: [{ assetId: B, before: "2021-01-01T00:00:00Z", flag: "VOL0_EXCLUDED" }] };
    const rows = [row({}), row({ generated_at: "2020-05-04T13:00:00.000Z", exit_ts: "2020-05-08T13:00:00.000Z" }), row({ asset_id: B, generated_at: "2020-04-01T13:00:00.000Z" })];
    const [w] = computeWindows(rows, costs, p);
    expect(w!.n_excluded).toBe(1);
    expect(w!.n_independent).toBe(2);
    expect(w!.data_flags).toContain("VOL0_EXCLUDED");
  });
  test("faixa sinalizada (BOVA11 26/10) marca a janela sem excluir", () => {
    const p = { ...base, flagRanges: [{ assetId: A, from: "2020-03-01T00:00:00Z", to: "2020-03-31T00:00:00Z", flag: "SUSPECT_PRINT" }] };
    const [w] = computeWindows([row({}), row({ generated_at: "2020-05-04T13:00:00.000Z", exit_ts: "2020-05-08T13:00:00.000Z" })], costs, p);
    expect(w!.data_flags).toContain("SUSPECT_PRINT");
    expect(w!.n_closed).toBe(2);
  });
  test("janela com N abaixo do mínimo é inválida (LOW_N)", () => {
    const [w] = computeWindows([row({})], costs, base);
    expect(w!.window_valid).toBe(false);
    expect(w!.data_flags).toContain("LOW_N");
  });
});

describe("custos", () => {
  test("retorno bruto long/short", () => {
    expect(grossReturn({ direction: "long", entry_price: 100, exit_price: 102 })).toBeCloseTo(0.02, 12);
    expect(grossReturn({ direction: "short", entry_price: 100, exit_price: 102 })).toBeCloseTo(-0.02, 12);
    expect(grossReturn({ direction: "long", entry_price: 100, exit_price: null })).toBeNull();
  });
  test("base = política + spread base; estresse = 2x política + spread de estresse", () => {
    const n = netReturns(0.02, cost);
    expect(n.base).toBeCloseTo(0.02 - 0.0005 - 0.0003, 12);
    expect(n.stress).toBeCloseTo(0.02 - 0.001 - 0.003, 12);
  });
  test("política B3 medida não soma spread base nem de estresse novamente", () => {
    const spreads = walkForwardSpreads("B3", 0.00252, 0.0003, 0.003);
    expect(spreads).toEqual({ spreadBaseRt: 0, spreadStressRt: 0 });
    const n = netReturns(0.02, { policyRt: 0.00252, ...spreads });
    expect(n.base).toBeCloseTo(0.02 - 0.00252, 12);
    expect(n.stress).toBeCloseTo(0.02 - 2 * 0.00252, 12);
    expect(walkForwardSpreads("US", 0.0001948, 0.0000948, 0.000845)).toEqual({ spreadBaseRt: 0.0000948, spreadStressRt: 0.000845 });
  });
  test("custos aplicados na janela com política e spread separados", () => {
    const us = { policyRt: 0.0001, spreadBaseRt: 0.0000948, spreadStressRt: 0.000845 };
    const rows = [row({}), row({ generated_at: "2020-05-04T13:00:00.000Z", exit_ts: "2020-05-08T13:00:00.000Z", exit_price: 99 })];
    const [w] = computeWindows(rows, { [A]: us }, base);
    expect(w!.gross_mean_pct).toBeCloseTo(0.5, 9); // (2% - 1%)/2
    expect(w!.net_policy_mean_pct).toBeCloseTo(0.5 - (0.0001 + 0.0000948) * 100, 9);
    expect(w!.net_stress_mean_pct).toBeCloseTo(0.5 - (0.0002 + 0.000845) * 100, 9);
  });
});

describe("estatística", () => {
  test("IC 95% e combinação exata de janelas", () => {
    const xs = [1, 2, 3, 4, 5, 6];
    const all = meanCi(xs);
    const pooled = poolStats([meanCi([1, 2, 3]), meanCi([4, 5, 6])]);
    expect(pooled.n).toBe(6);
    expect(pooled.mean!).toBeCloseTo(all.mean!, 12);
    expect(pooled.sd!).toBeCloseTo(all.sd!, 12);
    expect(pooled.lo!).toBeCloseTo(all.lo!, 12);
  });
  test("resumo da célula conta janelas válidas e positivas", () => {
    const rows = [
      row({}), row({ generated_at: "2020-05-04T13:00:00.000Z", exit_ts: "2020-05-08T13:00:00.000Z" }),
      row({ generated_at: "2021-03-01T13:00:00.000Z", exit_ts: "2021-03-05T13:00:00.000Z", exit_price: 97 }),
      row({ generated_at: "2021-05-03T13:00:00.000Z", exit_ts: "2021-05-07T13:00:00.000Z", exit_price: 97 }),
    ];
    const s = summarizeCell(computeWindows(rows, costs, base));
    expect(s.n_windows_valid).toBe(2);
    expect(s.n_windows_pos).toBe(1);
    expect(s.n_closed).toBe(4);
  });
});
