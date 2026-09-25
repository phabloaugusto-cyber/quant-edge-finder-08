CREATE TABLE public.virtual_portfolio_trades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  portfolio_key text NOT NULL CHECK (portfolio_key IN ('opportunity_score', 'transparent_ranking')),
  source_type text NOT NULL CHECK (source_type IN ('signal', 'rejected')),
  signal_id uuid REFERENCES public.signals(id) ON DELETE SET NULL,
  rejected_candidate_id uuid REFERENCES public.rejected_candidates(id) ON DELETE SET NULL,
  analysis_run_id uuid REFERENCES public.analysis_runs(id) ON DELETE SET NULL,
  asset_id uuid NOT NULL REFERENCES public.assets(id) ON DELETE CASCADE,
  setup_id uuid REFERENCES public.setups(id) ON DELETE SET NULL,
  engine_version text NOT NULL,
  timeframe public.timeframe NOT NULL,
  direction public.trade_direction NOT NULL,
  decision_status text NOT NULL,
  generated_at timestamptz NOT NULL,
  selected_at timestamptz NOT NULL DEFAULT now(),
  status public.trade_status NOT NULL DEFAULT 'open',
  closed_at timestamptz,
  entry_price numeric NOT NULL,
  stop_price numeric,
  target_price numeric,
  exit_price numeric,
  capital numeric NOT NULL DEFAULT 100,
  quantity numeric NOT NULL,
  opportunity_score numeric,
  protection_score numeric,
  confidence_grade text,
  sample_size integer NOT NULL DEFAULT 0,
  risk_reward numeric,
  ranking_score numeric NOT NULL,
  rank_in_asset integer NOT NULL DEFAULT 1,
  rank_in_cycle integer NOT NULL,
  ranking_details jsonb NOT NULL DEFAULT '{}'::jsonb,
  gross_result numeric,
  estimated_costs numeric,
  net_result numeric,
  final_value numeric,
  result_r numeric,
  outcome text,
  outcome_id uuid REFERENCES public.candidate_outcomes(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT virtual_portfolio_source_present CHECK (
    (source_type = 'signal' AND signal_id IS NOT NULL AND rejected_candidate_id IS NULL)
    OR (source_type = 'rejected' AND rejected_candidate_id IS NOT NULL AND signal_id IS NULL)
  )
);

GRANT SELECT ON public.virtual_portfolio_trades TO anon;
GRANT SELECT ON public.virtual_portfolio_trades TO authenticated;
GRANT ALL ON public.virtual_portfolio_trades TO service_role;

ALTER TABLE public.virtual_portfolio_trades ENABLE ROW LEVEL SECURITY;

CREATE POLICY virtual_portfolio_trades_public_read
ON public.virtual_portfolio_trades
FOR SELECT
TO anon, authenticated
USING (true);

CREATE UNIQUE INDEX virtual_portfolio_trades_signal_unique
ON public.virtual_portfolio_trades (portfolio_key, signal_id)
WHERE signal_id IS NOT NULL;

CREATE UNIQUE INDEX virtual_portfolio_trades_rejected_unique
ON public.virtual_portfolio_trades (portfolio_key, rejected_candidate_id)
WHERE rejected_candidate_id IS NOT NULL;

CREATE UNIQUE INDEX virtual_portfolio_trades_one_open_per_asset
ON public.virtual_portfolio_trades (portfolio_key, asset_id)
WHERE status = 'open';

CREATE INDEX virtual_portfolio_trades_recent_idx
ON public.virtual_portfolio_trades (portfolio_key, selected_at DESC);

CREATE TRIGGER virtual_portfolio_trades_updated_at
BEFORE UPDATE ON public.virtual_portfolio_trades
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();