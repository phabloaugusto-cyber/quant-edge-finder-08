CREATE TABLE public.backtest_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL,
  engine_version text NOT NULL,
  period_start timestamptz NOT NULL,
  period_end timestamptz NOT NULL,
  oos_start timestamptz,
  symbols text[] NOT NULL DEFAULT '{}',
  timeframes text[] NOT NULL DEFAULT '{}',
  quality_mode text NOT NULL DEFAULT 'all',
  status text NOT NULL DEFAULT 'pending',
  stage text NOT NULL DEFAULT 'Aguardando início',
  cells_total integer NOT NULL DEFAULT 0,
  cells_done integer NOT NULL DEFAULT 0,
  progress jsonb NOT NULL DEFAULT '{}'::jsonb,
  totals jsonb NOT NULL DEFAULT '{}'::jsonb,
  limitations jsonb NOT NULL DEFAULT '[]'::jsonb,
  error text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.backtest_runs TO authenticated;
GRANT ALL ON public.backtest_runs TO service_role;

ALTER TABLE public.backtest_runs ENABLE ROW LEVEL SECURITY;

CREATE POLICY backtest_runs_select ON public.backtest_runs FOR SELECT TO authenticated USING (true);
CREATE POLICY backtest_runs_insert ON public.backtest_runs FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY backtest_runs_update ON public.backtest_runs FOR UPDATE TO authenticated USING (true);
CREATE POLICY backtest_runs_delete ON public.backtest_runs FOR DELETE TO authenticated USING (public.is_admin());

CREATE TRIGGER backtest_runs_updated_at
BEFORE UPDATE ON public.backtest_runs
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

ALTER TABLE public.candidate_outcomes
  ADD COLUMN backtest_run_id uuid REFERENCES public.backtest_runs(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS candidate_outcomes_backtest_run_idx ON public.candidate_outcomes (backtest_run_id);