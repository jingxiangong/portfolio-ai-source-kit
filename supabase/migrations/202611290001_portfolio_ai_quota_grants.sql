-- Apply after the analytics baseline, including on existing installs.
-- Project-wide default privileges can grant the server role broader table access.
begin;
set local search_path = pg_catalog, pg_temp;

do $$
declare
  events_table regclass := pg_catalog.to_regclass('public.portfolio_ai_events');
  quota_table regclass := pg_catalog.to_regclass('public.portfolio_ai_quota');
  legacy_events regclass := pg_catalog.to_regclass('public.vincent_ai_events');
  legacy_quota regclass := pg_catalog.to_regclass('public.vincent_ai_quota');
begin
  if events_table is null and quota_table is null then
    events_table := legacy_events;
    quota_table := legacy_quota;
  elsif legacy_events is not null or legacy_quota is not null then
    raise exception 'Both legacy and canonical Portfolio AI tables exist';
  end if;
  if events_table is null or quota_table is null then
    raise exception 'Portfolio AI analytics and quota tables are required';
  end if;

  execute pg_catalog.format('revoke all on table %s, %s from public, anon, authenticated, service_role', events_table, quota_table);
  execute pg_catalog.format('grant insert on table %s to service_role', events_table);
end;
$$;
-- Quota updates go through the existing SECURITY DEFINER reservation function.

commit;
