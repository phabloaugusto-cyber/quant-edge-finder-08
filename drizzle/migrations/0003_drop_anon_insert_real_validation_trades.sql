DROP POLICY IF EXISTS real_validation_trades_public_insert ON public.real_validation_trades;
REVOKE INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public FROM anon;