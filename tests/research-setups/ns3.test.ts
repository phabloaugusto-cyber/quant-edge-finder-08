import { describe, expect, test } from "bun:test";
import { isFillerBar, ns3Clusters, ns3Episodes, ns3ForwardStatus, ns3Returns, rsi2Series, NS3_HOLDOUT, type Ns3Bar } from "../../src/lib/research-setups/ns3";

const day = (i: number) => new Date(Date.UTC(2020, 0, 1) + i * 86_400_000).toISOString();
const mk = (closes: number[], opens?: number[]): Ns3Bar[] => closes.map((c, i) => ({ ts: day(i), open: opens?.[i] ?? c, high: c, low: c, close: c, volume: 1 }));
// 260 barras subindo devagar (close > SMA200), depois o padrão de teste
const rising = Array.from({ length: 260 }, (_, i) => 100 + i * 0.1);

describe("rsi2Series", () => {
  test("Wilder período 2 (valores conferidos à mão)", () => {
    const r = rsi2Series([1, 2, 3, 2, 1, 2]);
    expect(r.slice(0, 5)).toEqual([null, null, 100, 50, 25]);
    expect(r[5]!).toBeCloseTo(62.5, 10);
  });
});

describe("ns3Episodes", () => {
  test("entrada na abertura seguinte e saída por close > SMA5 na abertura seguinte", () => {
    const closes = [...rising, 120, 118, 117, 125, 126, 127];
    const opens = closes.map((c) => c + 0.5);
    const eps = ns3Episodes(mk(closes, opens));
    expect(eps.length).toBe(1);
    const e = eps[0]!;
    expect(e.signalIdx).toBe(260); // queda forte após alta lenta → RSI(2) < 10
    expect(e.entryPrice).toBe(opens[261]!);
    expect(e.exitReason).toBe("sma5");
    expect(e.exitSignalTs).toBe(day(263));
    expect(e.exitPrice).toBe(opens[264]!);
    expect(e.barsHeld).toBe(3);
    expect(e.status).toBe("closed");
  });
  test("trava de 10 pregões", () => {
    const down = Array.from({ length: 12 }, (_, i) => 125 - i * 0.2);
    const closes = [...rising, 126, 125.9, ...down, 130];
    const eps = ns3Episodes(mk(closes));
    const e = eps[0]!;
    expect(e.exitReason).toBe("max_bars");
    expect(e.barsHeld).toBe(10);
  });
  test("sinal na última barra fica pendente; posição sem saída fica aberta", () => {
    const closes = [...rising, 120];
    expect(ns3Episodes(mk(closes)).map((e) => e.status)).toEqual(["signal"]);
    expect(ns3Episodes(mk([...closes, 118, 117])).map((e) => e.status)).toEqual(["open"]);
  });
  test("sem sinal abaixo da SMA200 e respeita fromTs", () => {
    const falling = Array.from({ length: 270 }, (_, i) => 200 - i * 0.3);
    expect(ns3Episodes(mk(falling))).toEqual([]);
    const closes = [...rising, 120, 118, 117, 125, 126];
    expect(ns3Episodes(mk(closes), { fromTs: day(264) })).toEqual([]);
  });
  test("barra de preenchimento", () => {
    expect(isFillerBar({ ts: day(0), open: 1, high: 1, low: 1, close: 1, volume: 0 })).toBe(true);
    expect(isFillerBar({ ts: day(0), open: 1, high: 1, low: 1, close: 1, volume: 5 })).toBe(false);
  });
});

describe("custos, sobreposição e regra de parada", () => {
  test("custo base/estresse dos EUA", () => {
    const r = ns3Returns("SPY", 100, 101);
    expect(r.grossPct).toBeCloseTo(1, 10);
    expect(r.netBasePct).toBeCloseTo(1 - 0.01948, 10);
    expect(r.netStressPct).toBeCloseTo(1 - 0.10454, 10);
  });
  test("N efetivo agrupa SPY/QQQ simultâneos", () => {
    const eps = [
      { entryTs: day(1), exitTs: day(4) }, { entryTs: day(2), exitTs: day(5) }, { entryTs: day(10), exitTs: day(12) }, { entryTs: day(20), exitTs: null },
    ];
    const { clusters, overlapping } = ns3Clusters(eps);
    expect(clusters.length).toBe(3);
    expect(overlapping.size).toBe(2);
  });
  test("regra de parada pré-registrada", () => {
    const now = Date.parse("2027-06-01T00:00:00Z");
    expect(ns3ForwardStatus([], now).tier).toBe("pre_piloto");
    expect(ns3ForwardStatus([0.5, 0.2, -0.1, 0.4], now).tier).toBe("pre_piloto");
    const lim5 = NS3_HOLDOUT.baseMeanPct - (2 * NS3_HOLDOUT.baseSdPct) / Math.sqrt(5);
    expect(ns3ForwardStatus(Array(5).fill(lim5 - 0.01), now).killed).toBe(true);
    expect(ns3ForwardStatus(Array(5).fill(lim5 + 0.01), now).killed).toBe(false);
    expect(ns3ForwardStatus([...Array(9).fill(0.1), -0.9], now).reason).toContain("parada (a)");
    expect(ns3ForwardStatus(Array(10).fill(0.3), now).tier).toBe("avaliar_piloto");
    expect(ns3ForwardStatus([], Date.parse("2028-12-10T00:00:00Z")).reason).toContain("parada (c)");
    expect(ns3ForwardStatus([0.2], Date.parse("2028-12-10T00:00:00Z")).tier).toBe("pre_piloto");
  });
});
