-- 0010: monitor diário de qualidade de dado + gate de DQ na maturidade (maturity-1.1).
-- Aditivo: cria data_quality_checks, data_quality_acks, v_dq_sessions, refresh_data_quality(), v_data_quality_latest.
-- Recria v_setup_maturity (mesmas colunas; COST_INCONSISTENT_IN_DB passa a contar só trades fechados com custo gravado,
-- antes contava trades cancelados com custo nulo) e refresh_setup_maturity (DQ critical do mercado/timeframe bloqueia promoção).
-- ===== Phase 5: monitor diário de qualidade de dado =====
CREATE TABLE IF NOT EXISTS public.data_quality_checks (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id      uuid NOT NULL,
  checked_at  timestamptz NOT NULL DEFAULT now(),
  as_of_date  date NOT NULL,
  trigger     text NOT NULL DEFAULT 'manual',
  rules_version text NOT NULL DEFAULT 'dq-1',
  market      text,
  asset_id    uuid REFERENCES public.assets(id),
  symbol      text,
  timeframe   text,
  check_code  text NOT NULL,
  severity    text NOT NULL CHECK (severity IN ('info','warn','critical')),
  n_affected  integer NOT NULL DEFAULT 0,
  metric      numeric,
  threshold   numeric,
  acknowledged boolean NOT NULL DEFAULT false,
  message     text NOT NULL,
  sample      jsonb NOT NULL DEFAULT '[]'::jsonb
);
CREATE INDEX IF NOT EXISTS data_quality_checks_run_idx ON public.data_quality_checks (run_id);
CREATE INDEX IF NOT EXISTS data_quality_checks_time_idx ON public.data_quality_checks (checked_at DESC);
COMMENT ON TABLE public.data_quality_checks IS 'Monitor diário de qualidade de dado (refresh_data_quality). Só INSERT. Cada execução grava uma linha RUN_SUMMARY. severity=critical sem reconhecimento bloqueia promoção de maturidade no mercado/timeframe.';
ALTER TABLE public.data_quality_checks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS data_quality_checks_public_read ON public.data_quality_checks;
CREATE POLICY data_quality_checks_public_read ON public.data_quality_checks FOR SELECT TO anon, authenticated USING (true);
GRANT SELECT ON public.data_quality_checks TO anon, authenticated;
GRANT ALL ON public.data_quality_checks TO service_role;

CREATE TABLE IF NOT EXISTS public.data_quality_acks (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  symbol      text NOT NULL,
  timeframe   text NOT NULL,
  ts          timestamptz NOT NULL,
  check_code  text NOT NULL,
  note        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (symbol, timeframe, ts, check_code)
);
COMMENT ON TABLE public.data_quality_acks IS 'Barras suspeitas já investigadas e tratadas; o monitor as rebaixa de critical para warn.';
ALTER TABLE public.data_quality_acks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS data_quality_acks_public_read ON public.data_quality_acks;
CREATE POLICY data_quality_acks_public_read ON public.data_quality_acks FOR SELECT TO anon, authenticated USING (true);
GRANT SELECT ON public.data_quality_acks TO anon, authenticated;
GRANT ALL ON public.data_quality_acks TO service_role;

INSERT INTO public.data_quality_acks (symbol, timeframe, ts, check_code, note) VALUES
  ('BOVA11','1h','2026-10-26 13:00:00+00','SUSPECT_PRINT','Print 140,00 com volume 0 nas duas fontes; barra excluída do walk-forward 1h (wf1h) e outcomes marcados no reprocess 873891cd.'),
  ('BOVA11','15m','2026-10-26 13:00:00+00','SUSPECT_PRINT','Mesmo print 140,00 com volume 0 da barra 1h; tratado no reprocess 873891cd.'),
  ('BOVA11','1d','2026-10-26 13:00:00+00','RANGE_OUTLIER','Mínima 140,00 herdada do print suspeito da abertura; tratado no reprocess 873891cd (flag BOVA11 1d SUSPECT_PRINT).')
ON CONFLICT DO NOTHING;

-- Calendário de pregões derivado: dia em que >= 50% dos ativos do mercado têm barra diária (candles ∪ candles_history).
CREATE OR REPLACE VIEW public.v_dq_sessions WITH (security_invoker = on) AS
WITH d AS (
  SELECT a.market, c.asset_id,
         (c.ts AT TIME ZONE CASE WHEN a.market = 'B3' THEN 'America/Sao_Paulo' ELSE 'America/New_York' END)::date AS day
    FROM public.candles c JOIN public.assets a ON a.id = c.asset_id
   WHERE c.timeframe = '1d' AND c.ts > now() - interval '150 days'
  UNION
  SELECT a.market, h.asset_id,
         (h.ts AT TIME ZONE CASE WHEN a.market = 'B3' THEN 'America/Sao_Paulo' ELSE 'America/New_York' END)::date
    FROM public.candles_history h JOIN public.assets a ON a.id = h.asset_id
   WHERE h.timeframe = '1d' AND h.ts > now() - interval '150 days'
), n AS (SELECT market, count(DISTINCT asset_id) AS na FROM d GROUP BY 1)
SELECT d.market, d.day, count(DISTINCT d.asset_id)::int AS n_assets
  FROM d JOIN n USING (market)
 GROUP BY d.market, d.day, n.na
HAVING count(DISTINCT d.asset_id) >= greatest(1, ceil(n.na * 0.5));
GRANT SELECT ON public.v_dq_sessions TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.refresh_data_quality(p_trigger text DEFAULT 'manual')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_run  uuid := gen_random_uuid();
  v_date date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_trg  text := coalesce(p_trigger, 'manual');
  v_res  jsonb;
BEGIN
  -- Universo: ativo x timeframe (15m/1h/1d) com barra nos últimos 30 dias.
  CREATE TEMP TABLE IF NOT EXISTS dq_bars (market text, asset_id uuid, symbol text, tf text, ts timestamptz, day date,
    open numeric, high numeric, low numeric, close numeric, volume numeric, ingested_at timestamptz) ON COMMIT DROP;
  TRUNCATE dq_bars;
  INSERT INTO dq_bars
  SELECT a.market, c.asset_id, a.symbol, c.timeframe::text, c.ts,
         (c.ts AT TIME ZONE CASE WHEN a.market = 'B3' THEN 'America/Sao_Paulo' ELSE 'America/New_York' END)::date,
         c.open, c.high, c.low, c.close, c.volume, c.ingested_at
    FROM public.candles c JOIN public.assets a ON a.id = c.asset_id
   WHERE c.timeframe IN ('15m','1h','1d') AND c.ts > now() - interval '75 days';

  CREATE TEMP TABLE IF NOT EXISTS dq_sess (market text, day date, rn int) ON COMMIT DROP;
  TRUNCATE dq_sess;
  INSERT INTO dq_sess
  SELECT market, day, row_number() OVER (PARTITION BY market ORDER BY day DESC)::int
    FROM public.v_dq_sessions;

  -- 1) STALE_SERIES: última barra atrás do último pregão do mercado (warn 1-2 pregões, critical >= 3).
  --    O diário B3 do dia D é gravado na manhã de D+1, então 1 pregão de atraso no 1d B3 é normal.
  INSERT INTO public.data_quality_checks (run_id, as_of_date, trigger, market, asset_id, symbol, timeframe, check_code, severity, n_affected, metric, threshold, message, sample)
  SELECT v_run, v_date, v_trg, u.market, u.asset_id, u.symbol, u.tf, 'STALE_SERIES',
         CASE WHEN lag_s >= 3 THEN 'critical' ELSE 'warn' END, lag_s, lag_s, 1,
         format('%s %s: última barra em %s; %s pregão(ões) sem dado.', u.symbol, u.tf, u.last_day, lag_s),
         jsonb_build_array(jsonb_build_object('last_ts', u.last_ts))
    FROM (SELECT market, asset_id, symbol, tf, max(ts) AS last_ts, max(day) AS last_day FROM dq_bars WHERE ts > now() - interval '30 days' GROUP BY 1,2,3,4) u
    CROSS JOIN LATERAL (SELECT greatest(count(*)::int - CASE WHEN u.market = 'B3' AND u.tf = '1d' THEN 1 ELSE 0 END, 0) AS lag_s
                          FROM dq_sess s WHERE s.market = u.market AND s.day > u.last_day) l
   WHERE lag_s >= 1;

  -- 2) SESSION_GAP: pregões dos últimos 20 sem nenhuma barra do ativo/timeframe (dentro do histórico da série).
  INSERT INTO public.data_quality_checks (run_id, as_of_date, trigger, market, asset_id, symbol, timeframe, check_code, severity, n_affected, metric, threshold, message, sample)
  SELECT v_run, v_date, v_trg, u.market, u.asset_id, u.symbol, u.tf, 'SESSION_GAP', 'warn', count(*)::int, count(*), 0,
         format('%s %s: %s pregão(ões) sem barra nos últimos 20.', u.symbol, u.tf, count(*)),
         jsonb_agg(s.day ORDER BY s.day DESC)
    FROM (SELECT market, asset_id, symbol, tf, min(day) AS first_day, max(day) AS last_day FROM dq_bars WHERE ts > now() - interval '30 days' GROUP BY 1,2,3,4) u
    JOIN dq_sess s ON s.market = u.market AND s.rn <= 20 AND s.day BETWEEN u.first_day AND u.last_day
   WHERE NOT EXISTS (SELECT 1 FROM dq_bars b WHERE b.asset_id = u.asset_id AND b.tf = u.tf AND b.day = s.day)
   GROUP BY u.market, u.asset_id, u.symbol, u.tf;

  -- 3) INTRADAY_SHORT_SESSION: pregão com menos barras que o máximo do mercado no mesmo dia (últimos 20 pregões).
  INSERT INTO public.data_quality_checks (run_id, as_of_date, trigger, market, asset_id, symbol, timeframe, check_code, severity, n_affected, metric, threshold, message, sample)
  SELECT v_run, v_date, v_trg, x.market, x.asset_id, x.symbol, x.tf, 'INTRADAY_SHORT_SESSION', 'warn', count(*)::int, sum(x.exp_n - x.n), 0,
         format('%s %s: %s pregão(ões) com barras faltando (total %s barras).', x.symbol, x.tf, count(*), sum(x.exp_n - x.n)),
         jsonb_agg(jsonb_build_object('day', x.day, 'bars', x.n, 'expected', x.exp_n) ORDER BY x.day DESC)
    FROM (SELECT b.market, b.asset_id, b.symbol, b.tf, b.day, count(*) AS n,
                 max(count(*)) OVER (PARTITION BY b.market, b.tf, b.day) AS exp_n
            FROM dq_bars b JOIN dq_sess s ON s.market = b.market AND s.day = b.day AND s.rn <= 20
           WHERE b.tf IN ('15m','1h') AND b.day < v_date
           GROUP BY 1,2,3,4,5) x
   WHERE x.n < x.exp_n
   GROUP BY x.market, x.asset_id, x.symbol, x.tf;

  -- 4) PARTIAL_BAR: barra gravada antes de fechar e nunca regravada (últimos 20 pregões, excluindo hoje).
  --    B3 ts = início da barra; US ts = fim da barra; diário B3 fecha ~17:55 BRT; diário US exige >= 10 min após o fechamento.
  INSERT INTO public.data_quality_checks (run_id, as_of_date, trigger, market, asset_id, symbol, timeframe, check_code, severity, n_affected, metric, threshold, message, sample)
  SELECT v_run, v_date, v_trg, b.market, b.asset_id, b.symbol, b.tf, 'PARTIAL_BAR', 'warn', count(*)::int, count(*), 0,
         format('%s %s: %s barra(s) gravada(s) antes do fechamento e não regravada(s).', b.symbol, b.tf, count(*)),
         to_jsonb((array_agg(b.ts ORDER BY b.ts DESC))[1:10])
    FROM dq_bars b JOIN dq_sess s ON s.market = b.market AND s.day = b.day AND s.rn <= 20
   WHERE b.day < v_date AND b.ingested_at IS NOT NULL
     AND b.ingested_at < CASE
           WHEN b.market = 'B3' AND b.tf = '15m' THEN b.ts + interval '15 minutes'
           WHEN b.market = 'B3' AND b.tf = '1h'  THEN b.ts + interval '1 hour'
           WHEN b.market = 'B3' AND b.tf = '1d'  THEN b.ts + interval '7 hours 55 minutes'
           WHEN b.market = 'US' AND b.tf = '1d'  THEN b.ts + interval '10 minutes'
           ELSE b.ts END
   GROUP BY b.market, b.asset_id, b.symbol, b.tf;

  CREATE TEMP TABLE IF NOT EXISTS dq_w (market text, asset_id uuid, symbol text, tf text, ts timestamptz, day date,
    open numeric, high numeric, low numeric, close numeric, volume numeric, ingested_at timestamptz,
    prev_close numeric, next_open numeric) ON COMMIT DROP;
  TRUNCATE dq_w;
  INSERT INTO dq_w SELECT b.*, lag(b.close) OVER (PARTITION BY b.asset_id, b.tf ORDER BY b.ts), lead(b.open) OVER (PARTITION BY b.asset_id, b.tf ORDER BY b.ts) FROM dq_bars b;

  -- 5) Barras suspeitas (últimos 75 dias):
  --    SUSPECT_PRINT (critical, salvo reconhecida em data_quality_acks): barra intraday com volume 0 cuja abertura é o extremo
  --      e se afasta > 5% do próprio fechamento, da abertura seguinte e do fechamento anterior (print de abertura isolado).
  --    PRINT_REVIEW (warn): pavio isolado > 5% que não fecha esse padrão (ex.: alta real com volume 0 agregado do Yahoo). No diário o padrão não é avaliado (pavios grandes são comuns).
  --    LARGE_GAP (warn): abertura > 15% distante do fechamento anterior (evento real ou ajuste; nível persiste).
  --    RANGE_OUTLIER (info): amplitude > 8x a mediana do ativo/timeframe e > 2% (volatilidade alta).
  INSERT INTO public.data_quality_checks (run_id, as_of_date, trigger, market, asset_id, symbol, timeframe, check_code, severity, n_affected, metric, threshold, acknowledged, message, sample)
  SELECT v_run, v_date, v_trg, z.market, z.asset_id, z.symbol, z.tf, z.code,
         CASE WHEN z.code = 'SUSPECT_PRINT' AND bool_and(z.acked) THEN 'warn'
              WHEN z.code = 'SUSPECT_PRINT' THEN 'critical'
              WHEN z.code IN ('LARGE_GAP','PRINT_REVIEW') THEN 'warn' ELSE 'info' END,
         count(*)::int, max(z.metric), max(z.thr), bool_and(z.acked),
         format('%s %s: %s barra(s) %s%s.', z.symbol, z.tf, count(*),
                CASE z.code WHEN 'SUSPECT_PRINT' THEN 'intraday com volume 0 e abertura isolada > 5% que reverte (print de abertura suspeito)'
                            WHEN 'PRINT_REVIEW' THEN 'intraday com pavio isolado > 5% que reverte (conferir)'
                            WHEN 'LARGE_GAP' THEN 'com abertura > 15% distante do fechamento anterior (conferir evento/ajuste)'
                            ELSE 'com amplitude > 8x a mediana e > 2% (volatilidade alta)' END,
                CASE WHEN z.code = 'SUSPECT_PRINT' AND bool_and(z.acked) THEN ' (já investigadas e tratadas)' ELSE '' END),
         jsonb_agg(jsonb_build_object('ts', z.ts, 'metric', round(z.metric, 4), 'ack', z.acked) ORDER BY z.ts DESC)
    FROM (
      SELECT r.*, EXISTS (SELECT 1 FROM public.data_quality_acks k WHERE k.symbol = r.symbol AND k.timeframe = r.tf AND k.ts = r.ts AND k.check_code = r.code) AS acked
        FROM (
          SELECT q.market, q.asset_id, q.symbol, q.tf, q.ts, 'RANGE_OUTLIER'::text AS code, q.rng AS metric, 8 * q.med AS thr
            FROM (SELECT b.*, (b.high - b.low) / nullif(b.close, 0) AS rng, md.med
                    FROM dq_bars b
                    JOIN (SELECT asset_id, tf, (percentile_cont(0.5) WITHIN GROUP (ORDER BY (high - low) / nullif(close, 0)))::numeric AS med
                            FROM dq_bars GROUP BY 1, 2) md ON md.asset_id = b.asset_id AND md.tf = b.tf) q
           WHERE q.rng > 8 * q.med AND q.rng > 0.02
          UNION ALL
          SELECT j.market, j.asset_id, j.symbol, j.tf, j.ts, 'LARGE_GAP', abs(j.open / j.prev_close - 1), 0.15
            FROM dq_w j
           WHERE j.prev_close > 0 AND abs(j.open / j.prev_close - 1) > 0.15
          UNION ALL
          SELECT j.market, j.asset_id, j.symbol, j.tf, j.ts, CASE WHEN coalesce(j.volume, 0) = 0
                   AND ((j.low < 0.95 * least(j.close, j.next_open, j.prev_close) AND j.low = j.open)
                     OR (j.high > 1.05 * greatest(j.close, j.next_open, j.prev_close) AND j.high = j.open))
                 THEN 'SUSPECT_PRINT' ELSE 'PRINT_REVIEW' END,
                 greatest(1 - j.low / least(j.close, j.next_open, j.prev_close), j.high / greatest(j.close, j.next_open, j.prev_close) - 1), 0.05
            FROM dq_w j
           WHERE j.tf IN ('15m','1h') AND j.prev_close > 0 AND j.next_open > 0 AND j.low > 0
             AND (j.low < 0.95 * least(j.close, j.next_open, j.prev_close) OR j.high > 1.05 * greatest(j.close, j.next_open, j.prev_close))
        ) r
    ) z
   GROUP BY z.market, z.asset_id, z.symbol, z.tf, z.code;

  INSERT INTO public.data_quality_checks (run_id, as_of_date, trigger, market, asset_id, symbol, timeframe, check_code, severity, n_affected, metric, threshold, message, sample)
  SELECT v_run, v_date, v_trg, b.market, b.asset_id, b.symbol, b.tf, 'FLAT_ZERO_VOLUME', 'info', count(*)::int, count(*), 0,
         format('%s %s: %s barra(s) intraday com O=H=L=C e volume 0 (placeholder do provedor).', b.symbol, b.tf, count(*)),
         to_jsonb((array_agg(b.ts ORDER BY b.ts DESC))[1:20])
    FROM dq_bars b
   WHERE b.tf IN ('15m','1h') AND coalesce(b.volume, 0) = 0 AND b.open = b.high AND b.high = b.low AND b.low = b.close
   GROUP BY b.market, b.asset_id, b.symbol, b.tf;

  -- 6) QUOTE_SPREAD_OUTLIER: cotações Alpaca dos últimos 7 dias com spread > max(50 bps, 5x p99 de 30 dias) ou bid/ask inválido.
  INSERT INTO public.data_quality_checks (run_id, as_of_date, trigger, market, asset_id, symbol, timeframe, check_code, severity, n_affected, metric, threshold, message, sample)
  SELECT v_run, v_date, v_trg, 'US', q.asset_id, a.symbol, NULL, 'QUOTE_SPREAD_OUTLIER', 'warn', count(*)::int,
         max(q.sp), max(p.thr),
         format('%s: %s cotação(ões) com spread > %s bps (máx %s bps) ou bid/ask inválido nos últimos 7 dias; o executor já rejeita acima do limite.', a.symbol, count(*), round(max(p.thr), 1), round(max(q.sp), 1)),
         to_jsonb((array_agg(q.quote_at ORDER BY q.quote_at DESC))[1:10])
    FROM (SELECT asset_id, quote_at, bid, ask, CASE WHEN bid > 0 AND ask > 0 THEN (ask - bid) / ((ask + bid) / 2) * 1e4 END AS sp
            FROM public.us_execution_quotes WHERE quote_at > now() - interval '7 days') q
    JOIN public.assets a ON a.id = q.asset_id
    JOIN (SELECT asset_id, greatest(50, 5 * (percentile_cont(0.99) WITHIN GROUP (ORDER BY (ask - bid) / ((ask + bid) / 2) * 1e4))::numeric) AS thr
            FROM public.us_execution_quotes WHERE quote_at > now() - interval '30 days' AND bid > 0 AND ask >= bid GROUP BY 1) p ON p.asset_id = q.asset_id
   WHERE q.bid <= 0 OR q.ask < q.bid OR q.sp > p.thr
   GROUP BY q.asset_id, a.symbol;

  -- 7) COST_POLICY: política vigente ausente (critical) e trades fechados com custo diferente da política (critical).
  INSERT INTO public.data_quality_checks (run_id, as_of_date, trigger, market, check_code, severity, n_affected, message)
  SELECT v_run, v_date, v_trg, m.market, 'COST_POLICY_MISSING', 'critical', 1,
         format('%s: sem linha vigente em execution_cost_policy (scenario=policy).', m.market)
    FROM (VALUES ('B3'), ('US')) m(market)
   WHERE NOT EXISTS (SELECT 1 FROM public.execution_cost_policy p WHERE p.market = m.market AND p.scenario = 'policy' AND p.valid_to IS NULL);

  INSERT INTO public.data_quality_checks (run_id, as_of_date, trigger, market, timeframe, check_code, severity, n_affected, metric, threshold, message, sample)
  SELECT v_run, v_date, v_trg, a.market, v.timeframe::text, 'COST_POLICY_MISMATCH', 'critical', count(*)::int,
         max(abs(v.estimated_costs / v.capital - p.cost_rate_round_trip)), 0.000001,
         format('%s %s: %s trade(s) fechado(s) da carteira virtual com custo diferente da política %s.', a.market, v.timeframe, count(*), max(p.cost_rate_round_trip)),
         to_jsonb((array_agg(v.id ORDER BY v.closed_at DESC))[1:20])
    FROM public.virtual_portfolio_trades v
    JOIN public.assets a ON a.id = v.asset_id
    JOIN public.execution_cost_policy p ON p.market = a.market AND p.scenario = 'policy' AND p.valid_to IS NULL
   WHERE v.status = 'closed' AND v.estimated_costs IS NOT NULL AND v.capital > 0
     AND abs(v.estimated_costs / v.capital - p.cost_rate_round_trip) > 0.000001
   GROUP BY a.market, v.timeframe;

  -- 8) DAILY_SOURCE_DIVERGENCE (info): diário em candles vs candles_history diverge > 5 bps em O/H/L/C.
  INSERT INTO public.data_quality_checks (run_id, as_of_date, trigger, market, asset_id, symbol, timeframe, check_code, severity, n_affected, metric, threshold, message, sample)
  SELECT v_run, v_date, v_trg, a.market, c.asset_id, a.symbol, '1d', 'DAILY_SOURCE_DIVERGENCE', 'info', count(*)::int,
         max(greatest(abs(c.open/h.open-1), abs(c.high/h.high-1), abs(c.low/h.low-1), abs(c.close/h.close-1))) * 1e4, 5,
         format('%s 1d: %s barra(s) divergem > 5 bps entre candles e candles_history (máx %s bps). candles tem precedência no replay.', a.symbol, count(*),
                round(max(greatest(abs(c.open/h.open-1), abs(c.high/h.high-1), abs(c.low/h.low-1), abs(c.close/h.close-1))) * 1e4, 1)),
         to_jsonb((array_agg(c.ts ORDER BY c.ts DESC))[1:40])
    FROM public.candles c
    JOIN public.candles_history h ON h.asset_id = c.asset_id AND h.timeframe = c.timeframe AND h.ts = c.ts
    JOIN public.assets a ON a.id = c.asset_id
   WHERE c.timeframe = '1d' AND h.open > 0 AND h.high > 0 AND h.low > 0 AND h.close > 0
     AND greatest(abs(c.open/h.open-1), abs(c.high/h.high-1), abs(c.low/h.low-1), abs(c.close/h.close-1)) * 1e4 > 5
   GROUP BY a.market, c.asset_id, a.symbol;

  SELECT jsonb_build_object('run_id', v_run, 'as_of_date', v_date,
           'critical', count(*) FILTER (WHERE severity = 'critical'),
           'warn', count(*) FILTER (WHERE severity = 'warn'),
           'info', count(*) FILTER (WHERE severity = 'info'),
           'by_code', coalesce((SELECT jsonb_object_agg(check_code || ':' || severity, n)
                                  FROM (SELECT check_code, severity, count(*) AS n FROM public.data_quality_checks WHERE run_id = v_run GROUP BY 1, 2) g), '{}'::jsonb))
    INTO v_res
    FROM public.data_quality_checks WHERE run_id = v_run;

  INSERT INTO public.data_quality_checks (run_id, as_of_date, trigger, check_code, severity, n_affected, message, sample)
  VALUES (v_run, v_date, v_trg, 'RUN_SUMMARY', 'info', 0, 'Resumo da execução do monitor de qualidade de dado.', v_res);
  RETURN v_res;
END
$fn$;
REVOKE ALL ON FUNCTION public.refresh_data_quality(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_data_quality(text) TO service_role;

CREATE OR REPLACE VIEW public.v_data_quality_latest WITH (security_invoker = on) AS
SELECT q.* FROM public.data_quality_checks q
WHERE q.run_id = (SELECT r.run_id FROM public.data_quality_checks r WHERE r.check_code = 'RUN_SUMMARY' ORDER BY r.checked_at DESC LIMIT 1);
GRANT SELECT ON public.v_data_quality_latest TO anon, authenticated;

-- ===== Maturidade: correção do gate de custo e gate de DQ =====
CREATE OR REPLACE VIEW public.v_setup_maturity WITH (security_invoker = on) AS
WITH p AS (
  SELECT 30 AS n_obs, 100 AS n_cand, 5 AS min_windows, 0.60::numeric AS min_share_pos, 30 AS n_fwd_min, 1.96::numeric AS z
),
pol AS (
  SELECT market, cost_rate_round_trip AS rate FROM public.execution_cost_policy WHERE scenario = 'policy' AND valid_to IS NULL
),
co AS (
  SELECT o.engine_version, a.market, o.timeframe::text AS tf, o.setup_id,
         CASE WHEN o.sample_cohort = 'forward' THEN 'forward' ELSE 'historical' END AS evidence,
         ((CASE WHEN o.direction::text = 'long' THEN o.exit_price - o.entry_price ELSE o.entry_price - o.exit_price END) / o.entry_price) - pol.rate AS net_ret
  FROM public.v_candidate_outcomes_canonical o
  JOIN public.assets a ON a.id = o.asset_id
  JOIN pol ON pol.market = a.market
  WHERE o.source = 'signal' AND o.is_shadow = false AND o.status = 'closed' AND o.episode_role = 'primary'
    AND o.entry_price > 0 AND o.exit_price IS NOT NULL AND o.setup_id IS NOT NULL
),
co_h AS (
  SELECT engine_version, market, tf, setup_id, count(*)::numeric AS n, avg(net_ret) * 100 AS m, stddev_samp(net_ret) * 100 AS sd
  FROM co WHERE evidence = 'historical' GROUP BY 1, 2, 3, 4
),
co_f AS (
  SELECT engine_version, market, tf, setup_id, count(*)::numeric AS n, avg(net_ret) * 100 AS m, stddev_samp(net_ret) * 100 AS sd
  FROM co WHERE evidence = 'forward' GROUP BY 1, 2, 3, 4
),
lr AS (
  SELECT DISTINCT ON (engine_version, market, timeframe) id, engine_version, market, timeframe::text AS tf
  FROM public.wf_runs ORDER BY engine_version, market, timeframe, created_at DESC
),
wfa AS (
  SELECT lr.id AS wf_run_id, lr.engine_version, lr.market, lr.tf, w.setup_id,
         sum(w.n_closed)::numeric AS n,
         count(*) AS n_windows,
         count(*) FILTER (WHERE w.window_valid) AS n_valid,
         count(*) FILTER (WHERE w.window_valid AND w.net_policy_mean_pct > 0) AS n_pos,
         count(*) FILTER (WHERE w.window_valid AND w.net_stress_mean_pct > 0) AS n_pos_stress,
         sum(w.n_closed * w.net_policy_mean_pct) FILTER (WHERE w.n_closed > 0) AS s_b,
         sum((w.n_closed - 1) * coalesce(w.net_policy_sd_pct, 0) ^ 2 + w.n_closed * w.net_policy_mean_pct ^ 2) FILTER (WHERE w.n_closed > 0) AS q_b,
         sum(w.n_closed * w.net_stress_mean_pct) FILTER (WHERE w.n_closed > 0) AS s_s,
         sum((w.n_closed - 1) * coalesce(w.net_stress_sd_pct, 0) ^ 2 + w.n_closed * w.net_stress_mean_pct ^ 2) FILTER (WHERE w.n_closed > 0) AS q_s
  FROM lr JOIN public.backtest_windows w ON w.wf_run_id = lr.id
  GROUP BY 1, 2, 3, 4, 5
),
wff AS (
  SELECT w.wf_run_id, w.setup_id, array_agg(DISTINCT f ORDER BY f) AS flags
  FROM public.backtest_windows w CROSS JOIN LATERAL unnest(w.data_flags) AS f
  WHERE w.wf_run_id IN (SELECT id FROM lr) AND f NOT IN ('LOW_N', 'PARTIAL_WINDOW')
  GROUP BY 1, 2
),
wf AS (
  SELECT a.*,
         a.s_b / nullif(a.n, 0) AS m_b,
         sqrt(greatest((a.q_b - a.s_b ^ 2 / nullif(a.n, 0)) / nullif(a.n - 1, 0), 0)) AS sd_b,
         a.s_s / nullif(a.n, 0) AS m_s,
         sqrt(greatest((a.q_s - a.s_s ^ 2 / nullif(a.n, 0)) / nullif(a.n - 1, 0), 0)) AS sd_s,
         coalesce(f.flags, '{}') AS flags
  FROM wfa a LEFT JOIN wff f ON f.wf_run_id = a.wf_run_id AND f.setup_id = a.setup_id
),
gates AS (
  SELECT v.setup_id, a.market, v.timeframe::text AS tf,
         count(*) FILTER (WHERE abs(coalesce(v.estimated_costs, 0) / nullif(v.capital, 0) - pol.rate) > 1e-6) AS n_cost_mismatch
  FROM public.virtual_portfolio_trades v JOIN public.assets a ON a.id = v.asset_id JOIN pol ON pol.market = a.market
  WHERE v.setup_id IS NOT NULL AND v.status = 'closed' AND v.estimated_costs IS NOT NULL
  GROUP BY 1, 2, 3
),
keys AS (
  SELECT engine_version, market, tf, setup_id FROM co_h
  UNION SELECT engine_version, market, tf, setup_id FROM co_f
  UNION SELECT engine_version, market, tf, setup_id FROM wf
),
j AS (
  SELECT k.engine_version, k.market, k.tf, k.setup_id,
         CASE WHEN wf.setup_id IS NOT NULL THEN 'walk_forward' WHEN h.setup_id IS NOT NULL THEN 'candidate_outcomes' END AS hist_source,
         wf.wf_run_id,
         coalesce(wf.n, h.n, 0) AS h_n,
         coalesce(wf.m_b, h.m) AS h_m,
         coalesce(wf.sd_b, h.sd) AS h_sd,
         wf.m_s AS s_m, wf.sd_s AS s_sd,
         wf.n_windows, wf.n_valid, wf.n_pos, wf.n_pos_stress, wf.flags AS wf_flags,
         coalesce(f.n, 0) AS f_n, f.m AS f_m, f.sd AS f_sd,
         coalesce(g.n_cost_mismatch, 0) AS n_cost_mismatch
  FROM keys k
  LEFT JOIN wf  ON (wf.engine_version, wf.market, wf.tf, wf.setup_id) = (k.engine_version, k.market, k.tf, k.setup_id)
  LEFT JOIN co_h h ON (h.engine_version, h.market, h.tf, h.setup_id) = (k.engine_version, k.market, k.tf, k.setup_id)
  LEFT JOIN co_f f ON (f.engine_version, f.market, f.tf, f.setup_id) = (k.engine_version, k.market, k.tf, k.setup_id)
  LEFT JOIN gates g ON (g.setup_id, g.market, g.tf) = (k.setup_id, k.market, k.tf)
),
s AS (
  SELECT j.*,
         j.h_m - p.z * j.h_sd / sqrt(nullif(j.h_n, 0)) AS h_lo,
         j.h_m + p.z * j.h_sd / sqrt(nullif(j.h_n, 0)) AS h_hi,
         j.s_m - p.z * j.s_sd / sqrt(nullif(j.h_n, 0)) AS s_lo,
         j.s_m + p.z * j.s_sd / sqrt(nullif(j.h_n, 0)) AS s_hi,
         j.f_m - p.z * j.f_sd / sqrt(nullif(j.f_n, 0)) AS f_lo,
         j.f_m + p.z * j.f_sd / sqrt(nullif(j.f_n, 0)) AS f_hi
  FROM j CROSS JOIN p
),
st AS (
  SELECT s.*,
         CASE
           WHEN s.h_n < p.n_obs THEN 'embrionario'
           WHEN s.h_n < p.n_cand THEN 'em_observacao'
           WHEN s.h_hi <= 0 THEN 'degradado'
           WHEN s.hist_source = 'walk_forward' AND s.h_lo > 0
                AND s.n_valid >= p.min_windows
                AND s.n_pos::numeric / nullif(s.n_valid, 0) >= p.min_share_pos
                AND s.s_m > 0 THEN 'candidato'
           ELSE 'inconclusivo'
         END AS stage_historical
  FROM s CROSS JOIN p
)
SELECT su.code AS setup_code, st.setup_id, st.engine_version, st.market, st.tf AS timeframe,
       st.hist_source, st.wf_run_id,
       st.h_n::int AS n_hist, round(st.h_m, 4) AS hist_net_mean_pct, round(st.h_lo, 4) AS hist_net_ci_lo_pct, round(st.h_hi, 4) AS hist_net_ci_hi_pct,
       round(st.s_m, 4) AS hist_stress_mean_pct, round(st.s_lo, 4) AS hist_stress_ci_lo_pct, round(st.s_hi, 4) AS hist_stress_ci_hi_pct,
       st.n_windows AS wf_windows, st.n_valid AS wf_windows_valid, st.n_pos AS wf_windows_pos, st.n_pos_stress AS wf_windows_pos_stress,
       round(100.0 * st.n_pos / nullif(st.n_valid, 0), 1) AS wf_pct_windows_pos,
       st.f_n::int AS n_fwd, round(st.f_m, 4) AS fwd_net_mean_pct, round(st.f_lo, 4) AS fwd_net_ci_lo_pct,
       array_remove(ARRAY[
         CASE WHEN st.hist_source IS DISTINCT FROM 'walk_forward' THEN 'NO_WALK_FORWARD' END,
         CASE WHEN st.f_n < p.n_fwd_min THEN 'FORWARD_INSUFFICIENT' END,
         CASE WHEN st.f_n >= p.n_fwd_min AND st.f_hi <= 0 THEN 'FORWARD_NEGATIVE' END,
         CASE WHEN st.n_cost_mismatch > 0 THEN 'COST_INCONSISTENT_IN_DB' END
       ]::text[], NULL) || coalesce(st.wf_flags, '{}') AS gate_flags,
       st.stage_historical,
       CASE
         WHEN st.stage_historical = 'candidato' AND st.f_n >= p.n_fwd_min AND st.f_m > 0 AND st.f_lo > 0 AND st.n_cost_mismatch = 0 THEN 'maduro'
         ELSE st.stage_historical
       END AS stage_final,
       round(st.f_hi, 4) AS fwd_net_ci_hi_pct,
       st.n_cost_mismatch::int AS n_cost_mismatch
FROM st CROSS JOIN p JOIN public.setups su ON su.id = st.setup_id
;
GRANT SELECT ON public.v_setup_maturity TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.refresh_setup_maturity(p_trigger text DEFAULT 'manual')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_run    uuid := gen_random_uuid();
  v_date   date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_tested integer;
  v_pass   integer;
  v_rows   integer;
  v_dq_run uuid;
BEGIN
  SELECT q.run_id INTO v_dq_run FROM public.data_quality_checks q
   WHERE q.check_code = 'RUN_SUMMARY' ORDER BY q.checked_at DESC LIMIT 1;

  SELECT count(*) FILTER (WHERE hist_source = 'walk_forward' AND n_hist >= 100),
         count(*) FILTER (WHERE stage_historical = 'candidato')
    INTO v_tested, v_pass
    FROM public.v_setup_maturity;

  INSERT INTO public.setup_maturity (
    run_id, as_of_date, trigger, rules_version, setup_id, setup_code, engine_version, market, timeframe,
    stage, stage_historical, stage_before_dq, hist_source, wf_run_id,
    n_hist, hist_net_mean_pct, hist_net_ci_lo_pct, hist_net_ci_hi_pct,
    hist_stress_mean_pct, hist_stress_ci_lo_pct, hist_stress_ci_hi_pct,
    wf_windows, wf_windows_valid, wf_windows_pos, wf_windows_pos_stress, wf_pct_windows_pos,
    n_fwd, fwd_net_mean_pct, fwd_net_ci_lo_pct, fwd_net_ci_hi_pct,
    gate_flags, dq_flags, dq_blocked, reason, multiple_testing_note)
  SELECT v_run, v_date, coalesce(p_trigger, 'manual'), 'maturity-1.1', m.setup_id, m.setup_code, m.engine_version, m.market, m.timeframe,
         CASE WHEN d.blocked AND s.stage0 IN ('candidato','maduro') THEN 'inconclusivo' ELSE s.stage0 END,
         m.stage_historical, s.stage0, m.hist_source, m.wf_run_id,
         m.n_hist, m.hist_net_mean_pct, m.hist_net_ci_lo_pct, m.hist_net_ci_hi_pct,
         m.hist_stress_mean_pct, m.hist_stress_ci_lo_pct, m.hist_stress_ci_hi_pct,
         m.wf_windows, m.wf_windows_valid, m.wf_windows_pos, m.wf_windows_pos_stress, m.wf_pct_windows_pos,
         m.n_fwd, m.fwd_net_mean_pct, m.fwd_net_ci_lo_pct, m.fwd_net_ci_hi_pct,
         m.gate_flags, d.flags, d.blocked,
         concat_ws(' ',
           CASE WHEN d.blocked AND s.stage0 IN ('candidato','maduro')
                THEN 'Bloqueado por qualidade de dado (' || array_to_string(d.block_flags, ', ') || ').' END,
           CASE s.stage0
             WHEN 'embrionario' THEN format('N histórico %s < 30: amostra insuficiente até para observação.', m.n_hist)
             WHEN 'em_observacao' THEN format('N histórico %s < 100 (mínimo para candidato).', m.n_hist)
             WHEN 'degradado' THEN CASE WHEN m.hist_net_ci_hi_pct <= 0
                  THEN format('IC95 superior do líquido histórico %s%% <= 0: evidência negativa.', round(m.hist_net_ci_hi_pct, 2))
                  ELSE format('Forward com N %s e IC95 superior %s%% <= 0: evidência negativa no forward.', m.n_fwd, round(m.fwd_net_ci_hi_pct, 2)) END
             WHEN 'inconclusivo' THEN 'Não sobe para candidato: ' || coalesce(nullif(concat_ws('; ',
                  CASE WHEN m.hist_source IS DISTINCT FROM 'walk_forward' THEN 'sem walk-forward (fonte candidate_outcomes; teto é inconclusivo)' END,
                  CASE WHEN m.hist_net_ci_lo_pct IS NULL OR m.hist_net_ci_lo_pct <= 0 THEN format('IC95 inferior do líquido %s%% <= 0', coalesce(round(m.hist_net_ci_lo_pct, 2)::text, 'n/d')) END,
                  CASE WHEN m.hist_source = 'walk_forward' AND coalesce(m.wf_windows_valid, 0) < 5 THEN format('janelas válidas %s < 5', coalesce(m.wf_windows_valid, 0)) END,
                  CASE WHEN m.hist_source = 'walk_forward' AND coalesce(m.wf_pct_windows_pos, 0) < 60 THEN format('janelas positivas %s%% < 60%%', coalesce(m.wf_pct_windows_pos, 0)) END,
                  CASE WHEN m.hist_source = 'walk_forward' AND coalesce(m.hist_stress_mean_pct, -1) <= 0 THEN format('média sob estresse %s%% <= 0', coalesce(round(m.hist_stress_mean_pct, 2)::text, 'n/d')) END), ''), 'critérios não atendidos') || '.'
             WHEN 'candidato' THEN CASE WHEN m.n_fwd < 30
                  THEN format('Histórico aprovado; falta confirmação forward: N forward %s/30.', m.n_fwd)
                  ELSE format('Histórico aprovado; forward N %s com IC95 inferior %s%% ainda <= 0.', m.n_fwd, coalesce(round(m.fwd_net_ci_lo_pct, 2)::text, 'n/d')) END
             WHEN 'maduro' THEN format('Confirmado no forward: N %s, média %s%%, IC95 inferior %s%% > 0.', m.n_fwd, round(m.fwd_net_mean_pct, 2), round(m.fwd_net_ci_lo_pct, 2))
           END,
           CASE WHEN s.stage0 IN ('candidato','maduro') AND v_pass <= 1
                THEN format('Atenção: só %s de %s células testadas passou no histórico; a 95%% de confiança, ~%s passariam por acaso. Trate como hipótese até o forward confirmar.', v_pass, v_tested, round(v_tested * 0.05, 1)) END),
         CASE WHEN s.stage0 IN ('candidato','maduro') AND v_pass <= 1
              THEN format('%s de %s células testadas passaram; ~%s esperadas por acaso (5%%).', v_pass, v_tested, round(v_tested * 0.05, 1)) END
    FROM public.v_setup_maturity m
    CROSS JOIN LATERAL (
      SELECT CASE
               WHEN m.stage_historical IN ('candidato','inconclusivo') AND m.n_fwd >= 30 AND m.fwd_net_ci_hi_pct <= 0 THEN 'degradado'
               WHEN m.stage_historical = 'candidato' AND m.n_fwd >= 30 AND m.fwd_net_mean_pct > 0 AND m.fwd_net_ci_lo_pct > 0 THEN 'maduro'
               ELSE m.stage_historical
             END AS stage0
    ) s
    CROSS JOIN LATERAL (
      SELECT coalesce(array_agg(f ORDER BY f) FILTER (WHERE f NOT IN ('NO_WALK_FORWARD','FORWARD_INSUFFICIENT','FORWARD_NEGATIVE')), '{}') AS flags,
             coalesce(array_agg(f ORDER BY f) FILTER (WHERE f = 'COST_INCONSISTENT_IN_DB' OR f LIKE 'DQ_CRITICAL:%'), '{}') AS block_flags,
             coalesce(bool_or(f = 'COST_INCONSISTENT_IN_DB' OR f LIKE 'DQ_CRITICAL:%'), false) AS blocked
        FROM (
          SELECT unnest(m.gate_flags) AS f
          UNION
          SELECT 'DQ_CRITICAL:' || q.check_code FROM public.data_quality_checks q
           WHERE q.run_id = v_dq_run AND q.severity = 'critical' AND q.market = m.market
             AND (q.timeframe IS NULL OR q.timeframe = m.timeframe)
          UNION
          SELECT 'DQ_WARN:' || q.check_code FROM public.data_quality_checks q
           WHERE q.run_id = v_dq_run AND q.severity = 'warn' AND q.market = m.market
             AND (q.timeframe IS NULL OR q.timeframe = m.timeframe)
        ) gf
    ) d;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN jsonb_build_object('run_id', v_run, 'as_of_date', v_date, 'rows', v_rows, 'cells_tested', v_tested, 'historical_pass', v_pass);
END
$fn$;
REVOKE ALL ON FUNCTION public.refresh_setup_maturity(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_setup_maturity(text) TO service_role;
