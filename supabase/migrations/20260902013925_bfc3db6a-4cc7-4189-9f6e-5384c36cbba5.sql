
CREATE TABLE public.ingestion_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL,
  asset_id uuid REFERENCES public.assets(id) ON DELETE CASCADE,
  timeframe public.timeframe,
  trigger text NOT NULL DEFAULT 'manual',
  status text NOT NULL DEFAULT 'running',
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  duration_ms integer,
  candles_fetched integer NOT NULL DEFAULT 0,
  candles_inserted integer NOT NULL DEFAULT 0,
  duplicates_skipped integer NOT NULL DEFAULT 0,
  gaps_detected integer NOT NULL DEFAULT 0,
  error text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.ingestion_runs TO authenticated;
GRANT ALL ON public.ingestion_runs TO service_role;
ALTER TABLE public.ingestion_runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "ingestion_runs_select" ON public.ingestion_runs FOR SELECT TO authenticated USING (true);
CREATE POLICY "ingestion_runs_admin_write" ON public.ingestion_runs FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE INDEX ingestion_runs_recent_idx ON public.ingestion_runs (started_at DESC);

CREATE TABLE public.asset_data_status (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id uuid NOT NULL REFERENCES public.assets(id) ON DELETE CASCADE,
  timeframe public.timeframe NOT NULL,
  provider text,
  last_candle_ts timestamptz,
  last_ingested_at timestamptz,
  last_success_at timestamptz,
  candles_total integer NOT NULL DEFAULT 0,
  gaps_detected integer NOT NULL DEFAULT 0,
  gap_details jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_stale boolean NOT NULL DEFAULT true,
  staleness_minutes integer,
  quality text NOT NULL DEFAULT 'unknown',
  last_error text,
  consecutive_failures integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (asset_id, timeframe)
);
GRANT SELECT ON public.asset_data_status TO authenticated;
GRANT ALL ON public.asset_data_status TO service_role;
ALTER TABLE public.asset_data_status ENABLE ROW LEVEL SECURITY;
CREATE POLICY "asset_data_status_select" ON public.asset_data_status FOR SELECT TO authenticated USING (true);
CREATE POLICY "asset_data_status_admin_write" ON public.asset_data_status FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE TRIGGER asset_data_status_updated_at BEFORE UPDATE ON public.asset_data_status
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE INDEX asset_data_status_quality_idx ON public.asset_data_status (quality);

ALTER TABLE public.candles ADD COLUMN IF NOT EXISTS ingested_at timestamptz NOT NULL DEFAULT now();
