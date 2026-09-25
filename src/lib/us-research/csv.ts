import type { RawCandle } from "@/lib/market-data/types";

const ny = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
function localParts(ms: number) {
  const parts = Object.fromEntries(ny.formatToParts(ms).map((p) => [p.type, p.value]));
  return { day: `${parts['year']}-${parts['month']}-${parts['day']}`, minute: Number(parts['hour']) * 60 + Number(parts['minute']) };
}
export function nyTimestamp(raw: string): string | null {
  const m = raw.trim().match(/^(\d{4})[-/](\d{2})[-/](\d{2})[ T](\d{2}):(\d{2})(?::\d{2})?$/);
  if (!m) return null;
  const y = m[1] ?? "", mo = m[2] ?? "", d = m[3] ?? "", h = m[4] ?? "", min = m[5] ?? "";
  const day = `${y}-${mo}-${d}`;
  const minute = Number(h) * 60 + Number(min);
  const midnight = new Date(`${day}T00:00:00Z`);
  if (!Number.isFinite(midnight.getTime()) || midnight.toISOString().slice(0, 10) !== day || minute > 1439) return null;
  const approx = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(min));
  const matches = [4, 5].map((offset) => approx + offset * 3_600_000)
    .filter((ms) => { const p = localParts(ms); return p.day === day && p.minute === minute; });
  return matches.length === 1 && matches[0] !== undefined ? new Date(matches[0]).toISOString() : null;
}
export type ParsedFile = { candles: RawCandle[]; received: number; invalid: number; outsideSession: number; duplicates: number; zeroVolume: number; inconsistentOhlc: number; gaps: number; first: string | null; last: string | null; coverage: string; errors: string[] };
export function parseFirstRateCsv(text: string): ParsedFile {
  const lines = text.replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  const header = lines.shift()?.toLowerCase().split(",").map((s) => s.trim()) ?? [];
  const positions = ["timestamp", "open", "high", "low", "close", "volume"].map((key) => header.indexOf(key));
  if (positions.some((n) => n < 0)) throw new Error("CSV precisa das colunas timestamp, open, high, low, close e volume.");
  const tsIndex = header.indexOf("timestamp"), openIndex = header.indexOf("open"), highIndex = header.indexOf("high"), lowIndex = header.indexOf("low"), closeIndex = header.indexOf("close"), volumeIndex = header.indexOf("volume");
  const byTs = new Map<string, RawCandle>();
  const result: ParsedFile = { candles: [], received: 0, invalid: 0, outsideSession: 0, duplicates: 0, zeroVolume: 0, inconsistentOhlc: 0, gaps: 0, first: null, last: null, coverage: "Cobertura de feriados e encerramentos antecipados não verificada", errors: [] };
  for (const [index, line] of lines.entries()) {
    if (!line.trim()) continue;
    result.received++;
    const cols = line.split(",").map((s) => s.trim().replace(/^"|"$/g, ""));
    const raw = cols[tsIndex] ?? "";
    const ts = nyTimestamp(raw);
    const nums = [openIndex, highIndex, lowIndex, closeIndex, volumeIndex].map((n) => cols[n] === undefined || cols[n] === "" ? NaN : Number(cols[n]));
    if (!ts || nums.some((n) => !Number.isFinite(n)) || nums.some((n) => n < 0) || nums.slice(0, 4).some((n) => n === 0)) {
      result.invalid++; if (result.errors.length < 10) result.errors.push(`Linha ${index + 2}: horário ou valores inválidos`); continue;
    }
    const p = localParts(Date.parse(ts));
    if (p.minute < 570 || p.minute >= 960 || new Date(ts).getUTCDay() % 6 === 0) { result.outsideSession++; continue; }
    const open = nums[0] ?? NaN, high = nums[1] ?? NaN, low = nums[2] ?? NaN, close = nums[3] ?? NaN, volume = nums[4] ?? NaN;
    if (high < Math.max(open, close, low) || low > Math.min(open, close, high)) {
      result.inconsistentOhlc++; result.invalid++; if (result.errors.length < 10) result.errors.push(`Linha ${index + 2}: OHLC inconsistente`); continue;
    }
    if (byTs.has(ts)) { result.duplicates++; continue; }
    if (volume === 0) result.zeroVolume++;
    byTs.set(ts, { ts, open, high, low, close, volume });
  }
  result.candles = [...byTs.values()].sort((a, b) => a.ts.localeCompare(b.ts));
  result.first = result.candles[0]?.ts ?? null;
  result.last = result.candles.at(-1)?.ts ?? null;
  for (let i = 1; i < result.candles.length; i++) {
    const prev = result.candles[i - 1]; const curr = result.candles[i];
    if (!prev || !curr) continue;
    if (localParts(Date.parse(prev.ts)).day === localParts(Date.parse(curr.ts)).day) result.gaps += Math.max(0, Math.round((Date.parse(curr.ts) - Date.parse(prev.ts)) / 60000) - 1);
  }
  return result;
}
export function aggregateSession(candles: RawCandle[], size: 15 | 60 | 390): RawCandle[] {
  const bars = new Map<string, RawCandle>();
  const counts = new Map<string, number>();
  const expected = new Map<string, number>();
  for (const c of candles) {
    const p = localParts(Date.parse(c.ts));
    if (p.minute < 570 || p.minute >= 960) continue;
    const start = p.minute - (p.minute - 570) % size;
    const bucket = p.day + ":" + start;
    counts.set(bucket, (counts.get(bucket) ?? 0) + 1);
    expected.set(bucket, Math.min(size, 960 - start));
    // Aggregates become available at the END of their window, not at the
    // first minute; otherwise context/replay would see future OHLCV values.
    const endMinute = Math.min(960, start + size);
    const ts = nyTimestamp(`${p.day} ${String(Math.floor(endMinute / 60)).padStart(2, "0")}:${String(endMinute % 60).padStart(2, "0")}`);
    if (!ts) throw new Error(`Horário agregado inválido: ${p.day}`);
    const current = bars.get(bucket);
    if (!current) bars.set(bucket, { ...c, ts });
    else bars.set(bucket, { ...current, high: Math.max(current.high, c.high), low: Math.min(current.low, c.low), close: c.close, volume: current.volume + c.volume });
  }
  // A partial bucket would present an incomplete close/high/low/volume as a
  // finished candle. Omit it instead of silently manufacturing valid history.
  return [...bars.entries()].filter(([key]) => counts.get(key) === expected.get(key)).map(([, bar]) => bar);
}
