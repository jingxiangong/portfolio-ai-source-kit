-- Use a separate empty database in the disposable service after quota-postgres.test.sql.
\set ON_ERROR_STOP on
alter default privileges in schema public grant all on tables to public, anon, authenticated, service_role;
\ir fixtures/legacy-analytics.sql
\ir ../../supabase/migrations/202611290001_portfolio_ai_quota_grants.sql
alter default privileges in schema public revoke all on tables from public, anon, authenticated, service_role;
create role portfolio_ai_fixture_reader nologin;
grant select on public.vincent_ai_events to portfolio_ai_fixture_reader;
create policy fixture_event_reader on public.vincent_ai_events for select to portfolio_ai_fixture_reader
  using (page_path = '/work/northlight');

set role service_role;
insert into public.vincent_ai_events (session_id, event_type, page_path, project_id)
values ('2b8fb811-6dc5-4d75-bf18-6ac308409597', 'recommendation_click', '/work/northlight', 'northlight');
do $$ begin
  if public.vincent_ai_reserve_quota(10, 5, 1, 0.03) is distinct from true then
    raise exception 'The historical reservation function failed';
  end if;
end $$;
reset role;
insert into public.vincent_ai_quota (quota_day, minute_start, minute_requests, day_requests, reserved_usd)
values ('2020-01-10', '2020-01-10 12:00:00+00', 2, 8, 0.240000);

create temporary table legacy_snapshot as
select events.oid as events_oid, quota.oid as quota_oid, reserve.oid as reserve_oid,
       events.relowner as events_owner, quota.relowner as quota_owner, reserve.proowner as reserve_owner,
       events.relacl as events_acl, quota.relacl as quota_acl, reserve.proacl as reserve_acl,
       'public.vincent_ai_events_created_at_idx'::regclass::oid as events_index_oid,
       (select oid from pg_constraint where conrelid = events.oid and contype = 'p') as events_pk_oid,
       (select oid from pg_constraint where conrelid = quota.oid and contype = 'p') as quota_pk_oid,
       (select oid from pg_policy where polrelid = events.oid and polname = 'fixture_event_reader') as policy_oid,
       (select jsonb_agg(to_jsonb(source_row) order by id) from public.vincent_ai_events source_row) as event_rows,
       (select jsonb_agg(to_jsonb(source_row) order by quota_day) from public.vincent_ai_quota source_row) as quota_rows
from pg_class events, pg_class quota, pg_proc reserve
where events.oid = 'public.vincent_ai_events'::regclass
  and quota.oid = 'public.vincent_ai_quota'::regclass
  and reserve.oid = 'public.vincent_ai_reserve_quota(integer,integer,numeric,numeric)'::regprocedure;

-- Reapplying the grants migration can reorder ACL entries without changing privileges.
create function pg_temp.sorted_acl(entries aclitem[]) returns text[]
language sql immutable strict as $$
  select array(select entry::text from unnest(entries) as acl(entry) order by entry::text)
$$;

-- A conflicting RPC must abort the entire upgrade, including either table rename.
create function public.portfolio_ai_reserve_quota(integer, integer, numeric, numeric)
returns boolean language sql as $$ select false $$;
\set ON_ERROR_STOP off
\ir ../../supabase/migrations/202611300001_portfolio_ai_analytics_rename.sql
\set ON_ERROR_STOP on
select set_config('portfolio_ai_test.collision_state', :'LAST_ERROR_SQLSTATE', false);
do $$ begin
  -- A statement after the collision can record the aborted transaction state instead of the original exception.
  if current_setting('portfolio_ai_test.collision_state') not in ('P0001', '25P02') or
     to_regclass('public.portfolio_ai_events') is not null or to_regclass('public.portfolio_ai_quota') is not null or
     to_regclass('public.vincent_ai_events')::oid is distinct from (select events_oid from legacy_snapshot) or
     to_regclass('public.vincent_ai_quota')::oid is distinct from (select quota_oid from legacy_snapshot) or
     to_regprocedure('public.vincent_ai_reserve_quota(integer,integer,numeric,numeric)')::oid is distinct from (select reserve_oid from legacy_snapshot) or
     public.portfolio_ai_reserve_quota(10, 5, 1, 0.03) is distinct from false then
    raise exception 'A conflicting canonical function must fail without changing the historical objects';
  end if;
end $$;
drop function public.portfolio_ai_reserve_quota(integer, integer, numeric, numeric);

\if :{?quota_upgrade_sql}
\i :quota_upgrade_sql
\else
\ir ../../supabase/migrations/202611300001_portfolio_ai_analytics_rename.sql
\endif
\ir ../../supabase/migrations/202611300001_portfolio_ai_analytics_rename.sql

do $$ begin
  if to_regclass('public.vincent_ai_events') is not null or to_regclass('public.vincent_ai_quota') is not null or
     to_regprocedure('public.vincent_ai_reserve_quota(integer,integer,numeric,numeric)') is not null then
    raise exception 'The upgrade left historical API names callable';
  end if;
  if not exists (
    select 1
    from legacy_snapshot expected
    join pg_class events on events.oid = expected.events_oid and events.oid = 'public.portfolio_ai_events'::regclass
    join pg_class quota on quota.oid = expected.quota_oid and quota.oid = 'public.portfolio_ai_quota'::regclass
    join pg_proc reserve on reserve.oid = expected.reserve_oid
      and reserve.oid = 'public.portfolio_ai_reserve_quota(integer,integer,numeric,numeric)'::regprocedure
    where events.relowner = expected.events_owner and quota.relowner = expected.quota_owner and reserve.proowner = expected.reserve_owner
      and pg_temp.sorted_acl(events.relacl) is not distinct from pg_temp.sorted_acl(expected.events_acl)
      and pg_temp.sorted_acl(quota.relacl) is not distinct from pg_temp.sorted_acl(expected.quota_acl)
      and pg_temp.sorted_acl(reserve.proacl) is not distinct from pg_temp.sorted_acl(expected.reserve_acl)
      and events.relrowsecurity and quota.relrowsecurity and reserve.prosecdef and 'search_path=""' = any(reserve.proconfig)
      and 'public.portfolio_ai_events_created_at_idx'::regclass::oid = expected.events_index_oid
      and exists (select 1 from pg_constraint where oid = expected.events_pk_oid and conname = 'portfolio_ai_events_pkey')
      and exists (select 1 from pg_constraint where oid = expected.quota_pk_oid and conname = 'portfolio_ai_quota_pkey')
      and exists (select 1 from pg_policy where oid = expected.policy_oid and polrelid = events.oid and polname = 'fixture_event_reader')
      and (select jsonb_agg(to_jsonb(source_row) order by id) from public.portfolio_ai_events source_row) = expected.event_rows
      and (select jsonb_agg(to_jsonb(source_row) order by quota_day) from public.portfolio_ai_quota source_row) = expected.quota_rows
  ) then
    raise exception 'The upgrade must preserve object identity, rows, owners, privileges, and safety settings';
  end if;
end $$;

begin;
set local role service_role;
insert into public.portfolio_ai_events (session_id, event_type, page_path)
values ('2b8fb811-6dc5-4d75-bf18-6ac308409597', 'chat', '/');
do $$ begin
  if public.portfolio_ai_reserve_quota(10, 1, 1, 0.03) is distinct from false then
    raise exception 'The upgraded RPC ignored the existing daily count';
  end if;
  if public.portfolio_ai_reserve_quota(10, 5, 0.05, 0.03) is distinct from false then
    raise exception 'The upgraded RPC ignored existing reserved spend';
  end if;
  if public.portfolio_ai_reserve_quota(10, 5, 0.06, 0.03) is distinct from true then
    raise exception 'The upgraded RPC did not permit a reservation with remaining quota';
  end if;
end $$;
reset role;
set local role portfolio_ai_fixture_reader;
do $$ begin
  if (select array_agg(page_path order by page_path) from public.portfolio_ai_events) is distinct from array['/work/northlight'] then
    raise exception 'The upgraded table must enforce the existing custom read policy';
  end if;
end $$;
reset role;
do $$ begin
  if not exists (select 1 from public.portfolio_ai_quota where quota_day = (now() at time zone 'UTC')::date
      and day_requests = 2 and reserved_usd = 0.06) then
    raise exception 'The upgraded RPC must add exactly one reservation to the existing ledger';
  end if;
end $$;
rollback;
