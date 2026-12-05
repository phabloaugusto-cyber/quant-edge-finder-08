// CORREÇÃO DAS ÚLTIMAS BARRAS INTRADIÁRIAS (2026-12-05).
//
// O Yahoo entrega a B3 com ~15 min de atraso. A ingestão já só aceita barras
// cujo período terminou (início + intervalo <= agora), mas no primeiro ciclo
// em que a barra aparece ela ainda não tem os últimos ~15 min de negócios.
// Antes, o upsert com ignoreDuplicates congelava essa versão PARCIAL para sempre.
//
// Regra (aditiva, nunca apaga nada): a cada ciclo, entre as últimas K barras
// FECHADAS devolvidas pelo provedor, reescreve somente as que já existem no
// banco, vieram do MESMO provedor e têm OHLCV diferente. Barras novas continuam
// entrando pelo insert com ignoreDuplicates; barras mais antigas que K nunca
// são tocadas; diário não é reescrito (K = 0). Só são elegíveis barras
// gravadas há no máximo MAX_STORED_AGE_MIN: a regra corrige o que entra a
// partir de agora e NÃO repara barras parciais antigas (decisão separada).
//
// Não altera QUAIS barras existem em cada ciclo (o filtro de barra fechada não
// muda) — logo não muda qual barra o Engine avalia nem o momento dos sinais.

export const OVERWRITE_LAST_BARS: Record<string, number> = {
  "1m": 0,
  "5m": 0,
  "15m": 4, // 4 ciclos de 15 min (1 h) após a barra entrar
  "1h": 3, // 3 h após a barra entrar
  "1d": 0, // diário: já gravado só no pregão seguinte (0 bps vs histórico)
};

/** Idade máxima (desde ingested_at) de uma barra gravada para poder ser corrigida. */
export const MAX_STORED_AGE_MIN = 360;

export interface OhlcvBar {
  ts: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface StoredBar {
  ts: string;
  open: number | string;
  high: number | string;
  low: number | string;
  close: number | string;
  volume: number | string;
  provider: string | null;
  ingested_at: string;
}

/** Chave de tempo independente do formato ("...Z" vs "+00:00"). */
export function tsKey(ts: string): number {
  return Date.parse(ts);
}

/** Últimas K barras (por ordem de ts), K <= 0 => nenhuma. Não depende do relógio: cobre noite/fim de semana. */
export function recentTail<T extends { ts: string }>(bars: T[], k: number): T[] {
  if (!(k > 0) || bars.length === 0) return [];
  const sorted = [...bars].sort((a, b) => tsKey(a.ts) - tsKey(b.ts));
  return sorted.slice(-k);
}

function same(a: number | string, b: number | string): boolean {
  const x = Number(a), y = Number(b);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  return Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(x), Math.abs(y));
}

export function barChanged(fresh: OhlcvBar, stored: StoredBar): boolean {
  return !(same(fresh.open, stored.open) && same(fresh.high, stored.high) && same(fresh.low, stored.low) && same(fresh.close, stored.close) && same(fresh.volume, stored.volume));
}

/**
 * Barras a reescrever: dentro da cauda K, já existentes no banco, do mesmo
 * provedor, e com OHLCV diferente. Nunca devolve barra ausente do banco
 * (inserção é do insert normal), barra fora da cauda, nem barra gravada há
 * mais de MAX_STORED_AGE_MIN (não repara histórico).
 */
export function planRecentOverwrite(fetched: OhlcvBar[], stored: StoredBar[], k: number, provider: string, nowMs: number): OhlcvBar[] {
  const tail = recentTail(fetched, k);
  if (!tail.length) return [];
  const byTs = new Map(stored.map((s) => [tsKey(s.ts), s] as const));
  return tail.filter((b) => {
    const s = byTs.get(tsKey(b.ts));
    if (!s || s.provider !== provider) return false;
    const age = nowMs - Date.parse(s.ingested_at);
    if (!(age >= 0 && age <= MAX_STORED_AGE_MIN * 60_000)) return false;
    return barChanged(b, s);
  });
}
