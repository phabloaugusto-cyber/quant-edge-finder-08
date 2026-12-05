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
  WHERE v.setup_id IS NOT NULL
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

CREATE TABLE IF NOT EXISTS public.setup_maturity (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id                 uuid NOT NULL,
  as_of_date             date NOT NULL,
  computed_at            timestamptz NOT NULL DEFAULT now(),
  trigger                text NOT NULL DEFAULT 'manual',
  rules_version          text NOT NULL DEFAULT 'maturity-1',
  setup_id               uuid NOT NULL REFERENCES public.setups(id),
  setup_code             text NOT NULL,
  engine_version         text NOT NULL,
  market                 text NOT NULL CHECK (market IN ('B3','US')),
  timeframe              text NOT NULL,
  stage                  text NOT NULL CHECK (stage IN ('embrionario','em_observacao','inconclusivo','candidato','maduro','degradado')),
  stage_historical       text,
  stage_before_dq        text,
  hist_source            text,
  wf_run_id              uuid,
  n_hist                 integer,
  hist_net_mean_pct      numeric,
  hist_net_ci_lo_pct     numeric,
  hist_net_ci_hi_pct     numeric,
  hist_stress_mean_pct   numeric,
  hist_stress_ci_lo_pct  numeric,
  hist_stress_ci_hi_pct  numeric,
  wf_windows             integer,
  wf_windows_valid       integer,
  wf_windows_pos         integer,
  wf_windows_pos_stress  integer,
  wf_pct_windows_pos     numeric,
  n_fwd                  integer,
  fwd_net_mean_pct       numeric,
  fwd_net_ci_lo_pct      numeric,
  fwd_net_ci_hi_pct      numeric,
  gate_flags             text[] NOT NULL DEFAULT '{}',
  dq_flags               text[] NOT NULL DEFAULT '{}',
  dq_blocked             boolean NOT NULL DEFAULT false,
  reason                 text NOT NULL,
  multiple_testing_note  text,
  UNIQUE (run_id, setup_id, engine_version, market, timeframe)
);
CREATE INDEX IF NOT EXISTS setup_maturity_cell_idx ON public.setup_maturity (setup_id, engine_version, market, timeframe, computed_at DESC);
CREATE INDEX IF NOT EXISTS setup_maturity_date_idx ON public.setup_maturity (as_of_date DESC, computed_at DESC);
COMMENT ON TABLE public.setup_maturity IS 'Maturidade por setup x engine x mercado x timeframe, recalculada diariamente (refresh_setup_maturity). Só INSERT; a leitura usa v_setup_maturity_latest. Regras maturity-1: histórico no máximo candidato; maduro exige forward (N primário >= 30, IC95 inferior > 0); degradado só com IC95 superior <= 0; gate de qualidade de dado bloqueia promoção.';
ALTER TABLE public.setup_maturity ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS setup_maturity_public_read ON public.setup_maturity;
CREATE POLICY setup_maturity_public_read ON public.setup_maturity FOR SELECT TO anon, authenticated USING (true);
GRANT SELECT ON public.setup_maturity TO anon, authenticated;
GRANT ALL ON public.setup_maturity TO service_role;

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
BEGIN
  SELECT count(*) FILTER (WHERE hist_source = 'walk_forward' AND n_hist >= 100),
         count(*) FILTER (WHERE stage_historical = 'candidato')
    INTO v_tested, v_pass
    FROM public.v_setup_maturity;

  INSERT INTO public.setup_maturity (
    run_id, as_of_date, trigger, setup_id, setup_code, engine_version, market, timeframe,
    stage, stage_historical, stage_before_dq, hist_source, wf_run_id,
    n_hist, hist_net_mean_pct, hist_net_ci_lo_pct, hist_net_ci_hi_pct,
    hist_stress_mean_pct, hist_stress_ci_lo_pct, hist_stress_ci_hi_pct,
    wf_windows, wf_windows_valid, wf_windows_pos, wf_windows_pos_stress, wf_pct_windows_pos,
    n_fwd, fwd_net_mean_pct, fwd_net_ci_lo_pct, fwd_net_ci_hi_pct,
    gate_flags, dq_flags, dq_blocked, reason, multiple_testing_note)
  SELECT v_run, v_date, coalesce(p_trigger, 'manual'), m.setup_id, m.setup_code, m.engine_version, m.market, m.timeframe,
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
             coalesce(array_agg(f ORDER BY f) FILTER (WHERE f IN ('COST_INCONSISTENT_IN_DB')), '{}') AS block_flags,
             coalesce(bool_or(f IN ('COST_INCONSISTENT_IN_DB')), false) AS blocked
        FROM unnest(m.gate_flags) AS f
    ) d;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN jsonb_build_object('run_id', v_run, 'as_of_date', v_date, 'rows', v_rows, 'cells_tested', v_tested, 'historical_pass', v_pass);
END
$fn$;
REVOKE ALL ON FUNCTION public.refresh_setup_maturity(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_setup_maturity(text) TO service_role;

CREATE OR REPLACE VIEW public.v_setup_maturity_latest WITH (security_invoker = on) AS
SELECT sm.* FROM public.setup_maturity sm
WHERE sm.run_id = (SELECT s2.run_id FROM public.setup_maturity s2 ORDER BY s2.computed_at DESC LIMIT 1);
GRANT SELECT ON public.v_setup_maturity_latest TO anon, authenticated;