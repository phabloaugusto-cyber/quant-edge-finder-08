-- ============ ENUMS ============
create type public.app_role as enum ('admin','analyst','user');
create type public.timeframe as enum ('5m','15m','1h','4h','1d');
create type public.trade_direction as enum ('long','short','none');
create type public.regime_type as enum (
  'strong_uptrend','moderate_uptrend','strong_downtrend','moderate_downtrend',
  'sideways','low_volatility','high_volatility','extreme_volatility',
  'possible_reversal','undefined');
create type public.gate_decision as enum ('approved','blocked','review');
create type public.trade_status as enum ('open','closed','cancelled');
create type public.log_level as enum ('debug','info','warn','error');

-- ============ HELPERS ============
create or replace function public.update_updated_at_column()
returns trigger language plpgsql set search_path = public as $$
begin new.updated_at = now(); return new; end; $$;

-- ============ PROFILES / ROLES ============
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select, insert, update on public.profiles to authenticated;
grant all on public.profiles to service_role;
alter table public.profiles enable row level security;

create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.app_role not null,
  created_at timestamptz not null default now(),
  unique (user_id, role)
);
grant select on public.user_roles to authenticated;
grant all on public.user_roles to service_role;
alter table public.user_roles enable row level security;

create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role);
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_role(auth.uid(), 'admin');
$$;

create policy "profiles_select_own_or_admin" on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());
create policy "profiles_insert_own" on public.profiles for insert to authenticated
  with check (id = auth.uid());
create policy "profiles_update_own" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.update_updated_at_column();

create policy "user_roles_select_own_or_admin" on public.user_roles for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name',''))
  on conflict (id) do nothing;
  insert into public.user_roles (user_id, role)
  values (new.id, case when (select count(*) from public.user_roles) = 0 then 'admin'::public.app_role
                       else 'user'::public.app_role end)
  on conflict do nothing;
  return new;
end; $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============ ASSETS ============
create table public.assets (
  id uuid primary key default gen_random_uuid(),
  symbol text not null unique,
  name text,
  market text not null default 'B3',
  sector text,
  currency text not null default 'BRL',
  is_active boolean not null default true,
  provider_symbol text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select, insert, update, delete on public.assets to authenticated;
grant all on public.assets to service_role;
alter table public.assets enable row level security;
create index assets_active_idx on public.assets(is_active);
create trigger assets_updated_at before update on public.assets
  for each row execute function public.update_updated_at_column();

-- ============ CANDLES ============
create table public.candles (
  id bigserial primary key,
  asset_id uuid not null references public.assets(id) on delete cascade,
  timeframe public.timeframe not null,
  ts timestamptz not null,
  open numeric(18,6) not null,
  high numeric(18,6) not null,
  low numeric(18,6) not null,
  close numeric(18,6) not null,
  volume numeric(20,2) not null default 0,
  provider text,
  created_at timestamptz not null default now(),
  unique (asset_id, timeframe, ts)
);
grant select, insert, update, delete on public.candles to authenticated;
grant all on public.candles to service_role;
alter table public.candles enable row level security;
create index candles_lookup_idx on public.candles(asset_id, timeframe, ts desc);

-- ============ INDICATORS ============
create table public.indicators (
  id bigserial primary key,
  asset_id uuid not null references public.assets(id) on delete cascade,
  timeframe public.timeframe not null,
  ts timestamptz not null,
  values jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (asset_id, timeframe, ts)
);
grant select, insert, update, delete on public.indicators to authenticated;
grant all on public.indicators to service_role;
alter table public.indicators enable row level security;
create index indicators_lookup_idx on public.indicators(asset_id, timeframe, ts desc);

-- ============ MARKET REGIMES ============
create table public.market_regimes (
  id bigserial primary key,
  asset_id uuid references public.assets(id) on delete cascade,
  scope text not null default 'asset',
  timeframe public.timeframe not null,
  ts timestamptz not null default now(),
  regime public.regime_type not null,
  confidence numeric(5,2) not null default 0,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
grant select, insert, update, delete on public.market_regimes to authenticated;
grant all on public.market_regimes to service_role;
alter table public.market_regimes enable row level security;
create index market_regimes_lookup_idx on public.market_regimes(asset_id, timeframe, ts desc);

-- ============ STRATEGIES / SETUPS ============
create table public.strategies (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select, insert, update, delete on public.strategies to authenticated;
grant all on public.strategies to service_role;
alter table public.strategies enable row level security;
create trigger strategies_updated_at before update on public.strategies
  for each row execute function public.update_updated_at_column();

create table public.strategy_versions (
  id uuid primary key default gen_random_uuid(),
  strategy_id uuid not null references public.strategies(id) on delete cascade,
  version text not null,
  rules jsonb not null default '{}'::jsonb,
  weights jsonb not null default '{}'::jsonb,
  is_active boolean not null default false,
  notes text,
  created_at timestamptz not null default now(),
  unique (strategy_id, version)
);
grant select, insert, update, delete on public.strategy_versions to authenticated;
grant all on public.strategy_versions to service_role;
alter table public.strategy_versions enable row level security;

create table public.setups (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  description text,
  strategy_id uuid references public.strategies(id) on delete set null,
  rules jsonb not null default '{}'::jsonb,
  allowed_regimes public.regime_type[] not null default '{}',
  timeframes public.timeframe[] not null default '{}',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select, insert, update, delete on public.setups to authenticated;
grant all on public.setups to service_role;
alter table public.setups enable row level security;
create trigger setups_updated_at before update on public.setups
  for each row execute function public.update_updated_at_column();

-- ============ SIGNALS ============
create table public.signals (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references public.assets(id) on delete cascade,
  setup_id uuid references public.setups(id) on delete set null,
  engine_version text not null default '1.0',
  timeframe public.timeframe not null,
  generated_at timestamptz not null default now(),
  price numeric(18,6) not null,
  direction public.trade_direction not null,
  score numeric(5,2) not null,
  confidence numeric(5,2) not null default 0,
  classification text not null,
  regime public.regime_type,
  stop_price numeric(18,6),
  target_price numeric(18,6),
  risk_reward numeric(8,3),
  estimated_probability numeric(5,2),
  expected_value numeric(12,4),
  risk_engine_decision public.gate_decision not null default 'review',
  risk_gate_decision public.gate_decision not null default 'review',
  gate_reasons text[] not null default '{}',
  explanation jsonb not null default '{}'::jsonb,
  indicators_snapshot jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
grant select, insert on public.signals to authenticated;
grant all on public.signals to service_role;
alter table public.signals enable row level security;
create index signals_recent_idx on public.signals(generated_at desc);
create index signals_asset_idx on public.signals(asset_id, generated_at desc);
create index signals_score_idx on public.signals(score desc);

create table public.signal_scores (
  id bigserial primary key,
  signal_id uuid not null references public.signals(id) on delete cascade,
  factor text not null,
  score numeric(5,2) not null,
  weight numeric(5,2) not null default 0,
  unique (signal_id, factor)
);
grant select, insert on public.signal_scores to authenticated;
grant all on public.signal_scores to service_role;
alter table public.signal_scores enable row level security;

create table public.signal_factors (
  id bigserial primary key,
  signal_id uuid not null references public.signals(id) on delete cascade,
  kind text not null,
  label text not null,
  detail text
);
grant select, insert on public.signal_factors to authenticated;
grant all on public.signal_factors to service_role;
alter table public.signal_factors enable row level security;

create table public.risk_analysis (
  id uuid primary key default gen_random_uuid(),
  signal_id uuid not null references public.signals(id) on delete cascade,
  atr numeric(18,6),
  volatility numeric(12,6),
  stop_distance_pct numeric(8,4),
  target_distance_pct numeric(8,4),
  risk_reward numeric(8,3),
  strategy_drawdown numeric(8,4),
  consecutive_losses int not null default 0,
  correlation_exposure numeric(8,4),
  liquidity_score numeric(5,2),
  decision public.gate_decision not null default 'review',
  reasons text[] not null default '{}',
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
grant select, insert on public.risk_analysis to authenticated;
grant all on public.risk_analysis to service_role;
alter table public.risk_analysis enable row level security;

-- ============ PAPER TRADES ============
create table public.paper_trades (
  id uuid primary key default gen_random_uuid(),
  signal_id uuid references public.signals(id) on delete set null,
  asset_id uuid not null references public.assets(id) on delete cascade,
  direction public.trade_direction not null,
  status public.trade_status not null default 'open',
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  entry_price numeric(18,6) not null,
  stop_price numeric(18,6),
  target_price numeric(18,6),
  exit_price numeric(18,6),
  quantity numeric(18,4) not null default 100,
  risk_amount numeric(18,4),
  result_amount numeric(18,4),
  result_pct numeric(10,4),
  mfe numeric(10,4),
  mae numeric(10,4),
  duration_minutes int,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select, insert, update, delete on public.paper_trades to authenticated;
grant all on public.paper_trades to service_role;
alter table public.paper_trades enable row level security;
create index paper_trades_status_idx on public.paper_trades(status, opened_at desc);
create trigger paper_trades_updated_at before update on public.paper_trades
  for each row execute function public.update_updated_at_column();

create table public.trade_results (
  id bigserial primary key,
  signal_id uuid references public.signals(id) on delete cascade,
  paper_trade_id uuid references public.paper_trades(id) on delete cascade,
  evaluated_at timestamptz not null default now(),
  horizon_minutes int,
  actual_move_pct numeric(10,4),
  hit_target boolean,
  hit_stop boolean,
  was_correct boolean,
  details jsonb not null default '{}'::jsonb
);
grant select, insert, update on public.trade_results to authenticated;
grant all on public.trade_results to service_role;
alter table public.trade_results enable row level security;

-- ============ BACKTESTS ============
create table public.backtests (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  setup_id uuid references public.setups(id) on delete set null,
  engine_version text not null default '1.0',
  period_start timestamptz,
  period_end timestamptz,
  sample_type text not null default 'in_sample',
  params jsonb not null default '{}'::jsonb,
  status text not null default 'pending',
  created_at timestamptz not null default now()
);
grant select, insert, update, delete on public.backtests to authenticated;
grant all on public.backtests to service_role;
alter table public.backtests enable row level security;

create table public.backtest_results (
  id bigserial primary key,
  backtest_id uuid not null references public.backtests(id) on delete cascade,
  bucket_type text not null default 'overall',
  bucket_key text,
  occurrences int not null default 0,
  trades int not null default 0,
  win_rate numeric(6,3),
  avg_win numeric(12,4),
  avg_loss numeric(12,4),
  max_win numeric(12,4),
  max_loss numeric(12,4),
  payoff numeric(10,4),
  expectancy numeric(12,4),
  profit_factor numeric(10,4),
  cumulative_return numeric(12,4),
  max_drawdown numeric(10,4),
  sharpe numeric(10,4),
  sortino numeric(10,4),
  max_win_streak int,
  max_loss_streak int,
  details jsonb not null default '{}'::jsonb
);
grant select, insert, update, delete on public.backtest_results to authenticated;
grant all on public.backtest_results to service_role;
alter table public.backtest_results enable row level security;
create index backtest_results_idx on public.backtest_results(backtest_id, bucket_type);

-- ============ PERFORMANCE / ALERTS / LOGS / PROVIDERS / SETTINGS ============
create table public.performance_metrics (
  id bigserial primary key,
  scope text not null default 'system',
  scope_key text,
  period_start timestamptz,
  period_end timestamptz,
  metrics jsonb not null default '{}'::jsonb,
  computed_at timestamptz not null default now()
);
grant select, insert, update, delete on public.performance_metrics to authenticated;
grant all on public.performance_metrics to service_role;
alter table public.performance_metrics enable row level security;

create table public.alerts (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  severity text not null default 'info',
  title text not null,
  message text,
  asset_id uuid references public.assets(id) on delete set null,
  signal_id uuid references public.signals(id) on delete set null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);
grant select, insert, update, delete on public.alerts to authenticated;
grant all on public.alerts to service_role;
alter table public.alerts enable row level security;
create index alerts_recent_idx on public.alerts(created_at desc);

create table public.system_logs (
  id bigserial primary key,
  level public.log_level not null default 'info',
  source text not null,
  message text not null,
  context jsonb not null default '{}'::jsonb,
  duration_ms int,
  created_at timestamptz not null default now()
);
grant select, insert on public.system_logs to authenticated;
grant all on public.system_logs to service_role;
alter table public.system_logs enable row level security;
create index system_logs_recent_idx on public.system_logs(created_at desc);

create table public.data_providers (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  base_url text,
  is_active boolean not null default false,
  priority int not null default 100,
  capabilities jsonb not null default '{}'::jsonb,
  last_success_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select, insert, update, delete on public.data_providers to authenticated;
grant all on public.data_providers to service_role;
alter table public.data_providers enable row level security;
create trigger data_providers_updated_at before update on public.data_providers
  for each row execute function public.update_updated_at_column();

create table public.system_settings (
  key text primary key,
  value jsonb not null,
  category text not null default 'general',
  label text,
  description text,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
grant select, insert, update, delete on public.system_settings to authenticated;
grant all on public.system_settings to service_role;
alter table public.system_settings enable row level security;
create trigger system_settings_updated_at before update on public.system_settings
  for each row execute function public.update_updated_at_column();

-- ============ POLICIES: read for authenticated, write for admins ============
do $$
declare t text;
begin
  foreach t in array array['assets','candles','indicators','market_regimes','strategies',
    'strategy_versions','setups','signals','signal_scores','signal_factors','risk_analysis',
    'paper_trades','trade_results','backtests','backtest_results','performance_metrics',
    'alerts','system_logs','data_providers','system_settings']
  loop
    execute format('create policy %I on public.%I for select to authenticated using (true)', t||'_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.is_admin())', t||'_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (public.is_admin()) with check (public.is_admin())', t||'_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using (public.is_admin())', t||'_delete', t);
  end loop;
end $$;