export type EvidenceLabel =
  | "EVIDÊNCIA PROMISSORA"
  | "EVIDÊNCIA FRACA"
  | "SEM EVIDÊNCIA CLARA"
  | "EVIDÊNCIA EM SENTIDO OPOSTO"
  | "DADOS INSUFICIENTES";

export type ReplicationLabel =
  | "replicado no OOS"
  | "não replicado no OOS"
  | "sinal contrário no OOS"
  | "insuficiente no OOS";

export interface DiagnosticMetrics {
  n: number;
  avgR: number | null;
  expectancy: number | null;
  winRate: number | null;
  opportunityReturn: number | null;
  assetReturn: number | null;
  incrementalAsset: number | null;
  bovaReturn: number | null;
  incrementalBova: number | null;
  mae: number | null;
  mfe: number | null;
  benchmarkN: number;
  bovaN: number;
  incrementalAssetCiLow: number | null;
  incrementalAssetCiHigh: number | null;
  incrementalBovaCiLow: number | null;
  incrementalBovaCiHigh: number | null;
  smallSample: boolean;
}

export interface DiagnosticGroup {
  key: string;
  development: DiagnosticMetrics;
  oos: DiagnosticMetrics;
}

export interface DiagnosticSection {
  key: string;
  title: string;
  description: string;
  classification: EvidenceLabel;
  replication: ReplicationLabel;
  groups: DiagnosticGroup[];
  omittedSmallGroups?: number;
}

export interface ScoreRelationship {
  label: string;
  developmentCorrelationR: number | null;
  developmentCorrelationIncrementalAsset: number | null;
  developmentCorrelationIncrementalBova: number | null;
  oosCorrelationR: number | null;
  oosCorrelationIncrementalAsset: number | null;
  oosCorrelationIncrementalBova: number | null;
}

export type IntradayPatternStatus = "CANDIDATO PARA ACOMPANHAMENTO FUTURO" | "DESCRITIVO" | "SEM EVIDÊNCIA";

export interface IntradayPatternMetrics {
  n: number;
  wins: number;
  losses: number;
  winRate: number | null;
  avgR: number | null;
  grossProfit: number;
  estimatedCosts: number;
  netProfit: number;
  ownAssetProfit: number | null;
  bovaProfit: number | null;
  incrementalOwnAsset: number | null;
  incrementalBova: number | null;
  dominantAsset: string | null;
  dominantAssetShare: number | null;
  smallSample: boolean;
  status: IntradayPatternStatus;
}

export interface IntradayPatternGroup {
  key: string;
  metrics: IntradayPatternMetrics;
}

export interface IntradayPatternSection {
  key: string;
  title: string;
  description: string;
  groups: IntradayPatternGroup[];
}

export interface IntradayTimeframeStudy {
  timeframe: "1h" | "15m";
  developmentN: number;
  oosN: number;
  winners: number;
  losses: number;
  sections: IntradayPatternSection[];
}

export interface DiscriminationReport {
  generatedAt: string;
  run: {
    id: string;
    label: string;
    engineVersion: string;
    periodStart: string;
    periodEnd: string;
    oosStart: string;
  };
  sample: {
    rawSignals: number;
    independent: number;
    completed: number;
    development: number;
    oos: number;
    continuations: number;
    overlapping: number;
    benchmarkCoverage: number;
    bovaCoverage: number;
    ibovAvailable: boolean;
    largestAssetShare: number;
    largestTimeframeShare: number;
  };
  audit: {
    decisionsBeforeCandle: number;
    observationsBeforeDecision: number;
    outcomesBeforeSignal: number;
    indicatorsAfterSignal: number;
    unlinkedRecords: number;
    passed: boolean;
  };
  factors: DiagnosticSection[];
  interactions: DiagnosticSection[];
  priorityGroups: DiagnosticSection[];
  signalResearch: {
    registeredAt: string;
    lookbackBars: number;
    summary: string;
    relativeStrengthCoverage: number;
    hypotheses: DiagnosticSection[];
  };
  winningPatterns: {
    costPct: number;
    capitalPerOccurrence: number;
    summary: string;
    studies: IntradayTimeframeStudy[];
  };
  approvals: DiagnosticSection;
  scores: ScoreRelationship[];
  unavailableFactors: string[];
  criteria: string[];
  limitations: string[];
}