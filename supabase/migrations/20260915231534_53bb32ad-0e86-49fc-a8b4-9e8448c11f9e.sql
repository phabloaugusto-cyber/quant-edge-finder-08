ALTER TABLE public.backtest_runs
  ADD COLUMN comparison_id uuid,
  ADD COLUMN comparison_role text;

CREATE INDEX backtest_runs_comparison_idx
  ON public.backtest_runs (comparison_id, engine_version)
  WHERE comparison_id IS NOT NULL;

ALTER TABLE public.backtest_runs
  ADD CONSTRAINT backtest_runs_comparison_role_check
  CHECK (comparison_role IS NULL OR comparison_role IN ('baseline', 'experimental'));
