-- The browser can see its workbook link, never the Google refresh token.
create schema if not exists private;
create table private.sheet_grants (
  owner uuid primary key references public.sheet_links(owner) on delete cascade,
  book text not null,
  secret_id uuid not null unique
);
revoke all on private.sheet_grants from public, anon, authenticated;
alter table private.sheet_grants enable row level security;

create function private.forget_sheet_secret() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from vault.secrets where id=old.secret_id;
  return old;
end;
$$;
revoke all on function private.forget_sheet_secret() from public, anon, authenticated;
create trigger forget_sheet_secret after delete on private.sheet_grants
for each row execute function private.forget_sheet_secret();

create function private.unlink_sheet_grant() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from private.sheet_grants where owner=old.owner;
  return new;
end;
$$;
revoke all on function private.unlink_sheet_grant() from public, anon, authenticated;
create trigger unlink_sheet_grant after update on public.sheet_links
for each row when (old.book is distinct from new.book or not new.managed)
execute function private.unlink_sheet_grant();

create function public.sheet_grant_get(account_id uuid, workbook text)
returns text language sql stable security definer set search_path = '' as $$
 select v.decrypted_secret from private.sheet_grants g
 join vault.decrypted_secrets v on v.id=g.secret_id
 join public.sheet_links l on l.owner=g.owner and l.book=g.book and l.managed
 where g.owner=account_id and g.book=workbook
$$;
create function public.sheet_grant_set(account_id uuid, workbook text, credential text)
returns void language plpgsql security definer set search_path = '' as $$
begin
 perform 1 from public.sheet_links where owner=account_id and book=workbook and managed for update;
 if not found then raise exception 'Workbook link changed'; end if;
 delete from private.sheet_grants where owner=account_id;
 if credential is not null then
   insert into private.sheet_grants(owner,book,secret_id)
   values(account_id,workbook,vault.create_secret(credential));
 end if;
end;
$$;
revoke all on function public.sheet_grant_get(uuid,text), public.sheet_grant_set(uuid,text,text) from public,anon,authenticated;
grant execute on function public.sheet_grant_get(uuid,text), public.sheet_grant_set(uuid,text,text) to service_role;
