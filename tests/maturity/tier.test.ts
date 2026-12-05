import { describe, expect, test } from "bun:test";
import { computeUsageTier, holdoutFailures, posteriorForward, type HoldoutCell, type TierInput } from "../../src/lib/maturity/tier";

const H: HoldoutCell = { n: 89, baseMeanPct: 1.014, baseSdPct: 3.68, holmPBase: 0.0373, stressCiLoPct: 0.153, firstHalfMeanPct: 0.607, secondHalfMeanPct: 1.673, cutoffDate: "2022-09-30" };
const base: TierInput = { stage: "em_observacao", nFwd: 0, fwdMeanPct: null, fwdCiLoPct: null, dqBlocked: false, forwardTracked: true, holdout: H };

describe("faixas de uso (fast-track)", () => {
  test("sem hold-out -> pesquisa", () => {
    expect(computeUsageTier({ ...base, holdout: null }).tier).toBe("pesquisa");
  });
  test("cada critério do hold-out reprova sozinho", () => {
    expect(holdoutFailures(H)).toEqual([]);
    expect(computeUsageTier({ ...base, holdout: { ...H, holmPBase: 0.05 } }).tier).toBe("pesquisa");
    expect(computeUsageTier({ ...base, holdout: { ...H, stressCiLoPct: -0.128 } }).tier).toBe("pesquisa");
    expect(computeUsageTier({ ...base, holdout: { ...H, firstHalfMeanPct: -0.1 } }).tier).toBe("pesquisa");
    expect(computeUsageTier({ ...base, holdout: { ...H, secondHalfMeanPct: null } }).tier).toBe("pesquisa");
    expect(computeUsageTier({ ...base, holdout: { ...H, stressCiLoPct: -0.128 } }).reason).toContain("estresse");
  });
  test("hold-out aprovado e N forward < 10 -> pré-piloto com progresso", () => {
    const r = computeUsageTier({ ...base, nFwd: 3, fwdMeanPct: 2, fwdCiLoPct: -1 });
    expect(r.tier).toBe("pre_piloto");
    expect(r.fwdProgress).toBe(3);
    expect(r.reason).toContain("3/10");
  });
  test("sem registro forward avisa que o progresso não avança", () => {
    expect(computeUsageTier({ ...base, forwardTracked: false }).reason).toContain("não avança");
  });
  test("qualidade de dado bloqueia", () => {
    expect(computeUsageTier({ ...base, dqBlocked: true }).tier).toBe("pesquisa");
  });
  test("forward consistente -> piloto; inconsistente -> pesquisa", () => {
    const ok = computeUsageTier({ ...base, nFwd: 12, fwdMeanPct: 1.2, fwdCiLoPct: -0.2 });
    expect(ok.tier).toBe("piloto");
    expect(ok.posteriorLoPct).toBeGreaterThan(0);
    const bad = computeUsageTier({ ...base, nFwd: 12, fwdMeanPct: -2.5, fwdCiLoPct: -4.5 });
    expect(bad.tier).toBe("pesquisa");
    expect(bad.posteriorLoPct).toBeLessThanOrEqual(0);
    // forward fraco (IC largo) não basta: o prior inflado sozinho não passa
    expect(computeUsageTier({ ...base, nFwd: 12, fwdMeanPct: 0.9, fwdCiLoPct: -1.1 }).tier).toBe("pesquisa");
  });
  test("posterior: prior inflado ×4 e forward com peso pela precisão", () => {
    const p = posteriorForward(H, 12, 0.9, -1.1);
    expect(p).not.toBeNull();
    const priorVar = (4 * 3.68 ** 2) / 89, likVar = (2 / 1.96) ** 2, post = 1 / (1 / priorVar + 1 / likVar);
    expect(p?.meanPct ?? 0).toBeCloseTo(post * (1.014 / priorVar + 0.9 / likVar), 10);
    expect(posteriorForward(H, 1, 0.9, -1.1)).toBeNull();
  });
  test("maduro -> pleno; maduro com DQ bloqueado não é pleno", () => {
    expect(computeUsageTier({ ...base, stage: "maduro", holdout: null }).tier).toBe("pleno");
    expect(computeUsageTier({ ...base, stage: "maduro", holdout: null, dqBlocked: true }).tier).toBe("pesquisa");
  });
});
