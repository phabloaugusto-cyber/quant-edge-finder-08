-- S5 (2026-12-05): walk-forward diário — aditivo. Não altera dados existentes.
-- 1) Metadados do runner
ALTER TABLE public.wf_runs ADD COLUMN IF NOT EXISTS params jsonb;
ALTER TABLE public.wf_runs ADD COLUMN IF NOT EXISTS cost_model jsonb;
COMMENT ON COLUMN public.wf_runs.cost_model IS 'S5: modelo de spread por ativo (bps round-trip, base e estresse) e método; o custo da política vem de execution_cost_policy.';
-- 2) Colunas extras por janela
ALTER TABLE public.backtest_windows ADD COLUMN IF NOT EXISTS n_excluded integer NOT NULL DEFAULT 0;
ALTER TABLE public.backtest_windows ADD COLUMN IF NOT EXISTS n_approved integer NOT NULL DEFAULT 0;
ALTER TABLE public.backtest_windows ADD COLUMN IF NOT EXISTS n_assets integer NOT NULL DEFAULT 0;
ALTER TABLE public.backtest_windows ADD COLUMN IF NOT EXISTS net_stress_sd_pct numeric;
ALTER TABLE public.backtest_windows ADD COLUMN IF NOT EXISTS net_stress_ci_hi_pct numeric;
COMMENT ON COLUMN public.backtest_windows.window_end IS 'S5: fim EXCLUSIVO — janela = [window_start, window_end).';
COMMENT ON COLUMN public.backtest_windows.net_policy_mean_pct IS 'S5: cenário BASE = custo da política (execution_cost_policy) + spread base (wf_runs.cost_model); % por operação.';
COMMENT ON COLUMN public.backtest_windows.net_stress_mean_pct IS 'S5: cenário ESTRESSE = 2x custo da política + spread de estresse (wf_runs.cost_model); % por operação.';
-- 3) View de maturidade: histórico (walk-forward quando existir) com teto 'candidato'; 'maduro' só com confirmação forward.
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
       END AS stage_final
FROM st CROSS JOIN p JOIN public.setups su ON su.id = st.setup_id
;
COMMENT ON VIEW public.v_setup_maturity IS 'S5: maturidade por setup x engine x mercado x timeframe. Histórico = walk-forward (backtest_windows do wf_run mais recente) ou candidate_outcomes canônico; teto histórico = candidato; maduro exige forward (n>=30, média e IC95 inferior > 0). Não escreve em setups.status.';
GRANT SELECT ON public.v_setup_maturity TO anon, authenticated;