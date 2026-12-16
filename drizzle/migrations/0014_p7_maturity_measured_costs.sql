-- P7: v_setup_maturity passa a usar custos MEDIDOS (system_settings 'maturity.measured_costs'); sem a chave, usa a política (comportamento anterior).
-- Colunas idênticas; critérios estatísticos inalterados (N, IC95, janelas, % positivas, média de estresse > 0).
CREATE OR REPLACE VIEW public.v_setup_maturity AS
WITH p AS (
         SELECT 30 AS n_obs,
            100 AS n_cand,
            5 AS min_windows,
            0.60 AS min_share_pos,
            30 AS n_fwd_min,
            1.96 AS z
        ), pol AS (
         SELECT pp.market,
            pp.cost_rate_round_trip AS rate,
            COALESCE(((ss.value -> pp.market) ->> 'base'::text)::numeric, pp.cost_rate_round_trip) AS rate_base,
            ((ss.value -> pp.market) ->> 'stress'::text)::numeric AS rate_stress
           FROM execution_cost_policy pp
             LEFT JOIN system_settings ss ON ss.key = 'maturity.measured_costs'::text
          WHERE pp.scenario = 'policy'::text AND pp.valid_to IS NULL
        ), co AS (
         SELECT o.engine_version,
            a.market,
            o.timeframe::text AS tf,
            o.setup_id,
                CASE
                    WHEN o.sample_cohort = 'forward'::text THEN 'forward'::text
                    ELSE 'historical'::text
                END AS evidence,
                CASE
                    WHEN o.direction::text = 'long'::text THEN o.exit_price - o.entry_price
                    ELSE o.entry_price - o.exit_price
                END / o.entry_price - pol.rate_base AS net_ret
           FROM v_candidate_outcomes_canonical o
             JOIN assets a ON a.id = o.asset_id
             JOIN pol ON pol.market = a.market
          WHERE o.source = 'signal'::text AND o.is_shadow = false AND o.status = 'closed'::text AND o.episode_role = 'primary'::text AND o.entry_price > 0::numeric AND o.exit_price IS NOT NULL AND o.setup_id IS NOT NULL
        ), co_h AS (
         SELECT co.engine_version,
            co.market,
            co.tf,
            co.setup_id,
            count(*)::numeric AS n,
            avg(co.net_ret) * 100::numeric AS m,
            stddev_samp(co.net_ret) * 100::numeric AS sd
           FROM co
          WHERE co.evidence = 'historical'::text
          GROUP BY co.engine_version, co.market, co.tf, co.setup_id
        ), co_f AS (
         SELECT co.engine_version,
            co.market,
            co.tf,
            co.setup_id,
            count(*)::numeric AS n,
            avg(co.net_ret) * 100::numeric AS m,
            stddev_samp(co.net_ret) * 100::numeric AS sd
           FROM co
          WHERE co.evidence = 'forward'::text
          GROUP BY co.engine_version, co.market, co.tf, co.setup_id
        ), lr AS (
         SELECT DISTINCT ON (wf_runs.engine_version, wf_runs.market, wf_runs.timeframe) wf_runs.id,
            wf_runs.engine_version,
            wf_runs.market,
            wf_runs.timeframe::text AS tf,
            (wf_runs.params ->> 'policy_rt'::text)::numeric AS policy_rt
           FROM wf_runs
          ORDER BY wf_runs.engine_version, wf_runs.market, wf_runs.timeframe, wf_runs.created_at DESC
        ), wfa AS (
         SELECT lr.id AS wf_run_id,
            lr.engine_version,
            lr.market,
            lr.tf,
            w.setup_id,
            sum(w.n_closed)::numeric AS n,
            count(*) AS n_windows,
            count(*) FILTER (WHERE w.window_valid) AS n_valid,
            count(*) FILTER (WHERE w.window_valid AND x.bm > 0::numeric) AS n_pos,
            count(*) FILTER (WHERE w.window_valid AND x.sm > 0::numeric) AS n_pos_stress,
            sum(w.n_closed::numeric * x.bm) FILTER (WHERE w.n_closed > 0) AS s_b,
            sum((w.n_closed - 1)::numeric * (COALESCE(x.bsd, 0::numeric) ^ 2::numeric) + w.n_closed::numeric * (x.bm ^ 2::numeric)) FILTER (WHERE w.n_closed > 0) AS q_b,
            sum(w.n_closed::numeric * x.sm) FILTER (WHERE w.n_closed > 0) AS s_s,
            sum((w.n_closed - 1)::numeric * (COALESCE(x.ssd, 0::numeric) ^ 2::numeric) + w.n_closed::numeric * (x.sm ^ 2::numeric)) FILTER (WHERE w.n_closed > 0) AS q_s
           FROM lr
             JOIN backtest_windows w ON w.wf_run_id = lr.id
             JOIN pol ON pol.market = lr.market
             CROSS JOIN LATERAL ( SELECT w.net_policy_mean_pct - (pol.rate_base - COALESCE(lr.policy_rt, pol.rate)) * 100::numeric AS bm,
                    CASE WHEN pol.rate_stress IS NOT NULL THEN w.net_policy_mean_pct + COALESCE(lr.policy_rt, pol.rate) * 100::numeric - pol.rate_stress * 100::numeric ELSE w.net_stress_mean_pct END AS sm,
                    w.net_policy_sd_pct AS bsd,
                    CASE WHEN pol.rate_stress IS NOT NULL THEN w.net_policy_sd_pct ELSE w.net_stress_sd_pct END AS ssd) x
          GROUP BY lr.id, lr.engine_version, lr.market, lr.tf, w.setup_id
        ), wff AS (
         SELECT w.wf_run_id,
            w.setup_id,
            array_agg(DISTINCT f.f ORDER BY f.f) AS flags
           FROM backtest_windows w
             CROSS JOIN LATERAL unnest(w.data_flags) f(f)
          WHERE (w.wf_run_id IN ( SELECT lr.id
                   FROM lr)) AND (f.f <> ALL (ARRAY['LOW_N'::text, 'PARTIAL_WINDOW'::text]))
          GROUP BY w.wf_run_id, w.setup_id
        ), wf AS (
         SELECT a.wf_run_id,
            a.engine_version,
            a.market,
            a.tf,
            a.setup_id,
            a.n,
            a.n_windows,
            a.n_valid,
            a.n_pos,
            a.n_pos_stress,
            a.s_b,
            a.q_b,
            a.s_s,
            a.q_s,
            a.s_b / NULLIF(a.n, 0::numeric) AS m_b,
            sqrt(GREATEST((a.q_b - (a.s_b ^ 2::numeric) / NULLIF(a.n, 0::numeric)) / NULLIF(a.n - 1::numeric, 0::numeric), 0::numeric)) AS sd_b,
            a.s_s / NULLIF(a.n, 0::numeric) AS m_s,
            sqrt(GREATEST((a.q_s - (a.s_s ^ 2::numeric) / NULLIF(a.n, 0::numeric)) / NULLIF(a.n - 1::numeric, 0::numeric), 0::numeric)) AS sd_s,
            COALESCE(f.flags, '{}'::text[]) AS flags
           FROM wfa a
             LEFT JOIN wff f ON f.wf_run_id = a.wf_run_id AND f.setup_id = a.setup_id
        ), gates AS (
         SELECT v.setup_id,
            a.market,
            v.timeframe::text AS tf,
            count(*) FILTER (WHERE abs(COALESCE(v.estimated_costs, 0::numeric) / NULLIF(v.capital, 0::numeric) - pol.rate) > 0.000001) AS n_cost_mismatch
           FROM virtual_portfolio_trades v
             JOIN assets a ON a.id = v.asset_id
             JOIN pol ON pol.market = a.market
          WHERE v.setup_id IS NOT NULL AND v.status = 'closed'::trade_status AND v.estimated_costs IS NOT NULL
          GROUP BY v.setup_id, a.market, (v.timeframe::text)
        ), keys AS (
         SELECT co_h.engine_version,
            co_h.market,
            co_h.tf,
            co_h.setup_id
           FROM co_h
        UNION
         SELECT co_f.engine_version,
            co_f.market,
            co_f.tf,
            co_f.setup_id
           FROM co_f
        UNION
         SELECT wf.engine_version,
            wf.market,
            wf.tf,
            wf.setup_id
           FROM wf
        ), j AS (
         SELECT k.engine_version,
            k.market,
            k.tf,
            k.setup_id,
                CASE
                    WHEN wf.setup_id IS NOT NULL THEN 'walk_forward'::text
                    WHEN h.setup_id IS NOT NULL THEN 'candidate_outcomes'::text
                    ELSE NULL::text
                END AS hist_source,
            wf.wf_run_id,
            COALESCE(wf.n, h.n, 0::numeric) AS h_n,
            COALESCE(wf.m_b, h.m) AS h_m,
            COALESCE(wf.sd_b, h.sd) AS h_sd,
            wf.m_s AS s_m,
            wf.sd_s AS s_sd,
            wf.n_windows,
            wf.n_valid,
            wf.n_pos,
            wf.n_pos_stress,
            wf.flags AS wf_flags,
            COALESCE(f.n, 0::numeric) AS f_n,
            f.m AS f_m,
            f.sd AS f_sd,
            COALESCE(g.n_cost_mismatch, 0::bigint) AS n_cost_mismatch
           FROM keys k
             LEFT JOIN wf ON wf.engine_version = k.engine_version AND wf.market = k.market AND wf.tf = k.tf AND wf.setup_id = k.setup_id
             LEFT JOIN co_h h ON h.engine_version = k.engine_version AND h.market = k.market AND h.tf = k.tf AND h.setup_id = k.setup_id
             LEFT JOIN co_f f ON f.engine_version = k.engine_version AND f.market = k.market AND f.tf = k.tf AND f.setup_id = k.setup_id
             LEFT JOIN gates g ON g.setup_id = k.setup_id AND g.market = k.market AND g.tf = k.tf
        ), s AS (
         SELECT j.engine_version,
            j.market,
            j.tf,
            j.setup_id,
            j.hist_source,
            j.wf_run_id,
            j.h_n,
            j.h_m,
            j.h_sd,
            j.s_m,
            j.s_sd,
            j.n_windows,
            j.n_valid,
            j.n_pos,
            j.n_pos_stress,
            j.wf_flags,
            j.f_n,
            j.f_m,
            j.f_sd,
            j.n_cost_mismatch,
            j.h_m - p_1.z * j.h_sd / sqrt(NULLIF(j.h_n, 0::numeric)) AS h_lo,
            j.h_m + p_1.z * j.h_sd / sqrt(NULLIF(j.h_n, 0::numeric)) AS h_hi,
            j.s_m - p_1.z * j.s_sd / sqrt(NULLIF(j.h_n, 0::numeric)) AS s_lo,
            j.s_m + p_1.z * j.s_sd / sqrt(NULLIF(j.h_n, 0::numeric)) AS s_hi,
            j.f_m - p_1.z * j.f_sd / sqrt(NULLIF(j.f_n, 0::numeric)) AS f_lo,
            j.f_m + p_1.z * j.f_sd / sqrt(NULLIF(j.f_n, 0::numeric)) AS f_hi
           FROM j
             CROSS JOIN p p_1
        ), st AS (
         SELECT s.engine_version,
            s.market,
            s.tf,
            s.setup_id,
            s.hist_source,
            s.wf_run_id,
            s.h_n,
            s.h_m,
            s.h_sd,
            s.s_m,
            s.s_sd,
            s.n_windows,
            s.n_valid,
            s.n_pos,
            s.n_pos_stress,
            s.wf_flags,
            s.f_n,
            s.f_m,
            s.f_sd,
            s.n_cost_mismatch,
            s.h_lo,
            s.h_hi,
            s.s_lo,
            s.s_hi,
            s.f_lo,
            s.f_hi,
                CASE
                    WHEN s.h_n < p_1.n_obs::numeric THEN 'embrionario'::text
                    WHEN s.h_n < p_1.n_cand::numeric THEN 'em_observacao'::text
                    WHEN s.h_hi <= 0::numeric THEN 'degradado'::text
                    WHEN s.hist_source = 'walk_forward'::text AND s.h_lo > 0::numeric AND s.n_valid >= p_1.min_windows AND (s.n_pos::numeric / NULLIF(s.n_valid, 0)::numeric) >= p_1.min_share_pos AND s.s_m > 0::numeric THEN 'candidato'::text
                    ELSE 'inconclusivo'::text
                END AS stage_historical
           FROM s
             CROSS JOIN p p_1
        )
 SELECT su.code AS setup_code,
    st.setup_id,
    st.engine_version,
    st.market,
    st.tf AS timeframe,
    st.hist_source,
    st.wf_run_id,
    st.h_n::integer AS n_hist,
    round(st.h_m, 4) AS hist_net_mean_pct,
    round(st.h_lo, 4) AS hist_net_ci_lo_pct,
    round(st.h_hi, 4) AS hist_net_ci_hi_pct,
    round(st.s_m, 4) AS hist_stress_mean_pct,
    round(st.s_lo, 4) AS hist_stress_ci_lo_pct,
    round(st.s_hi, 4) AS hist_stress_ci_hi_pct,
    st.n_windows AS wf_windows,
    st.n_valid AS wf_windows_valid,
    st.n_pos AS wf_windows_pos,
    st.n_pos_stress AS wf_windows_pos_stress,
    round(100.0 * st.n_pos::numeric / NULLIF(st.n_valid, 0)::numeric, 1) AS wf_pct_windows_pos,
    st.f_n::integer AS n_fwd,
    round(st.f_m, 4) AS fwd_net_mean_pct,
    round(st.f_lo, 4) AS fwd_net_ci_lo_pct,
    array_remove(ARRAY[
        CASE
            WHEN st.hist_source IS DISTINCT FROM 'walk_forward'::text THEN 'NO_WALK_FORWARD'::text
            ELSE NULL::text
        END,
        CASE
            WHEN st.f_n < p.n_fwd_min::numeric THEN 'FORWARD_INSUFFICIENT'::text
            ELSE NULL::text
        END,
        CASE
            WHEN st.f_n >= p.n_fwd_min::numeric AND st.f_hi <= 0::numeric THEN 'FORWARD_NEGATIVE'::text
            ELSE NULL::text
        END,
        CASE
            WHEN st.n_cost_mismatch > 0 THEN 'COST_INCONSISTENT_IN_DB'::text
            ELSE NULL::text
        END], NULL::text) || COALESCE(st.wf_flags, '{}'::text[]) AS gate_flags,
    st.stage_historical,
        CASE
            WHEN st.stage_historical = 'candidato'::text AND st.f_n >= p.n_fwd_min::numeric AND st.f_m > 0::numeric AND st.f_lo > 0::numeric AND st.n_cost_mismatch = 0 THEN 'maduro'::text
            ELSE st.stage_historical
        END AS stage_final,
    round(st.f_hi, 4) AS fwd_net_ci_hi_pct,
    st.n_cost_mismatch::integer AS n_cost_mismatch
   FROM st
     CROSS JOIN p
     JOIN setups su ON su.id = st.setup_id;
