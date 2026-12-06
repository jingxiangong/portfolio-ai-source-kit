-- This fixture runs only in a fresh, disposable PostgreSQL service.
\set ON_ERROR_STOP on
\if :{?quota_setup_sql}
-- The Quick Start test runs in a second database after the roles are created.
\else
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
\endif
alter default privileges in schema public grant all on tables to public, anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated;
\if :{?quota_setup_sql}
\i :quota_setup_sql
\else
\ir ../../supabase/migrations/202611100001_portfolio_ai_analytics.sql
\ir ../../supabase/migrations/202611290001_portfolio_ai_quota_grants.sql
\ir ../../supabase/migrations/202611300001_portfolio_ai_analytics_rename.sql
\endif
alter default privileges in schema public revoke all on tables from public, anon, authenticated, service_role;
alter default privileges in schema public revoke execute on functions from anon, authenticated;

do $$
begin
  if not (select bool_and(relrowsecurity) from pg_class where oid in ('public.portfolio_ai_events'::regclass, 'public.portfolio_ai_quota'::regclass)) then
    raise exception 'Row-level security is not enabled';
  end if;
  if has_table_privilege('anon', 'public.portfolio_ai_events', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') or
     has_table_privilege('authenticated', 'public.portfolio_ai_events', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') or
     not has_table_privilege('service_role', 'public.portfolio_ai_events', 'insert') or
     has_table_privilege('service_role', 'public.portfolio_ai_events', 'SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') or
     has_table_privilege('anon', 'public.portfolio_ai_quota', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') or
     has_table_privilege('authenticated', 'public.portfolio_ai_quota', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') or
     has_table_privilege('service_role', 'public.portfolio_ai_quota', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') or
     has_function_privilege('anon', 'public.portfolio_ai_reserve_quota(integer,integer,numeric,numeric)', 'execute') or
     has_function_privilege('authenticated', 'public.portfolio_ai_reserve_quota(integer,integer,numeric,numeric)', 'execute') or
     not has_function_privilege('service_role', 'public.portfolio_ai_reserve_quota(integer,integer,numeric,numeric)', 'execute') then
    raise exception 'Unexpected table or function privileges';
  end if;
  if to_regclass('public.vincent_ai_events') is not null or to_regclass('public.vincent_ai_quota') is not null or
     to_regprocedure('public.vincent_ai_reserve_quota(integer,integer,numeric,numeric)') is not null then
    raise exception 'Fresh installation must expose only the canonical objects';
  end if;
end $$;

begin;
set local role service_role;
insert into public.portfolio_ai_events (session_id,event_type,page_path) values (gen_random_uuid(),'chat','/');
do $$ begin
  if public.portfolio_ai_reserve_quota(1,10,1,0.01) is distinct from true then
    raise exception 'First per-minute reservation failed';
  end if;
  if public.portfolio_ai_reserve_quota(1,10,1,0.01) is distinct from false then
    raise exception 'Per-minute limit failed';
  end if;
end $$;
reset role;
update public.portfolio_ai_quota set minute_start = minute_start - interval '1 minute';
set local role service_role;
do $$ begin
  if public.portfolio_ai_reserve_quota(1,10,1,0.01) is distinct from true then
    raise exception 'New minute did not allow a reservation';
  end if;
end $$;
reset role;
do $$ begin
  if not exists (select 1 from public.portfolio_ai_quota where quota_day = (now() at time zone 'UTC')::date
      and minute_start = date_trunc('minute', now()) and minute_requests = 1 and day_requests = 2 and reserved_usd = 0.02) then
    raise exception 'New minute did not reset the minute counter while preserving daily spend';
  end if;
end $$;
rollback;

begin;
set local role service_role;
do $$ begin
  if public.portfolio_ai_reserve_quota(10,1,1,0.01) is distinct from true then
    raise exception 'First per-day reservation failed';
  end if;
  if public.portfolio_ai_reserve_quota(10,1,1,0.01) is distinct from false then
    raise exception 'Per-day limit failed';
  end if;
end $$;
rollback;

begin;
set local role service_role;
do $$ begin
  if public.portfolio_ai_reserve_quota(10,10,0.015,0.01) is distinct from true then
    raise exception 'First budget reservation failed';
  end if;
  if public.portfolio_ai_reserve_quota(10,10,0.015,0.01) is distinct from false then
    raise exception 'Budget limit failed';
  end if;
end $$;
reset role;
do $$ begin
  if not exists (select 1 from public.portfolio_ai_quota where quota_day = (now() at time zone 'UTC')::date
      and minute_requests = 1 and day_requests = 1 and reserved_usd = 0.01) then
    raise exception 'A denied reservation changed the quota ledger';
  end if;
end $$;
rollback;
