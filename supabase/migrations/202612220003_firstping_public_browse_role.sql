-- The public demo can query listings and persist each visitor's own activity
-- through trusted server actions. It has no access to any private profile data.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'firstping_public') then
    create role firstping_public nologin nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls;
  end if;
end;
$$;

grant usage on schema firstping to firstping_public;
grant select on firstping.sources, firstping.jobs to firstping_public;
grant select, insert, update, delete on firstping.bookmarks, firstping.follows, firstping.applications to firstping_public;

alter table firstping.sources enable row level security;
alter table firstping.jobs enable row level security;
alter table firstping.bookmarks enable row level security;
alter table firstping.follows enable row level security;
alter table firstping.applications enable row level security;

drop policy if exists firstping_public_catalog_read on firstping.sources;
create policy firstping_public_catalog_read on firstping.sources
  for select to firstping_public using (true);
drop policy if exists firstping_public_catalog_read on firstping.jobs;
create policy firstping_public_catalog_read on firstping.jobs
  for select to firstping_public using (true);

drop policy if exists firstping_public_activity on firstping.bookmarks;
create policy firstping_public_activity on firstping.bookmarks
  to firstping_public using (owner = current_setting('firstping.owner', true))
  with check (owner = current_setting('firstping.owner', true));
drop policy if exists firstping_public_activity on firstping.follows;
create policy firstping_public_activity on firstping.follows
  to firstping_public using (owner = current_setting('firstping.owner', true))
  with check (owner = current_setting('firstping.owner', true));
drop policy if exists firstping_public_activity on firstping.applications;
create policy firstping_public_activity on firstping.applications
  to firstping_public using (owner = current_setting('firstping.owner', true))
  with check (owner = current_setting('firstping.owner', true));
