import {
  TIMEFRAME_MINUTES,
  type FetchCandlesParams,
  type IngestTimeframe,
  type MarketDataProvider,
  type RawCandle,
} from "./types";

// Provedor gratuito, sem chave de API, com cobertura da B3 (sufixo .SA) e
// suporte a intradiário (5m/15m/60m) e diário. Escolhido para a fase de
// validação por custo zero e ausência de cadastro; a interface
// MarketDataProvider permite trocar por brapi.dev / provedor pago depois.

const INTERVAL: Record<IngestTimeframe, string> = {
  "1m": "1m",
  "5m": "5m",
  "15m": "15m",
  "1h": "60m",
  "1d": "1d",
};

function rangeFor(days: number): string {
  if (days <= 5) return "5d";
  if (days <= 30) return "1mo";
  if (days <= 90) return "3mo";
  if (days <= 180) return "6mo";
  if (days <= 365) return "1y";
  return "2y";
}

interface YahooChartResponse {
  chart?: {
    error?: { code?: string; description?: string } | null;
    result?: Array<{
      timestamp?: number[];
      indicators?: {
        quote?: Array<{
          open?: (number | null)[];
          high?: (number | null)[];
          low?: (number | null)[];
          close?: (number | null)[];
          volume?: (number | null)[];
        }>;
      };
    }>;
  };
}

export const yahooProvider: MarketDataProvider = {
  code: "yahoo_finance",
  name: "Yahoo Finance (chart API)",

  supports(timeframe) {
    return timeframe in INTERVAL;
  },

  toProviderSymbol(symbol) {
    if (symbol === "IBOV") return "^BVSP";
    return symbol.endsWith(".SA") ? symbol : `${symbol}.SA`;
  },

  async fetchCandles({ providerSymbol, timeframe, lookbackDays }: FetchCandlesParams): Promise<RawCandle[]> {
    const url =
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(providerSymbol)}` +
      `?interval=${INTERVAL[timeframe]}&range=${rangeFor(lookbackDays)}&includePrePost=false`;

    const res = await fetch(url, {
      headers: {
        "user-agent": "Mozilla/5.0 (compatible; QuantTerminal/1.0)",
        accept: "application/json",
      },
    });

    if (!res.ok) {
      throw new Error(`Provedor respondeu ${res.status} para ${providerSymbol} (${timeframe})`);
    }

    const json = (await res.json()) as YahooChartResponse;
    if (json.chart?.error) {
      throw new Error(
        `Provedor recusou ${providerSymbol}: ${json.chart.error.description ?? json.chart.error.code ?? "erro desconhecido"}`,
      );
    }

    const result = json.chart?.result?.[0];
    const stamps = result?.timestamp ?? [];
    const q = result?.indicators?.quote?.[0];
    if (!q || stamps.length === 0) return [];

    const candles: RawCandle[] = [];
    const stepMs = TIMEFRAME_MINUTES[timeframe] * 60_000;
    const nowMs = Date.now();
    for (let i = 0; i < stamps.length; i++) {
      const open = q.open?.[i];
      const high = q.high?.[i];
      const low = q.low?.[i];
      const close = q.close?.[i];
      const stamp = stamps[i];
      // Candles incompletos do provedor são descartados — nunca preenchidos
      // com valores estimados.
      if (
        stamp == null ||
        open == null ||
        high == null ||
        low == null ||
        close == null ||
        !Number.isFinite(open) ||
        !Number.isFinite(close)
      ) {
        continue;
      }
      // O provedor ocasionalmente devolve OHLC zerado (barra placeholder do dia
      // corrente). Preços não positivos ou inconsistentes distorcem o True Range
      // e nunca podem entrar no banco.
      if (
        open <= 0 ||
        high <= 0 ||
        low <= 0 ||
        close <= 0 ||
        high < low ||
        close > high ||
        close < low ||
        open > high ||
        open < low
      ) {
        continue;
      }
      // PREENCHIMENTO DO PROVEDOR: quando a barra intradiária não é entregue,
      // o Yahoo devolve uma barra "achatada" (OHLC idênticos) com volume 0,
      // repetindo o último preço. Isso não é negócio real — é dado AUSENTE.
      // Entrar no banco contaminaria True Range, ATR, retornos e volume
      // relativo. Tratamos como candle não entregue (vira gap na série).
      const vol = Number(q.volume?.[i] ?? 0);
      if (
        timeframe !== "1d" &&
        (!Number.isFinite(vol) || vol <= 0) &&
        open === high &&
        high === low &&
        low === close
      ) {
        continue;
      }
      // O provedor devolve também o candle em formação (parcial), com
      // timestamp "vivo" fora da grade do timeframe. Ele nunca entra no banco:
      // exigimos timestamp alinhado à grade E período já encerrado.
      if (timeframe !== "1d" && (stamp * 1000) % stepMs !== 0) continue;
      if (stamp * 1000 + stepMs > nowMs) continue;
      candles.push({
        ts: new Date(stamp * 1000).toISOString(),
        open,
        high,
        low,
        close,
        volume: vol,
      });
    }

    return candles.sort((a, b) => a.ts.localeCompare(b.ts));
  },
};
