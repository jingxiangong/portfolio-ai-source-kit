-- Apply after 202611100001_vincent_ai_analytics.sql, including on existing installs.
-- Project-wide default privileges can grant the server role broader table access.
begin;

revoke all on table public.vincent_ai_events, public.vincent_ai_quota
  from public, anon, authenticated, service_role;
grant insert on table public.vincent_ai_events to service_role;
-- Quota updates go through the existing SECURITY DEFINER reservation function.

commit;
