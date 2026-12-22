-- A dedicated server-side runtime role keeps all private tables behind RLS.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'firstping_app') then
    create role firstping_app nologin nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls;
  end if;
end;
$$;

grant usage on schema firstping to firstping_app;
grant select, insert, update, delete on all tables in schema firstping to firstping_app;
grant usage, select on all sequences in schema firstping to firstping_app;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'sources', 'jobs', 'bookmarks', 'follows', 'applications', 'email_contacts',
    'email_requests', 'personal_profiles', 'batches', 'matches', 'worker'
  ] loop
    execute format('alter table firstping.%I enable row level security', table_name);
    if not exists (
      select 1 from pg_policies
      where schemaname = 'firstping' and tablename = table_name and policyname = 'firstping_app_access'
    ) then
      execute format(
        'create policy firstping_app_access on firstping.%I to firstping_app using (true) with check (true)',
        table_name
      );
    end if;
  end loop;
end;
$$;

grant execute on function firstping.disconnect_mail() to firstping_app;
