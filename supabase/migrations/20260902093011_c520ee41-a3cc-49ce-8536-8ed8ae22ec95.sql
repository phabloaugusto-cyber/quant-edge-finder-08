-- 1. Engine version registry (immutable frozen configs)
CREATE TABLE public.engine_versions (
  version text PRIMARY KEY,
  label text NOT NULL,
  status text NOT NULL DEFAULT 'active',
  frozen_at timestamptz NOT NULL DEFAULT now(),
  validation_started_at timestamptz NOT NULL DEFAULT now(),
  is_active boolean NOT NULL DEFAULT true,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.engine_versions TO authenticated;
GRANT ALL ON public.engine_versions TO service_role;
ALTER TABLE public.engine_versions ENABLE ROW LEVEL SECURITY;
CREATE POLICY engine_versions_select ON public.engine_versions FOR SELECT TO authenticated USING (true);
CREATE POLICY engine_versions_insert ON public.engine_versions FOR INSERT TO authenticated WITH CHECK (public.is_admin());
CREATE POLICY engine_versions_update ON public.engine_versions FOR UPDATE TO authenticated USING (public.is_admin());
CREATE POLICY engine_versions_delete ON public.engine_versions FOR DELETE TO authenticated USING (public.is_admin());

-- 2. Forward validation marker on decision records
ALTER TABLE public.signals ADD COLUMN IF NOT EXISTS analysis_mode text NOT NULL DEFAULT 'forward_validation';
ALTER TABLE public.rejected_candidates ADD COLUMN IF NOT EXISTS analysis_mode text NOT NULL DEFAULT 'forward_validation';

-- Existing test rows were produced by the exact logic now frozen as 1.0
UPDATE public.signals SET engine_version = '1.0' WHERE engine_version = '1.1';
UPDATE public.rejected_candidates SET engine_version = '1.0' WHERE engine_version = '1.1';
UPDATE public.analysis_runs SET engine_version = '1.0' WHERE engine_version = '1.1';

-- 3. Outcome Engine tracking table (all candidates, approved and rejected)
CREATE TABLE public.candidate_outcomes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source text NOT NULL CHECK (source IN ('signal','rejected')),
  signal_id uuid REFERENCES public.signals(id) ON DELETE CASCADE,
  rejected_candidate_id uuid REFERENCES public.rejected_candidates(id) ON DELETE CASCADE,
  asset_id uuid NOT NULL REFERENCES public.assets(id),
  setup_id uuid REFERENCES public.setups(id),
  engine_version text NOT NULL,
  analysis_mode text NOT NULL DEFAULT 'forward_validation',
  timeframe public.timeframe NOT NULL,
  decision_status text NOT NULL,
  gate_decision text,
  is_shadow boolean NOT NULL DEFAULT false,
  direction public.trade_direction NOT NULL,
  generated_at timestamptz NOT NULL,
  entry_price numeric NOT NULL,
  stop_price numeric,
  target_price numeric,
  risk_per_unit numeric,
  opportunity_score numeric,
  protection_score numeric,
  confidence_grade text,
  sample_size integer NOT NULL DEFAULT 0,
  regime public.regime_type,
  status text NOT NULL DEFAULT 'tracking',
  first_hit text,
  outcome text,
  mfe numeric,
  mae numeric,
  mfe_r numeric,
  mae_r numeric,
  returns_by_horizon jsonb NOT NULL DEFAULT '{}'::jsonb,
  exit_price numeric,
  exit_ts timestamptz,
  result_r numeric,
  bars_to_outcome integer,
  minutes_to_outcome integer,
  bars_tracked integer NOT NULL DEFAULT 0,
  max_bars integer NOT NULL DEFAULT 40,
  evaluated_at timestamptz,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX candidate_outcomes_signal_uniq ON public.candidate_outcomes(signal_id) WHERE signal_id IS NOT NULL;
CREATE UNIQUE INDEX candidate_outcomes_rejected_uniq ON public.candidate_outcomes(rejected_candidate_id) WHERE rejected_candidate_id IS NOT NULL;
CREATE INDEX candidate_outcomes_status_idx ON public.candidate_outcomes(status, engine_version);
CREATE INDEX candidate_outcomes_asset_idx ON public.candidate_outcomes(asset_id, timeframe, generated_at DESC);

GRANT SELECT ON public.candidate_outcomes TO authenticated;
GRANT ALL ON public.candidate_outcomes TO service_role;
ALTER TABLE public.candidate_outcomes ENABLE ROW LEVEL SECURITY;
CREATE POLICY candidate_outcomes_select ON public.candidate_outcomes FOR SELECT TO authenticated USING (true);
CREATE POLICY candidate_outcomes_insert ON public.candidate_outcomes FOR INSERT TO authenticated WITH CHECK (public.is_admin());
CREATE POLICY candidate_outcomes_update ON public.candidate_outcomes FOR UPDATE TO authenticated USING (public.is_admin());
CREATE POLICY candidate_outcomes_delete ON public.candidate_outcomes FOR DELETE TO authenticated USING (public.is_admin());

CREATE TRIGGER candidate_outcomes_updated_at BEFORE UPDATE ON public.candidate_outcomes
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 4. Setting for outcome tracking horizons
INSERT INTO public.system_settings (key, value, category, label, description)
VALUES (
  'outcome_engine',
  '{"max_bars": {"15m": 32, "1h": 24, "1d": 20}, "horizons_bars": [1, 4, 12, 24], "reevaluate_closed": false}'::jsonb,
  'validation',
  'Outcome Engine',
  'Janela máxima de acompanhamento e horizontes de retorno por timeframe.'
)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.system_settings (key, value, category, label, description)
VALUES (
  'validation_status',
  '{"min_sample_preliminary": 30, "min_sample_consistent": 100, "degradation_expectancy": -0.05}'::jsonb,
  'validation',
  'Validation Status',
  'Tamanhos de amostra necessários para declarar evidência preliminar ou consistente.'
)
ON CONFLICT (key) DO NOTHING;