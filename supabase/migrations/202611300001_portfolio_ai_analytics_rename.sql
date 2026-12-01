-- Upgrade the legacy analytics objects in place. A fresh install already uses these names.
begin;
set local lock_timeout = '15s';
set local search_path = pg_catalog, pg_temp;

do $migration$
declare
  legacy_events regclass := pg_catalog.to_regclass('public.vincent_ai_events');
  legacy_quota regclass := pg_catalog.to_regclass('public.vincent_ai_quota');
  legacy_reserve regprocedure := pg_catalog.to_regprocedure('public.vincent_ai_reserve_quota(integer,integer,numeric,numeric)');
  current_events regclass := pg_catalog.to_regclass('public.portfolio_ai_events');
  current_quota regclass := pg_catalog.to_regclass('public.portfolio_ai_quota');
  current_reserve regprocedure := pg_catalog.to_regprocedure('public.portfolio_ai_reserve_quota(integer,integer,numeric,numeric)');
  legacy_constraint record;
begin
  if legacy_events is null and legacy_quota is null and legacy_reserve is null
     and current_events is not null and current_quota is not null and current_reserve is not null then
    return;
  end if;
  if legacy_events is null or legacy_quota is null or legacy_reserve is null
     or current_events is not null or current_quota is not null or current_reserve is not null then
    raise exception 'Portfolio AI analytics rename requires one complete legacy or canonical object set';
  end if;

  -- Wait for any active legacy reservation before changing the RPC's lock key.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('vincent_ai_quota'));
  alter table public.vincent_ai_events rename to portfolio_ai_events;
  alter table public.vincent_ai_quota rename to portfolio_ai_quota;
  if exists (
    select 1 from pg_catalog.pg_index
    where indrelid = legacy_events and indexrelid = pg_catalog.to_regclass('public.vincent_ai_events_created_at_idx')
  ) then
    alter index public.vincent_ai_events_created_at_idx rename to portfolio_ai_events_created_at_idx;
  end if;

  -- Renaming the kit's primary key constraints also renames their backing indexes.
  for legacy_constraint in
    select conrelid::regclass as relation, conname
    from pg_catalog.pg_constraint
    where contype in ('c', 'n', 'p') and (
      (conrelid = legacy_events and conname in (
        'vincent_ai_events_pkey',
        'vincent_ai_events_event_type_check', 'vincent_ai_events_page_path_check',
        'vincent_ai_events_project_id_check', 'vincent_ai_events_question_category_check',
        'vincent_ai_events_answer_status_check', 'vincent_ai_events_model_check',
        'vincent_ai_events_input_tokens_check', 'vincent_ai_events_output_tokens_check',
        'vincent_ai_events_latency_ms_check',
        'vincent_ai_events_id_not_null', 'vincent_ai_events_session_id_not_null',
        'vincent_ai_events_event_type_not_null', 'vincent_ai_events_page_path_not_null',
        'vincent_ai_events_created_at_not_null'
      )) or (conrelid = legacy_quota and conname in (
        'vincent_ai_quota_pkey', 'vincent_ai_quota_quota_day_not_null',
        'vincent_ai_quota_minute_start_not_null', 'vincent_ai_quota_minute_requests_not_null',
        'vincent_ai_quota_day_requests_not_null', 'vincent_ai_quota_reserved_usd_not_null'
      ))
    )
  loop
    execute pg_catalog.format(
      'alter table %s rename constraint %I to %I',
      legacy_constraint.relation, legacy_constraint.conname,
      pg_catalog.replace(legacy_constraint.conname, 'vincent_ai_', 'portfolio_ai_')
    );
  end loop;
  alter function public.vincent_ai_reserve_quota(integer, integer, numeric, numeric) rename to portfolio_ai_reserve_quota;

  -- Retain the RPC definition and settings apart from the renamed table and lock key.
  execute pg_catalog.replace(
    pg_catalog.replace(
      pg_catalog.pg_get_functiondef(legacy_reserve),
      'public.vincent_ai_quota', 'public.portfolio_ai_quota'
    ),
    $$hashtext('vincent_ai_quota')$$, $$hashtext('portfolio_ai_quota')$$
  );
end;
$migration$;

notify pgrst, 'reload schema';
commit;
