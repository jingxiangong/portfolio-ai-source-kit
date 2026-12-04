-- Optional Hosted setup. Run as a database administrator after the canonical
-- quota migration. The role starts without a login or password.
begin;

create role portfolio_ai_hosted_quota nologin noinherit nosuperuser nocreatedb
  nocreaterole noreplication nobypassrls connection limit 12;

grant usage on schema public to portfolio_ai_hosted_quota;
revoke execute on function public.portfolio_ai_reserve_quota(integer, integer, numeric, numeric)
  from public, anon, authenticated, service_role;
grant execute on function public.portfolio_ai_reserve_quota(integer, integer, numeric, numeric)
  to portfolio_ai_hosted_quota;

do $verify$
begin
  if not has_function_privilege('portfolio_ai_hosted_quota', 'public.portfolio_ai_reserve_quota(integer,integer,numeric,numeric)', 'execute')
    or has_function_privilege('service_role', 'public.portfolio_ai_reserve_quota(integer,integer,numeric,numeric)', 'execute')
    or has_table_privilege('portfolio_ai_hosted_quota', 'public.portfolio_ai_quota', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    or has_schema_privilege('portfolio_ai_hosted_quota', 'public', 'create') then
    raise exception 'Unexpected Hosted quota privileges';
  end if;
end
$verify$;

commit;
