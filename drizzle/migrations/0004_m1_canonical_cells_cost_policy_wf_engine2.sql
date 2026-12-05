-- Migration M1 (S0 + S1) — ADDITIVE ONLY. Creates new tables + 1 view. Does not alter or touch any existing table/row.
-- RLS pattern mirrors existing research tables (backtest_runs/candles): authenticated+anon SELECT, admin (is_admin()) write, service_role full.

-- S0: canonical backtest run per cell (engine_version, asset, timeframe)
CREATE TABLE public.backtest_canonical_cells (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  engine_version   text NOT NULL,
  market           text NOT NULL CHECK (market IN ('B3','US')),
  asset_id         uuid NOT NULL REFERENCES public.assets(id),
  timeframe        public.timeframe NOT NULL,
  backtest_run_id  uuid NOT NULL REFERENCES public.backtest_runs(id),
  selection_rule   text NOT NULL,
  n_rows           integer NOT NULL,
  n_primary        integer NOT NULL,
  first_signal_at  timestamptz,
  last_signal_at   timestamptz,
  n_candidate_runs integer NOT NULL,
  chosen_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (engine_version, asset_id, timeframe)
);

-- S1: single cost policy (seed = src/lib/simulation-policy.ts B3_COST_RATE / US_COST_RATE)
CREATE TABLE public.execution_cost_policy (
  id                           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  market                       text NOT NULL CHECK (market IN ('B3','US')),
  scenario                     text NOT NULL CHECK (scenario IN ('policy','stress_spread_p50','stress_spread_p99','stress_2x')),
  cost_rate_round_trip         numeric NOT NULL CHECK (cost_rate_round_trip >= 0),
  extra_spread_bps_round_trip  numeric NOT NULL DEFAULT 0,
  spread_source                text,
  valid_from                   date NOT NULL,
  valid_to                     date,
  note                         text,
  created_at                   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (market, scenario, valid_from)
);
INSERT INTO public.execution_cost_policy (market, scenario, cost_rate_round_trip, valid_from, note) VALUES
  ('B3','policy',0.0005,'2026-12-05','seed from simulation-policy.ts B3_COST_RATE'),
  ('US','policy',0.0001,'2026-12-05','seed from simulation-policy.ts US_COST_RATE');

CREATE TABLE public.wf_runs (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label            text NOT NULL,
  engine_version   text NOT NULL,
  market           text NOT NULL CHECK (market IN ('B3','US')),
  timeframe        public.timeframe NOT NULL,
  scheme           text NOT NULL CHECK (scheme IN ('rolling_blocks','anchored_expanding')),
  test_len_months  integer NOT NULL CHECK (test_len_months > 0),
  step_months      integer NOT NULL CHECK (step_months > 0),
  warmup_bars      integer NOT NULL DEFAULT 0,
  embargo_bars     integer NOT NULL DEFAULT 0,
  n_min_window     integer NOT NULL DEFAULT 10,
  range_start      date NOT NULL,
  range_end        date NOT NULL,
  source_backtest_run_ids uuid[] NOT NULL DEFAULT '{}',
  replay_version   text NOT NULL,
  data_segments    jsonb,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.backtest_windows (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wf_run_id              uuid NOT NULL REFERENCES public.wf_runs(id) ON DELETE CASCADE,
  setup_id               uuid NOT NULL REFERENCES public.setups(id),
  window_idx             integer NOT NULL,
  segment_id             integer NOT NULL DEFAULT 1,
  window_start           timestamptz NOT NULL,
  window_end             timestamptz NOT NULL,
  is_oos_engine2         boolean NOT NULL DEFAULT false,
  n_raw                  integer NOT NULL DEFAULT 0,
  n_independent          integer NOT NULL DEFAULT 0,
  n_closed               integer NOT NULL DEFAULT 0,
  n_crosses_boundary     integer NOT NULL DEFAULT 0,
  n_embargo_dropped      integer NOT NULL DEFAULT 0,
  gross_mean_pct         numeric, gross_sd_pct numeric,
  net_policy_mean_pct    numeric, net_policy_sd_pct numeric,
  net_policy_ci_lo_pct   numeric, net_policy_ci_hi_pct numeric,
  net_stress_mean_pct    numeric, net_stress_ci_lo_pct numeric,
  hit_rate_net_pct       numeric, avg_r numeric, max_dd_pts numeric, profit_factor_net numeric,
  window_valid           boolean NOT NULL DEFAULT false,
  data_flags             text[] NOT NULL DEFAULT '{}',
  computed_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (wf_run_id, setup_id, window_idx)
);
CREATE INDEX backtest_windows_setup_run_idx ON public.backtest_windows (setup_id, wf_run_id);

-- Historical candles kept OUT of public.candles (live Engine 1.0 reads only public.candles). Same columns as candles.
CREATE TABLE public.candles_history (
  id           bigserial PRIMARY KEY,
  asset_id     uuid NOT NULL REFERENCES public.assets(id),
  timeframe    public.timeframe NOT NULL,
  ts           timestamptz NOT NULL,
  open         numeric NOT NULL,
  high         numeric NOT NULL,
  low          numeric NOT NULL,
  close        numeric NOT NULL,
  volume       numeric NOT NULL DEFAULT 0,
  provider     text,
  ingested_at  timestamptz NOT NULL DEFAULT now(),
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (asset_id, timeframe, ts)
);
CREATE INDEX candles_history_lookup_idx ON public.candles_history (asset_id, timeframe, ts DESC);

-- Engine 2.0 (shadow) per-signal results, paired with Engine 1.0 on the same signal
CREATE TABLE public.engine2_signal_results (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  engine2_version  text NOT NULL DEFAULT '2.0-shadow',
  source_signal_id uuid NOT NULL REFERENCES public.signals(id),
  outcome_id       uuid REFERENCES public.candidate_outcomes(id),
  asset_id         uuid NOT NULL REFERENCES public.assets(id),
  setup_id         uuid REFERENCES public.setups(id),
  market           text NOT NULL CHECK (market IN ('B3','US')),
  timeframe        public.timeframe NOT NULL,
  direction        text NOT NULL CHECK (direction IN ('long','short')),
  mode             text NOT NULL CHECK (mode IN ('intraday','swing')),
  decided_at       timestamptz NOT NULL,
  entered_at       timestamptz,
  entry_price      numeric, stop_price numeric, target_price numeric,
  e2_allowed       boolean NOT NULL,
  e2_block_reason  text CHECK (e2_block_reason IS NULL OR e2_block_reason IN ('setup_blocked','us_before_10_ny','overnight_gap_gt_limit')),
  max_gap_pct      numeric,
  exit1_price numeric, exit1_at timestamptz, exit1_reason text,
  exit2_price numeric, exit2_at timestamptz, exit2_reason text,
  gross_ret1 numeric, gross_ret2 numeric,
  cost_rate_round_trip numeric NOT NULL,
  spread_bps_est   numeric,
  net_ret1 numeric, net_ret2 numeric,
  result_r1 numeric, result_r2 numeric,
  episode_id       uuid,
  episode_role     text CHECK (episode_role IS NULL OR episode_role IN ('primary','continuation')),
  evidence         text NOT NULL CHECK (evidence IN ('forward','historical_replay')),
  is_in_sample     boolean NOT NULL,
  rule_params      jsonb NOT NULL,
  status           text NOT NULL CHECK (status IN ('open','closed','excluded')),
  computed_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_signal_id, mode, engine2_version)
);
CREATE INDEX engine2_signal_results_cell_idx ON public.engine2_signal_results (market, timeframe, setup_id, evidence);

-- S0 view: candidate_outcomes with backtest rows restricted to the canonical run of each cell,
-- then 1 row per signal key (forward > backtest > historical; primary first). Read-only, respects caller RLS.
CREATE VIEW public.v_candidate_outcomes_canonical WITH (security_invoker = on) AS
SELECT DISTINCT ON (o.asset_id, o.timeframe, o.setup_id, o.direction, o.generated_at, o.engine_version) o.*
FROM public.candidate_outcomes o
LEFT JOIN public.backtest_canonical_cells cc
       ON cc.engine_version = o.engine_version AND cc.asset_id = o.asset_id AND cc.timeframe = o.timeframe
WHERE o.sample_cohort <> 'backtest' OR o.backtest_run_id = cc.backtest_run_id
ORDER BY o.asset_id, o.timeframe, o.setup_id, o.direction, o.generated_at, o.engine_version,
         CASE o.sample_cohort WHEN 'forward' THEN 0 WHEN 'backtest' THEN 1 ELSE 2 END,
         (o.episode_role = 'primary') DESC, o.id;

-- RLS + grants (same pattern as existing research tables)
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['backtest_canonical_cells','execution_cost_policy','wf_runs','backtest_windows','candles_history','engine2_signal_results'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('GRANT SELECT ON public.%I TO anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (true)', t||'_select', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO anon USING (true)', t||'_public_read', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin())', t||'_admin_write', t);
  END LOOP;
END $$;
GRANT SELECT ON public.v_candidate_outcomes_canonical TO anon, authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.candles_history_id_seq TO service_role;