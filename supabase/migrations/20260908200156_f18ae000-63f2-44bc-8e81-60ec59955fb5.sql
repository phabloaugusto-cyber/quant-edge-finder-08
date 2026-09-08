-- INSTRUMENTAÇÃO RETROATIVA (não altera nenhuma decisão, score, gate ou snapshot).
-- Marca em candidate_outcomes.details os candidatos cuja janela de cálculo
-- (50 barras anteriores à decisão) continha barras de preenchimento do
-- provedor, identificadas e removidas em 2026-09-08.
with slots as (
  select asset_id, timeframe, ts
  from public.candles
  where timeframe <> '1d'
    and ingested_at > '2026-09-08 19:40:00+00'
    and ingested_at > ts + interval '90 minutes'
),
afetados as (
  select co.id
  from public.candidate_outcomes co
  where co.timeframe <> '1d'
    and exists (
      select 1 from slots s
      where s.asset_id = co.asset_id
        and s.timeframe = co.timeframe
        and s.ts <= co.generated_at
        and s.ts > co.generated_at - 50 * (case co.timeframe when '15m' then interval '15 minutes' else interval '1 hour' end)
    )
)
update public.candidate_outcomes co
set details = coalesce(co.details, '{}'::jsonb) || jsonb_build_object(
  'data_quality_flag', jsonb_build_object(
    'state', 'contaminated_input',
    'identified_at', '2026-09-08',
    'label', 'Decisão potencialmente afetada por dado contaminado, identificado retroativamente em 08/09/2026',
    'detail', 'A janela de cálculo desta decisão continha barras de preenchimento do provedor (volume 0, OHLC idênticos). A decisão original foi preservada sem alteração; esta é apenas uma anotação de qualidade de dado.',
    'kind', 'placeholder_bars_in_lookback'
  )
)
from afetados a
where co.id = a.id;

-- Segunda classe, distinta: a barra de abertura de 1h (13:00 UTC) vem do
-- provedor com preço real mas volume zero. Afeta indicadores de volume,
-- não afeta preço/ATR.
with vol0 as (
  select asset_id, timeframe, ts from public.candles
  where timeframe = '1h' and volume <= 0
),
afetados as (
  select co.id
  from public.candidate_outcomes co
  where co.timeframe = '1h'
    and exists (
      select 1 from vol0 v
      where v.asset_id = co.asset_id and v.timeframe = co.timeframe
        and v.ts <= co.generated_at and v.ts > co.generated_at - interval '50 hours'
    )
)
update public.candidate_outcomes co
set details = coalesce(co.details, '{}'::jsonb) || jsonb_build_object(
  'data_quality_flag', jsonb_build_object(
    'state', 'missing_volume_input',
    'identified_at', '2026-09-08',
    'label', 'Decisão com volume ausente na barra de abertura, identificado retroativamente em 08/09/2026',
    'detail', 'A janela de cálculo continha a barra de abertura de 1h entregue pelo provedor com volume zero (preço real). Indicadores de volume podem estar subestimados; preço e ATR não são afetados. Decisão original preservada.',
    'kind', 'zero_volume_opening_bar'
  )
)
from afetados a
where co.id = a.id;