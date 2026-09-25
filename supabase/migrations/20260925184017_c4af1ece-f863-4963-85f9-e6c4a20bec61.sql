ALTER TABLE public.virtual_portfolio_trades
  DROP CONSTRAINT virtual_portfolio_trades_portfolio_key_check;

ALTER TABLE public.virtual_portfolio_trades
  ADD CONSTRAINT virtual_portfolio_trades_portfolio_key_check
  CHECK (portfolio_key IN ('opportunity_score', 'transparent_ranking', 'engine_approved'));
