DROP POLICY IF EXISTS setups_public_update ON public.setups;
DROP POLICY IF EXISTS system_settings_public_update ON public.system_settings;
DROP POLICY IF EXISTS backtest_runs_insert ON public.backtest_runs;
DROP POLICY IF EXISTS backtest_runs_update ON public.backtest_runs;
CREATE POLICY backtest_runs_insert ON public.backtest_runs FOR INSERT TO authenticated WITH CHECK ((select public.is_admin()));
CREATE POLICY backtest_runs_update ON public.backtest_runs FOR UPDATE TO authenticated USING ((select public.is_admin())) WITH CHECK ((select public.is_admin()));
REVOKE INSERT, UPDATE, DELETE ON public.setups, public.system_settings, public.backtest_runs FROM anon;