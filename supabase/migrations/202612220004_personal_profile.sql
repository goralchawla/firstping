-- Preserve any existing profile and delivery history while removing the
-- product-style subscription name from the single-owner personal setup.
do $$
begin
  if to_regclass('firstping.subscriptions') is not null
    and to_regclass('firstping.personal_profiles') is null then
    alter table firstping.subscriptions rename to personal_profiles;
  end if;
end;
$$;

create or replace function firstping.disconnect_mail() returns trigger language plpgsql
set search_path = firstping, pg_catalog as $$
begin
  update personal_profiles set settings=jsonb_set(settings::jsonb,'{email}','false'::jsonb)::text where owner=old.owner;
  update batches set status='cancelled',"nextTry"=null,contact=null,body=null where owner=old.owner
    and status in ('pending','retry');
  return old;
end;
$$;
