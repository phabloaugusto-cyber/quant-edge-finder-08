create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

create or replace function public.call_cron_endpoint(_path text)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  _token text;
  _req_id bigint;
begin
  select decrypted_secret into _token from vault.decrypted_secrets where name = 'cron_job_token';
  if _token is null then
    raise exception 'cron_job_token nao configurado no vault';
  end if;
  select net.http_post(
    url := 'https://quant-edge-finder-08.lovable.app' || _path,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || _token),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  ) into _req_id;
  return _req_id;
end;
$$;

revoke all on function public.call_cron_endpoint(text) from public, anon, authenticated;