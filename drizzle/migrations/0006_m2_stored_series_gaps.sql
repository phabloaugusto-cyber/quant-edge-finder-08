-- Migration M2 (S2) — additive: 6 nullable columns on asset_data_status + 2 functions. No existing column/row changed by the migration.
ALTER TABLE public.asset_data_status
  ADD COLUMN IF NOT EXISTS stored_gaps_count        integer,
  ADD COLUMN IF NOT EXISTS stored_multiday_gaps     integer,
  ADD COLUMN IF NOT EXISTS stored_intrasession_gaps integer,
  ADD COLUMN IF NOT EXISTS stored_max_gap_days      numeric,
  ADD COLUMN IF NOT EXISTS stored_gap_details       jsonb,
  ADD COLUMN IF NOT EXISTS stored_gaps_checked_at   timestamptz;

-- Gap scan over the STORED series (public.candles only).
-- intrasession: same UTC date and spacing > 1.5 x bar (same rule as ingest.server.ts detectGaps)
-- multiday: > 2 weekdays missing between consecutive candles (exchange holidays never close 3 consecutive weekdays)
CREATE OR REPLACE FUNCTION public.scan_stored_series_gaps(p_asset_id uuid, p_timeframe public.timeframe)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$
WITH s AS (
  SELECT CASE p_timeframe::text WHEN '1m' THEN 1 WHEN '5m' THEN 5 WHEN '15m' THEN 15 WHEN '1h' THEN 60 WHEN '4h' THEN 240 ELSE 1440 END AS step_min
),
c AS (
  SELECT ts, lag(ts) OVER (ORDER BY ts) AS prev_ts
  FROM public.candles WHERE asset_id = p_asset_id AND timeframe = p_timeframe
),
g AS (
  SELECT prev_ts, ts, extract(epoch FROM ts - prev_ts)/86400.0 AS gap_days,
         (p_timeframe::text <> '1d' AND (prev_ts AT TIME ZONE 'UTC')::date = (ts AT TIME ZONE 'UTC')::date) AS same_day
  FROM c WHERE prev_ts IS NOT NULL
),
f AS (
  SELECT g.*, CASE WHEN same_day THEN 'intrasession' ELSE 'multiday' END AS kind
  FROM g, s
  WHERE (same_day AND extract(epoch FROM ts - prev_ts) > 1.5 * s.step_min * 60)
     OR (NOT same_day AND (SELECT count(*) FROM generate_series((prev_ts AT TIME ZONE 'UTC')::date + 1,
                                                               (ts AT TIME ZONE 'UTC')::date - 1, interval '1 day') d
                           WHERE extract(isodow FROM d) < 6) > 2)
)
SELECT jsonb_build_object(
  'gaps', count(*),
  'multiday', count(*) FILTER (WHERE kind = 'multiday'),
  'intrasession', count(*) FILTER (WHERE kind = 'intrasession'),
  'max_gap_days', round(coalesce(max(gap_days), 0)::numeric, 2),
  'details', coalesce((SELECT jsonb_agg(jsonb_build_object('from', x.prev_ts, 'to', x.ts, 'days', round(x.gap_days::numeric, 2), 'kind', x.kind) ORDER BY x.gap_days DESC)
                       FROM (SELECT * FROM f ORDER BY gap_days DESC LIMIT 10) x), '[]'::jsonb))
FROM f;
$$;

-- Writes ONLY the stored_* columns, and turns quality 'ok' into 'gap' when the stored series has gaps.
-- Never touches is_stale / staleness / last_* / candles. 'stale' and 'error' keep precedence.
CREATE OR REPLACE FUNCTION public.refresh_asset_data_status_gaps(p_asset_id uuid, p_timeframe public.timeframe)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE r jsonb;
BEGIN
  r := public.scan_stored_series_gaps(p_asset_id, p_timeframe);
  UPDATE public.asset_data_status
     SET stored_gaps_count        = (r->>'gaps')::int,
         stored_multiday_gaps     = (r->>'multiday')::int,
         stored_intrasession_gaps = (r->>'intrasession')::int,
         stored_max_gap_days      = (r->>'max_gap_days')::numeric,
         stored_gap_details       = r->'details',
         stored_gaps_checked_at   = now(),
         quality = CASE WHEN quality = 'ok' AND (r->>'gaps')::int > 0 THEN 'gap' ELSE quality END
   WHERE asset_id = p_asset_id AND timeframe = p_timeframe;
  RETURN r;
END $$;

REVOKE ALL ON FUNCTION public.scan_stored_series_gaps(uuid, public.timeframe) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.refresh_asset_data_status_gaps(uuid, public.timeframe) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.scan_stored_series_gaps(uuid, public.timeframe) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.refresh_asset_data_status_gaps(uuid, public.timeframe) TO service_role;