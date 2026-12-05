-- Migration M1b — fix for the S0 view created in M1: include `source` in the dedup key so a 'signal' row and a
-- 'rejected' row for the same candle/setup/direction are not collapsed (7 forward keys have both). View-only change.
CREATE OR REPLACE VIEW public.v_candidate_outcomes_canonical WITH (security_invoker = on) AS
SELECT DISTINCT ON (o.asset_id, o.timeframe, o.setup_id, o.direction, o.generated_at, o.engine_version, o.source) o.*
FROM public.candidate_outcomes o
LEFT JOIN public.backtest_canonical_cells cc
       ON cc.engine_version = o.engine_version AND cc.asset_id = o.asset_id AND cc.timeframe = o.timeframe
WHERE o.sample_cohort <> 'backtest' OR o.backtest_run_id = cc.backtest_run_id
ORDER BY o.asset_id, o.timeframe, o.setup_id, o.direction, o.generated_at, o.engine_version, o.source,
         CASE o.sample_cohort WHEN 'forward' THEN 0 WHEN 'backtest' THEN 1 ELSE 2 END,
         (o.episode_role = 'primary') DESC, o.id;