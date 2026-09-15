// ENGINE 1.1 EXPERIMENTAL — camada de proteção metodologicamente isolada.
// Os pesos e os demais fatores continuam idênticos ao Engine 1.0. A única
// diferença é que suporte/resistência são registrados como contexto, sem uma
// penalização genérica enquanto não houver regra validada para a combinação.

import type { IndicatorSnapshot } from "../indicators";
import type { RegimeResult, TimeframeBias } from "../regime";
import type { Direction, SetupStats } from "../setups";
import { computeProtectionScore, type ProtectionResult } from "../scoring";

export const ENGINE_1_1_VERSION = "1.1";
export const SCORE_1_1_CALC_VERSION = "score-1.1";

export interface BarrierContext {
  state: "OBSERVED" | "UNAVAILABLE";
  evidence: "SEM EVIDÊNCIA SUFICIENTE";
  direction: Direction;
  setup: string;
  timeframe: string;
  regime: string;
  barrier: "resistance" | "support";
  distance_atr: number | null;
  generic_penalty_applied: false;
}

const clamp = (value: number) => Math.max(0, Math.min(100, value));

export function computeProtectionScore11(input: {
  snap: IndicatorSnapshot;
  direction: Direction;
  setupCode: string;
  timeframe: string;
  regime: RegimeResult;
  divergence: number;
  marketBias: { bias: TimeframeBias; detail: string } | null;
  setupStats: SetupStats | null;
  weights: Record<string, number>;
  upcomingEvents: { title: string; scheduled_at: string; importance: string }[];
  hasEventCalendar: boolean;
}): { protection: ProtectionResult; barrierContext: BarrierContext } {
  const base = computeProtectionScore(input);
  const barrierFactor = base.adverse.find((factor) => factor.key === "proximity_resistance");
  const adverse = base.adverse.filter(
    (factor) =>
      factor.key !== "proximity_resistance" &&
      !(factor.key === "setup_history" && (input.setupStats?.trades ?? 0) < 10),
  );
  const penaltyWithoutBarrier = adverse.reduce((total, factor) => total + factor.penalty, 0);
  const barrier = input.direction === "long" ? input.snap.high20 : input.snap.low20;
  const distanceAtr =
    barrier !== null && input.snap.atr14 !== null && input.snap.atr14 > 0
      ? Math.abs(barrier - input.snap.close) / input.snap.atr14
      : null;

  return {
    protection: {
      ...base,
      score: Number(clamp(100 - penaltyWithoutBarrier).toFixed(2)),
      adverse,
      notes: [
        ...base.notes,
        barrierFactor
          ? "Barreira próxima registrada em contexto; penalização genérica não aplicada no Engine 1.1."
          : "Contexto de suporte/resistência preservado sem regra genérica adicional no Engine 1.1.",
        input.setupStats && input.setupStats.trades < 10 && (input.setupStats.expectancyR ?? 0) < 0
          ? "Histórico negativo com amostra insuficiente registrado, sem penalização de evidência negativa."
          : "Histórico do setup avaliado pelo limiar congelado de 10 ocorrências.",
      ],
    },
    barrierContext: {
      state: distanceAtr === null ? "UNAVAILABLE" : "OBSERVED",
      evidence: "SEM EVIDÊNCIA SUFICIENTE",
      direction: input.direction,
      setup: input.setupCode,
      timeframe: input.timeframe,
      regime: input.regime.regime,
      barrier: input.direction === "long" ? "resistance" : "support",
      distance_atr: distanceAtr === null ? null : Number(distanceAtr.toFixed(4)),
      generic_penalty_applied: false,
    },
  };
}