DO $do$
DECLARE
  table_name text;
  read_tables text[] := ARRAY[
    'analysis_runs','asset_data_status','asset_relations','assets','backtest_runs',
    'candidate_outcomes','candles','data_providers','engine_health','engine_versions',
    'indicators','ingestion_runs','market_regimes','paper_trades','real_validation_trades',
    'rejected_candidates','setups','signal_factors','signal_scores','signals','strategies',
    'strategy_suspensions','system_logs','system_settings'
  ];
BEGIN
  FOREACH table_name IN ARRAY read_tables LOOP
    EXECUTE format('GRANT SELECT ON TABLE public.%I TO anon', table_name);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', table_name || '_public_read', table_name);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO anon USING (true)', table_name || '_public_read', table_name);
  END LOOP;
END
$do$;

GRANT INSERT, UPDATE, DELETE ON TABLE public.assets TO anon;
GRANT UPDATE ON TABLE public.setups TO anon;
GRANT UPDATE ON TABLE public.system_settings TO anon;
GRANT INSERT ON TABLE public.real_validation_trades TO anon;

CREATE POLICY assets_public_insert ON public.assets FOR INSERT TO anon WITH CHECK (true);
CREATE POLICY assets_public_update ON public.assets FOR UPDATE TO anon USING (true) WITH CHECK (true);
CREATE POLICY assets_public_delete ON public.assets FOR DELETE TO anon USING (true);
CREATE POLICY setups_public_update ON public.setups FOR UPDATE TO anon USING (true) WITH CHECK (true);
CREATE POLICY system_settings_public_update ON public.system_settings FOR UPDATE TO anon USING (true) WITH CHECK (true);
CREATE POLICY real_validation_trades_public_insert ON public.real_validation_trades FOR INSERT TO anon WITH CHECK (true);