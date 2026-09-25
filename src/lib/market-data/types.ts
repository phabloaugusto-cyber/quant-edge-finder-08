// Camada de abstração de provedores de dados de mercado.
// Os motores de análise consomem SEMPRE estes tipos — nunca o formato bruto
// de uma API específica. Trocar de provedor = implementar MarketDataProvider.

export type IngestTimeframe = "1m" | "5m" | "15m" | "1h" | "1d";

export const TIMEFRAME_MINUTES: Record<IngestTimeframe, number> = {
  "1m": 1,
  "5m": 5,
  "15m": 15,
  "1h": 60,
  "1d": 1440,
};

export interface RawCandle {
  /** ISO timestamp de abertura do candle (UTC) */
  ts: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface FetchCandlesParams {
  /** Símbolo no formato do provedor (ex.: PETR4.SA) */
  providerSymbol: string;
  timeframe: IngestTimeframe;
  /** Quantidade aproximada de dias de histórico desejada */
  lookbackDays: number;
}

export interface MarketDataProvider {
  code: string;
  name: string;
  supports(timeframe: IngestTimeframe): boolean;
  /** Converte o símbolo interno (B3) para o formato do provedor. */
  toProviderSymbol(symbol: string): string;
  fetchCandles(params: FetchCandlesParams): Promise<RawCandle[]>;
}

export interface GapInfo {
  from: string;
  to: string;
  missing: number;
}

export type DataQuality = "ok" | "stale" | "gap" | "error" | "unknown";
