import { supabase } from "@/integrations/supabase/client";

export type ScoreBands = {
  exceptional: number;
  strong: number;
  moderate: number;
  undefined: number;
};

export const DEFAULT_BANDS: ScoreBands = {
  exceptional: 85,
  strong: 75,
  moderate: 65,
  undefined: 55,
};

export type Classification =
  | "OPORTUNIDADE EXCEPCIONAL"
  | "OPORTUNIDADE FORTE"
  | "OPORTUNIDADE MODERADA / OBSERVAR"
  | "INDEFINIDO"
  | "NÃO OPERAR";

export function classify(score: number, bands: ScoreBands = DEFAULT_BANDS): Classification {
  if (score >= bands.exceptional) return "OPORTUNIDADE EXCEPCIONAL";
  if (score >= bands.strong) return "OPORTUNIDADE FORTE";
  if (score >= bands.moderate) return "OPORTUNIDADE MODERADA / OBSERVAR";
  if (score >= bands.undefined) return "INDEFINIDO";
  return "NÃO OPERAR";
}

export function scoreTone(score: number, bands: ScoreBands = DEFAULT_BANDS) {
  if (score >= bands.strong) return "text-success";
  if (score >= bands.moderate) return "text-primary";
  if (score >= bands.undefined) return "text-warning";
  return "text-destructive";
}

export const REGIME_LABELS: Record<string, string> = {
  strong_uptrend: "Tendência forte de alta",
  moderate_uptrend: "Tendência moderada de alta",
  strong_downtrend: "Tendência forte de baixa",
  moderate_downtrend: "Tendência moderada de baixa",
  sideways: "Mercado lateral",
  low_volatility: "Baixa volatilidade",
  high_volatility: "Alta volatilidade",
  extreme_volatility: "Volatilidade extrema",
  possible_reversal: "Possível reversão",
  undefined: "Mercado indefinido",
};

export const FACTOR_LABELS: Record<string, string> = {
  trend: "Tendência",
  momentum: "Momentum",
  volume: "Volume",
  volatility: "Volatilidade",
  structure: "Estrutura de preço",
  context: "Contexto do mercado",
  setup_history: "Qualidade histórica do setup",
  relative_strength: "Força relativa",
  statistical: "Modelo estatístico",
};

export function fmtNum(value: number | null | undefined, digits = 2) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return "—";
  return Number(value).toLocaleString("pt-BR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function fmtDateTime(value: string | null | undefined) {
  if (!value) return "—";
  return new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

export async function fetchSettings() {
  const { data, error } = await supabase
    .from("system_settings")
    .select("key, value, category, label, description")
    .order("category");
  if (error) throw error;
  return data ?? [];
}

export function settingsMap(rows: Awaited<ReturnType<typeof fetchSettings>>) {
  return Object.fromEntries(rows.map((r) => [r.key, r.value])) as Record<string, unknown>;
}
