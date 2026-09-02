ALTER TABLE public.candidate_outcomes
  ADD COLUMN IF NOT EXISTS signal_candle_at timestamptz,
  ADD COLUMN IF NOT EXISTS decision_created_at timestamptz,
  ADD COLUMN IF NOT EXISTS observation_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS sample_cohort text NOT NULL DEFAULT 'historical';

UPDATE public.candidate_outcomes co
SET signal_candle_at = co.generated_at,
    decision_created_at = COALESCE(s.created_at, r.created_at, co.created_at)
FROM (SELECT 1) x
LEFT JOIN public.signals s ON false
LEFT JOIN public.rejected_candidates r ON false
WHERE false;

UPDATE public.candidate_outcomes co
SET signal_candle_at = co.generated_at,
    decision_created_at = COALESCE(
      (SELECT s.created_at FROM public.signals s WHERE s.id = co.signal_id),
      (SELECT r.created_at FROM public.rejected_candidates r WHERE r.id = co.rejected_candidate_id),
      co.created_at
    );

UPDATE public.candidate_outcomes co
SET observation_started_at = GREATEST(co.generated_at, co.decision_created_at),
    sample_cohort = CASE
      WHEN co.decision_created_at >= COALESCE(
        (SELECT ev.validation_started_at FROM public.engine_versions ev WHERE ev.is_active ORDER BY ev.frozen_at DESC LIMIT 1),
        co.decision_created_at
      ) THEN 'forward'
      ELSE 'historical'
    END;

CREATE INDEX IF NOT EXISTS candidate_outcomes_cohort_idx ON public.candidate_outcomes (sample_cohort, status);