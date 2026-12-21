// Read-only data for the "Painel Simples". No writes, no rule changes.
import { supabase } from "@/integrations/supabase/client";
import { loadEngine2B3 } from "./engine2-b3-research";
import { ENGINE2_BLOCKED_SETUP, ENGINE2_START, shadowStats } from "./engine2-shadow";
import { loadEngine2Us } from "./us-research/engine2-us";
import { repricedTrade } from "./simulation-policy";
import { isMarketOpen, lossStreak, marketDay, marketLight, openPnl, protectionActive } from "./simple-panel-rules";

type Mkt = "B3" | "US";
export type OpenCard = { key: string; model: "1.0" | "2.0"; label: string; market: Mkt; symbol: string; direction: "long" | "short"; entry: number; price: number | null; pnl: number | null; protectedProfit: boolean };
export type Score = { today: number; total: number; wins: number; trades: number };
export type Event = { at: string; text: string; tone: "good" | "bad" | "neutral" };

async function latestBars(assetId: string, market: Mkt, since: string) {
  const { data } = await supabase.from("candles").select("ts,open,high,low,close").eq("asset_id", assetId).eq("timeframe", "15m").eq("provider", market === "B3" ? "yahoo_finance" : "yahoo_finance_us").gte("ts", since).order("ts").limit(1000);
  return (data ?? []).map((b) => ({ ts: b.ts, open: Number(b.open), high: Number(b.high), low: Number(b.low), close: Number(b.close) }));
}
async function lastQuote(assetId: string) {
  const { data } = await supabase.from("us_execution_quotes").select("quote_at,bid,ask").eq("asset_id", assetId).order("quote_at", { ascending: false }).limit(1);
  const q = data?.[0]; return q ? { at: q.quote_at, price: (Number(q.bid) + Number(q.ask)) / 2 } : null;
}

export async function loadSimplePanel() {
  const now = Date.now();
  const [assetsRes, tradesRes, suspRes, settingsRes, e2b3, e2us] = await Promise.all([
    supabase.from("assets").select("id,symbol,market"),
    supabase.from("virtual_portfolio_trades").select("id,asset_id,portfolio_key,status,direction,entry_price,stop_price,capital,selected_at,closed_at,gross_result,net_result,estimated_costs").in("portfolio_key", ["engine_approved", "us_engine_approved"]).neq("status", "cancelled").order("selected_at").limit(1000),
    supabase.from("strategy_suspensions").select("reason,created_at").is("resolved_at", null).limit(5),
    supabase.from("system_settings").select("value").eq("key", "risk_limits").maybeSingle(),
    loadEngine2B3().catch(() => null), loadEngine2Us().catch(() => null),
  ]);
  const assets = assetsRes.data ?? [];
  const sym = new Map(assets.map((a) => [a.id, a.symbol]));
  const mkt = new Map(assets.map((a) => [a.id, a.market as Mkt]));
  const trades = (tradesRes.data ?? []).map((t) => repricedTrade({ ...t, capital: Number(t.capital) }, t.portfolio_key === "us_engine_approved" ? "US" : "B3", sym.get(t.asset_id)));

  // 1. Market lights
  const { data: b3Last } = await supabase.from("candles").select("ingested_at").eq("timeframe", "15m").eq("provider", "yahoo_finance").order("ingested_at", { ascending: false }).limit(1);
  const usIds = assets.filter((a) => a.market === "US" && (a.symbol === "SPY" || a.symbol === "QQQ")).map((a) => a.id);
  const usQuote = usIds[0] ? await lastQuote(usIds[0]) : null;
  const b3Open = isMarketOpen(now, "B3"), usOpen = isMarketOpen(now, "US");
  const b3LastMs = b3Last?.[0] ? Date.parse(b3Last[0].ingested_at) : null, usLastMs = usQuote ? Date.parse(usQuote.at) : null;
  const markets = [
    { market: "B3" as const, open: b3Open, lastAt: b3LastMs, ...marketLight(b3Open, b3LastMs, now, 35) },
    { market: "US" as const, open: usOpen, lastAt: usLastMs, ...marketLight(usOpen, usLastMs, now, 5) },
  ];

  // 2. Shield
  const maxLosses = Number((settingsRes.data?.value as { max_consecutive_losses?: number } | null)?.max_consecutive_losses ?? 4);
  const locks: string[] = [];
  for (const m of ["B3", "US"] as const) {
    const today = trades.filter((t) => t.status === "closed" && t.closed_at && mkt.get(t.asset_id) === m && marketDay(Date.parse(t.closed_at), m) === marketDay(now, m)).sort((a, b) => (a.closed_at ?? "").localeCompare(b.closed_at ?? ""));
    if (lossStreak(today.map((t) => Number(t.net_result ?? 0))) >= maxLosses) locks.push(`${m === "B3" ? "Brasil" : "Estados Unidos"}: ${maxLosses} perdas seguidas hoje — o robô pausou novas entradas por segurança.`);
  }
  for (const s of suspRes.data ?? []) locks.push(`Uma estratégia foi pausada por segurança: ${s.reason}`);

  // 3. Open positions
  const cards: OpenCard[] = [];
  for (const t of trades.filter((x) => x.status === "open")) {
    const m = mkt.get(t.asset_id) ?? "B3", entry = Number(t.entry_price), dir = t.direction === "short" ? "short" : "long";
    const bars = await latestBars(t.asset_id, m, t.selected_at);
    const q = m === "US" ? await lastQuote(t.asset_id) : null;
    const price = q?.price ?? bars[bars.length - 1]?.close ?? null;
    cards.push({ key: t.id, model: "1.0", label: "Modelo Antigo 1.0", market: m, symbol: sym.get(t.asset_id) ?? "", direction: dir, entry, price, pnl: price === null ? null : openPnl(Number(t.capital), dir, entry, price), protectedProfit: t.stop_price !== null && protectionActive(bars, dir, entry, Number(t.stop_price), "close") });
  }
  for (const t of (e2b3?.trades ?? []).filter((x) => x.net === null)) {
    const bars = await latestBars(t.assetId, "B3", t.entryAt);
    const price = bars[bars.length - 1]?.close ?? null;
    cards.push({ key: `b3-${t.mode}-${t.decisionId}`, model: "2.0", label: t.mode === "swing" ? "Modelo Novo 2.0 · vários dias" : "Modelo Novo 2.0 · no dia", market: "B3", symbol: t.symbol, direction: t.direction, entry: t.entry, price, pnl: price === null ? null : openPnl(100, t.direction, t.entry, price), protectedProfit: protectionActive(bars, t.direction, t.entry, t.stop, "touch") });
  }
  for (const t of (e2us?.trades ?? []).filter((x) => x.net === null)) {
    const q = await lastQuote(t.assetId);
    const { data: qs } = await supabase.from("us_execution_quotes").select("quote_at,bid,ask").eq("asset_id", t.assetId).gte("quote_at", t.entryAt).order("quote_at").limit(1000);
    const path = (qs ?? []).map((x) => { const p = t.direction === "long" ? Number(x.bid) : Number(x.ask); return { ts: x.quote_at, open: p, high: p, low: p, close: p }; });
    cards.push({ key: `us-${t.signalId}`, model: "2.0", label: "Modelo Novo 2.0", market: "US", symbol: t.symbol, direction: t.direction, entry: t.entry, price: q?.price ?? null, pnl: q ? openPnl(100, t.direction, t.entry, q.price) : null, protectedProfit: protectionActive(path, t.direction, t.entry, t.stop, "touch") });
  }

  // 4. Scoreboard
  const score = (rows: { net: number | null; exitAt: string | null }[], m: Mkt): Score => {
    const closed = rows.filter((r) => r.net !== null);
    const st = shadowStats(closed);
    return { total: st.net, wins: st.wins, trades: st.closed, today: closed.filter((r) => r.exitAt && marketDay(Date.parse(r.exitAt), m) === marketDay(now, m)).reduce((a, r) => a + (r.net ?? 0), 0) };
  };
  const official = (m: Mkt) => trades.filter((t) => mkt.get(t.asset_id) === m && t.status === "closed").map((t) => ({ net: Number(t.net_result ?? 0), exitAt: t.closed_at }));
  const scoreboard = {
    B3: { v1: score(official("B3"), "B3"), v2: score((e2b3?.trades ?? []).filter((t) => t.mode === "intraday").map((t) => ({ net: t.net, exitAt: t.exitAt })), "B3") },
    US: { v1: score(official("US"), "US"), v2: score((e2us?.trades ?? []).map((t) => ({ net: t.net, exitAt: t.exitAt })), "US") },
  };

  // 5. Today's diary
  const since = new Date(now - 20 * 3600_000).toISOString();
  const events: Event[] = [];
  const money = (n: number, m: Mkt) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: m === "US" ? "USD" : "BRL" }).format(n);
  const side = (d: string) => d === "short" ? "Venda" : "Compra";
  for (const t of trades) {
    const m = mkt.get(t.asset_id) ?? "B3", s = sym.get(t.asset_id) ?? "";
    if (t.selected_at >= since) events.push({ at: t.selected_at, tone: "neutral", text: `${side(t.direction)} realizada em ${s} pelo Modelo Antigo 1.0: o robô viu uma oportunidade aprovada em todos os filtros.` });
    if (t.status === "closed" && t.closed_at && t.closed_at >= since) { const n = Number(t.net_result ?? 0); events.push({ at: t.closed_at, tone: n >= 0 ? "good" : "bad", text: `${s} encerrada pelo Modelo Antigo 1.0 com ${n >= 0 ? "ganho" : "perda"} de ${money(Math.abs(n), m)}.` }); }
  }
  for (const t of [...(e2b3?.trades ?? []).filter((x) => x.mode === "intraday").map((x) => ({ at: x.entryAt, s: x.symbol, d: x.direction, m: "B3" as Mkt, net: x.net, exitAt: x.exitAt })), ...(e2us?.trades ?? []).map((x) => ({ at: x.entryAt, s: x.symbol, d: x.direction, m: "US" as Mkt, net: x.net, exitAt: x.exitAt }))]) {
    if (t.at >= since) events.push({ at: t.at, tone: "neutral", text: `${side(t.d)} realizada em ${t.s} pelo Modelo Novo 2.0.` });
    if (t.net !== null && t.exitAt && t.exitAt >= since) events.push({ at: t.exitAt, tone: t.net >= 0 ? "good" : "bad", text: `${t.s} encerrada pelo Modelo Novo 2.0 com ${t.net >= 0 ? "ganho" : "perda"} de ${money(Math.abs(t.net), t.m)}.` });
  }
  const { data: blocked } = await supabase.from("signals").select("created_at,direction,asset_id,setups!inner(name)").eq("verdict", "APROVADO").eq("engine_version", "1.0").eq("setups.name", ENGINE2_BLOCKED_SETUP).gte("created_at", since > ENGINE2_START ? since : ENGINE2_START).order("created_at", { ascending: false }).limit(5);
  for (const b of blocked ?? []) events.push({ at: b.created_at, tone: "neutral", text: `Sinal de ${side(b.direction).toLowerCase()} em ${sym.get(b.asset_id) ?? ""} recusado pelo Modelo Novo 2.0: tipo de movimento arriscado (seguir a tendência já esticada) bloqueado.` });
  const { data: rejected } = await supabase.from("rejected_candidates").select("generated_at,direction,asset_id").gte("generated_at", since).order("generated_at", { ascending: false }).limit(5);
  for (const r of rejected ?? []) events.push({ at: r.generated_at, tone: "neutral", text: `Sinal de ${side(r.direction).toLowerCase()} em ${sym.get(r.asset_id) ?? ""} recusado: não passou nos filtros de segurança do robô.` });
  events.sort((a, b) => b.at.localeCompare(a.at));

  return { computedAt: new Date(now).toISOString(), markets, locks, cards, scoreboard, events: events.slice(0, 5) };
}
