ALTER TABLE public.indicators
  ADD COLUMN IF NOT EXISTS params jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS calc_version text NOT NULL DEFAULT 'ind-1.0',
  ADD COLUMN IF NOT EXISTS computed_at timestamptz NOT NULL DEFAULT now();

CREATE UNIQUE INDEX IF NOT EXISTS indicators_unique_point
  ON public.indicators (asset_id, timeframe, ts, calc_version);

CREATE INDEX IF NOT EXISTS indicators_latest_idx
  ON public.indicators (asset_id, timeframe, ts DESC);

CREATE UNIQUE INDEX IF NOT EXISTS market_regimes_unique_point
  ON public.market_regimes (asset_id, scope, timeframe, ts);

CREATE UNIQUE INDEX IF NOT EXISTS signals_unique_point
  ON public.signals (asset_id, timeframe, generated_at, engine_version);

CREATE UNIQUE INDEX IF NOT EXISTS rejected_candidates_unique_point
  ON public.rejected_candidates (asset_id, timeframe, generated_at, engine_version);

CREATE INDEX IF NOT EXISTS candles_latest_idx
  ON public.candles (asset_id, timeframe, ts DESC);