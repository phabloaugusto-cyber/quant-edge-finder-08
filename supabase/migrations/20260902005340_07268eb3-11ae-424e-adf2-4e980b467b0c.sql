-- ============ 1. SIGNALS: novas colunas (auditoria + protection + confidence) ============
ALTER TABLE public.signals
  ADD COLUMN IF NOT EXISTS protection_score numeric,
  ADD COLUMN IF NOT EXISTS confidence_grade text,
  ADD COLUMN IF NOT EXISTS verdict text,
  ADD COLUMN IF NOT EXISTS sample_size integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS params_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS strategy_version_id uuid REFERENCES public.strategy_versions(id),
  ADD COLUMN IF NOT EXISTS analysis_run_id uuid;

-- ============ 2. ANALYSIS RUNS (funil) ============
CREATE TABLE IF NOT EXISTS public.analysis_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  engine_version text NOT NULL,
  trigger text NOT NULL DEFAULT 'manual',
  status text NOT NULL DEFAULT 'running',
  combinations_analyzed integer NOT NULL DEFAULT 0,
  technical_signals integer NOT NULL DEFAULT 0,
  valid_setups integer NOT NULL DEFAULT 0,
  statistical_edge integer NOT NULL DEFAULT 0,
  regime_compatible integer NOT NULL DEFAULT 0,
  risk_accepted integer NOT NULL DEFAULT 0,
  high_confidence integer NOT NULL DEFAULT 0,
  approved integer NOT NULL DEFAULT 0,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  error text
);
GRANT SELECT ON public.analysis_runs TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.analysis_runs TO authenticated;
GRANT ALL ON public.analysis_runs TO service_role;
ALTER TABLE public.analysis_runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "analysis_runs_select" ON public.analysis_runs FOR SELECT TO authenticated USING (true);
CREATE POLICY "analysis_runs_insert" ON public.analysis_runs FOR INSERT TO authenticated WITH CHECK (public.is_admin());
CREATE POLICY "analysis_runs_update" ON public.analysis_runs FOR UPDATE TO authenticated USING (public.is_admin());
CREATE POLICY "analysis_runs_delete" ON public.analysis_runs FOR DELETE TO authenticated USING (public.is_admin());
CREATE INDEX IF NOT EXISTS analysis_runs_started_idx ON public.analysis_runs (started_at DESC);

ALTER TABLE public.signals
  ADD CONSTRAINT signals_analysis_run_fk FOREIGN KEY (analysis_run_id) REFERENCES public.analysis_runs(id) ON DELETE SET NULL;

-- ============ 3. REJECTED CANDIDATES ============
CREATE TABLE IF NOT EXISTS public.rejected_candidates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  analysis_run_id uuid REFERENCES public.analysis_runs(id) ON DELETE SET NULL,
  asset_id uuid NOT NULL REFERENCES public.assets(id) ON DELETE CASCADE,
  setup_id uuid REFERENCES public.setups(id),
  engine_version text NOT NULL,
  timeframe public.timeframe NOT NULL,
  generated_at timestamptz NOT NULL DEFAULT now(),
  price numeric NOT NULL,
  direction public.trade_direction NOT NULL,
  opportunity_score numeric NOT NULL DEFAULT 0,
  protection_score numeric,
  confidence_grade text,
  sample_size integer NOT NULL DEFAULT 0,
  regime public.regime_type,
  stop_price numeric,
  target_price numeric,
  risk_reward numeric,
  rejected_stage text NOT NULL,
  rejection_reasons text[] NOT NULL DEFAULT '{}',
  indicators_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  params_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- acompanhamento hipotético posterior
  evaluated_at timestamptz,
  hypothetical_exit_price numeric,
  hypothetical_result_r numeric,
  hypothetical_hit_target boolean,
  hypothetical_hit_stop boolean,
  hypothetical_was_correct boolean,
  evaluation_details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.rejected_candidates TO authenticated;
GRANT ALL ON public.rejected_candidates TO service_role;
ALTER TABLE public.rejected_candidates ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rejected_select" ON public.rejected_candidates FOR SELECT TO authenticated USING (true);
CREATE POLICY "rejected_insert" ON public.rejected_candidates FOR INSERT TO authenticated WITH CHECK (public.is_admin());
CREATE POLICY "rejected_update" ON public.rejected_candidates FOR UPDATE TO authenticated USING (public.is_admin());
CREATE POLICY "rejected_delete" ON public.rejected_candidates FOR DELETE TO authenticated USING (public.is_admin());
CREATE INDEX IF NOT EXISTS rejected_asset_time_idx ON public.rejected_candidates (asset_id, generated_at DESC);
CREATE INDEX IF NOT EXISTS rejected_stage_idx ON public.rejected_candidates (rejected_stage, generated_at DESC);
CREATE INDEX IF NOT EXISTS rejected_pending_eval_idx ON public.rejected_candidates (generated_at) WHERE evaluated_at IS NULL;

-- ============ 4. ENGINE HEALTH (backtest vs oos vs paper vs real) ============
CREATE TABLE IF NOT EXISTS public.engine_health (
  id bigserial PRIMARY KEY,
  engine_version text NOT NULL,
  strategy_id uuid REFERENCES public.strategies(id) ON DELETE CASCADE,
  setup_id uuid REFERENCES public.setups(id) ON DELETE CASCADE,
  environment text NOT NULL CHECK (environment IN ('backtest','out_of_sample','paper','real')),
  sample_size integer NOT NULL DEFAULT 0,
  win_rate numeric,
  expectancy numeric,
  profit_factor numeric,
  payoff numeric,
  max_drawdown numeric,
  period_start timestamptz,
  period_end timestamptz,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  computed_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.engine_health TO authenticated;
GRANT ALL ON public.engine_health TO service_role;
ALTER TABLE public.engine_health ENABLE ROW LEVEL SECURITY;
CREATE POLICY "engine_health_select" ON public.engine_health FOR SELECT TO authenticated USING (true);
CREATE POLICY "engine_health_insert" ON public.engine_health FOR INSERT TO authenticated WITH CHECK (public.is_admin());
CREATE POLICY "engine_health_update" ON public.engine_health FOR UPDATE TO authenticated USING (public.is_admin());
CREATE POLICY "engine_health_delete" ON public.engine_health FOR DELETE TO authenticated USING (public.is_admin());
CREATE INDEX IF NOT EXISTS engine_health_version_env_idx ON public.engine_health (engine_version, environment, computed_at DESC);

-- ============ 5. STRATEGY STATUS + SUSPENSÕES ============
DO $$ BEGIN
  CREATE TYPE public.engine_status AS ENUM ('normal','attention','degrading','suspended','insufficient_data');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE public.strategies ADD COLUMN IF NOT EXISTS status public.engine_status NOT NULL DEFAULT 'insufficient_data';
ALTER TABLE public.strategies ADD COLUMN IF NOT EXISTS status_reason text;
ALTER TABLE public.strategies ADD COLUMN IF NOT EXISTS status_updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.setups ADD COLUMN IF NOT EXISTS status public.engine_status NOT NULL DEFAULT 'insufficient_data';
ALTER TABLE public.setups ADD COLUMN IF NOT EXISTS status_reason text;
ALTER TABLE public.setups ADD COLUMN IF NOT EXISTS status_updated_at timestamptz NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS public.strategy_suspensions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  strategy_id uuid REFERENCES public.strategies(id) ON DELETE CASCADE,
  setup_id uuid REFERENCES public.setups(id) ON DELETE CASCADE,
  previous_status public.engine_status,
  new_status public.engine_status NOT NULL,
  reason text NOT NULL,
  triggered_by text NOT NULL DEFAULT 'system',
  metrics jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.strategy_suspensions TO authenticated;
GRANT ALL ON public.strategy_suspensions TO service_role;
ALTER TABLE public.strategy_suspensions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "suspensions_select" ON public.strategy_suspensions FOR SELECT TO authenticated USING (true);
CREATE POLICY "suspensions_insert" ON public.strategy_suspensions FOR INSERT TO authenticated WITH CHECK (public.is_admin());
CREATE POLICY "suspensions_update" ON public.strategy_suspensions FOR UPDATE TO authenticated USING (public.is_admin());
CREATE POLICY "suspensions_delete" ON public.strategy_suspensions FOR DELETE TO authenticated USING (public.is_admin());
CREATE INDEX IF NOT EXISTS suspensions_created_idx ON public.strategy_suspensions (created_at DESC);

-- ============ 6. REAL VALIDATION TRADES (cadastro manual) ============
CREATE TABLE IF NOT EXISTS public.real_validation_trades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  signal_id uuid REFERENCES public.signals(id) ON DELETE SET NULL,
  asset_id uuid NOT NULL REFERENCES public.assets(id) ON DELETE CASCADE,
  setup_id uuid REFERENCES public.setups(id),
  engine_version text,
  direction public.trade_direction NOT NULL,
  status public.trade_status NOT NULL DEFAULT 'open',
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  expected_entry numeric,
  actual_entry numeric NOT NULL,
  stop_price numeric,
  target_price numeric,
  exit_price numeric,
  quantity numeric NOT NULL DEFAULT 0,
  costs numeric NOT NULL DEFAULT 0,
  slippage numeric,
  latency_ms integer,
  result_amount numeric,
  result_r numeric,
  opportunity_score numeric,
  protection_score numeric,
  confidence_grade text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.real_validation_trades TO authenticated;
GRANT ALL ON public.real_validation_trades TO service_role;
ALTER TABLE public.real_validation_trades ENABLE ROW LEVEL SECURITY;
CREATE POLICY "real_val_select" ON public.real_validation_trades FOR SELECT TO authenticated USING (true);
CREATE POLICY "real_val_insert" ON public.real_validation_trades FOR INSERT TO authenticated WITH CHECK (public.is_admin());
CREATE POLICY "real_val_update" ON public.real_validation_trades FOR UPDATE TO authenticated USING (public.is_admin());
CREATE POLICY "real_val_delete" ON public.real_validation_trades FOR DELETE TO authenticated USING (public.is_admin());
CREATE TRIGGER real_validation_trades_updated_at BEFORE UPDATE ON public.real_validation_trades
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE INDEX IF NOT EXISTS real_val_asset_idx ON public.real_validation_trades (asset_id, opened_at DESC);

-- ============ 7. SÉRIES EXTERNAS / MACRO ============
CREATE TABLE IF NOT EXISTS public.external_series (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  kind text NOT NULL DEFAULT 'macro',
  unit text,
  provider text,
  provider_symbol text,
  is_active boolean NOT NULL DEFAULT true,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.external_series TO authenticated;
GRANT ALL ON public.external_series TO service_role;
ALTER TABLE public.external_series ENABLE ROW LEVEL SECURITY;
CREATE POLICY "ext_series_select" ON public.external_series FOR SELECT TO authenticated USING (true);
CREATE POLICY "ext_series_insert" ON public.external_series FOR INSERT TO authenticated WITH CHECK (public.is_admin());
CREATE POLICY "ext_series_update" ON public.external_series FOR UPDATE TO authenticated USING (public.is_admin());
CREATE POLICY "ext_series_delete" ON public.external_series FOR DELETE TO authenticated USING (public.is_admin());
CREATE TRIGGER external_series_updated_at BEFORE UPDATE ON public.external_series
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE IF NOT EXISTS public.external_series_points (
  id bigserial PRIMARY KEY,
  series_id uuid NOT NULL REFERENCES public.external_series(id) ON DELETE CASCADE,
  ts timestamptz NOT NULL,
  value numeric NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (series_id, ts)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.external_series_points TO authenticated;
GRANT ALL ON public.external_series_points TO service_role;
ALTER TABLE public.external_series_points ENABLE ROW LEVEL SECURITY;
CREATE POLICY "ext_points_select" ON public.external_series_points FOR SELECT TO authenticated USING (true);
CREATE POLICY "ext_points_insert" ON public.external_series_points FOR INSERT TO authenticated WITH CHECK (public.is_admin());
CREATE POLICY "ext_points_update" ON public.external_series_points FOR UPDATE TO authenticated USING (public.is_admin());
CREATE POLICY "ext_points_delete" ON public.external_series_points FOR DELETE TO authenticated USING (public.is_admin());
CREATE INDEX IF NOT EXISTS ext_points_series_ts_idx ON public.external_series_points (series_id, ts DESC);

-- ============ 8. RELAÇÕES DO ATIVO ============
CREATE TABLE IF NOT EXISTS public.asset_relations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id uuid NOT NULL REFERENCES public.assets(id) ON DELETE CASCADE,
  related_asset_id uuid REFERENCES public.assets(id) ON DELETE CASCADE,
  series_id uuid REFERENCES public.external_series(id) ON DELETE CASCADE,
  relation_type text NOT NULL DEFAULT 'driver',
  weight numeric NOT NULL DEFAULT 1,
  expected_correlation numeric,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (related_asset_id IS NOT NULL OR series_id IS NOT NULL)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.asset_relations TO authenticated;
GRANT ALL ON public.asset_relations TO service_role;
ALTER TABLE public.asset_relations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "asset_rel_select" ON public.asset_relations FOR SELECT TO authenticated USING (true);
CREATE POLICY "asset_rel_insert" ON public.asset_relations FOR INSERT TO authenticated WITH CHECK (public.is_admin());
CREATE POLICY "asset_rel_update" ON public.asset_relations FOR UPDATE TO authenticated USING (public.is_admin());
CREATE POLICY "asset_rel_delete" ON public.asset_relations FOR DELETE TO authenticated USING (public.is_admin());
CREATE INDEX IF NOT EXISTS asset_relations_asset_idx ON public.asset_relations (asset_id);

-- ============ 9. CALENDÁRIO ECONÔMICO ============
CREATE TABLE IF NOT EXISTS public.economic_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text,
  title text NOT NULL,
  country text NOT NULL DEFAULT 'BR',
  importance text NOT NULL DEFAULT 'medium',
  scheduled_at timestamptz NOT NULL,
  actual_value numeric,
  forecast_value numeric,
  previous_value numeric,
  source text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.economic_events TO authenticated;
GRANT ALL ON public.economic_events TO service_role;
ALTER TABLE public.economic_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "eco_events_select" ON public.economic_events FOR SELECT TO authenticated USING (true);
CREATE POLICY "eco_events_insert" ON public.economic_events FOR INSERT TO authenticated WITH CHECK (public.is_admin());
CREATE POLICY "eco_events_update" ON public.economic_events FOR UPDATE TO authenticated USING (public.is_admin());
CREATE POLICY "eco_events_delete" ON public.economic_events FOR DELETE TO authenticated USING (public.is_admin());
CREATE INDEX IF NOT EXISTS eco_events_time_idx ON public.economic_events (scheduled_at DESC);

-- ============ 10. CONFIGURAÇÕES NOVAS ============
INSERT INTO public.system_settings (key, value, category, label, description) VALUES
('protection_weights',
 '{"proximity_resistance": 20, "volatility": 20, "market_context": 20, "model_divergence": 20, "event_risk": 20}'::jsonb,
 'protection', 'Pesos do Protection Engine',
 'Peso de cada fator contrário considerado ao medir o que pode fazer a operação dar errado (soma sugerida 100).'),
('protection_thresholds',
 '{"min_protection_score": 55, "warn_protection_score": 65, "max_adverse_factors": 3}'::jsonb,
 'protection', 'Limites de proteção',
 'Protection Score mínimo para aprovar, faixa de ressalva e número máximo de fatores contrários tolerados.'),
('confidence_rules',
 '{"min_sample_a": 400, "min_sample_b": 150, "min_sample_c": 40, "max_model_divergence": 20, "min_oos_ratio": 0.8}'::jsonb,
 'confidence', 'Regras de Confidence Grade',
 'Amostras mínimas para cada nota, divergência máxima entre modelos e razão mínima entre desempenho fora da amostra e backtest.'),
('degradation_rules',
 '{"warn_drop_pct": 10, "degrade_drop_pct": 20, "min_sample_to_judge": 30}'::jsonb,
 'engine_health', 'Detector de degradação',
 'Queda percentual do desempenho atual frente ao backtest que gera atenção ou alerta de degradação, e amostra mínima para julgar.'),
('auto_suspension',
 '{"enabled": false, "max_drawdown_pct": 15, "min_recent_expectancy": 0, "max_consecutive_losses": 6, "max_paper_vs_backtest_gap_pct": 25}'::jsonb,
 'engine_health', 'Suspensão automática',
 'Condições que podem suspender automaticamente uma estratégia. Desligado por padrão; toda suspensão fica registrada no histórico.')
ON CONFLICT (key) DO NOTHING;

-- séries macro iniciais (catálogo, ainda sem dados)
INSERT INTO public.external_series (code, name, kind, unit) VALUES
('IBOV','Ibovespa','index','pontos'),
('USDBRL','Dólar / Real','fx','BRL'),
('SELIC','Taxa Selic','rate','% a.a.'),
('DI1','Curva DI','rate','% a.a.'),
('IPCA','IPCA','macro','%'),
('VIX','VIX','index','pontos'),
('SPX','S&P 500','index','pontos'),
('NDX','Nasdaq 100','index','pontos'),
('BRENT','Petróleo Brent','commodity','USD'),
('IRON','Minério de ferro','commodity','USD')
ON CONFLICT (code) DO NOTHING;