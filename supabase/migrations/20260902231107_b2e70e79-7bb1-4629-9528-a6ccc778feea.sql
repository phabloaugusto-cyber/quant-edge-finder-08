CREATE TABLE public.opportunity_episodes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id uuid NOT NULL REFERENCES public.assets(id),
  timeframe timeframe NOT NULL,
  direction trade_direction NOT NULL,
  setup_id uuid REFERENCES public.setups(id),
  is_shadow boolean NOT NULL DEFAULT false,
  engine_version text NOT NULL,
  status text NOT NULL DEFAULT 'open',
  started_at timestamptz NOT NULL,
  last_signal_at timestamptz NOT NULL,
  closed_at timestamptz,
  closed_reason text,
  signals_count integer NOT NULL DEFAULT 1,
  primary_outcome_id uuid,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.opportunity_episodes TO authenticated;
GRANT ALL ON public.opportunity_episodes TO service_role;
ALTER TABLE public.opportunity_episodes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "episodes_select_auth" ON public.opportunity_episodes FOR SELECT TO authenticated USING (true);

CREATE TRIGGER opportunity_episodes_updated_at BEFORE UPDATE ON public.opportunity_episodes
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE INDEX opportunity_episodes_key_idx ON public.opportunity_episodes (asset_id, timeframe, direction, setup_id, is_shadow, status);

ALTER TABLE public.candidate_outcomes
  ADD COLUMN episode_id uuid REFERENCES public.opportunity_episodes(id),
  ADD COLUMN episode_role text NOT NULL DEFAULT 'primary',
  ADD COLUMN episode_seq integer NOT NULL DEFAULT 1;

CREATE INDEX candidate_outcomes_episode_idx ON public.candidate_outcomes (episode_id);