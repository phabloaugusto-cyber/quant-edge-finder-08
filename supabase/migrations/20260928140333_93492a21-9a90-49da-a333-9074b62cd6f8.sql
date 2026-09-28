UPDATE public.virtual_portfolio_trades AS t
SET status = 'cancelled',
    closed_at = now(),
    ranking_details = t.ranking_details || jsonb_build_object('cancellation_reason', 'Entrada virtual registrada em 28/09 com preço e decisão de 25/09; preço não executável no momento do registro', 'cancellation_policy_version', '1')
WHERE t.status = 'open'
  AND t.selected_at >= '2026-09-28 12:00:00+00'::timestamptz
  AND t.selected_at < '2026-09-28 21:00:00+00'::timestamptz
  AND t.generated_at < '2026-09-28 03:00:00+00'::timestamptz
  AND t.ranking_details->>'entry_policy_version' IS NULL
  AND EXISTS (SELECT 1 FROM public.assets a WHERE a.id = t.asset_id AND a.market = 'B3');