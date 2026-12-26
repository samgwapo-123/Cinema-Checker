-- Only the checker-auth Edge Function gets access to these tables.
create table public.checker_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null check (username ~ '^[a-z0-9][a-z0-9_.-]{2,29}$'),
  recovery_email text not null check (length(recovery_email) between 3 and 254),
  verified_contact uuid unique references auth.users(id) on delete set null,
  code_hashes text[] not null default '{}',
  last_proof_at timestamptz
);
create table public.checker_limits (
  bucket text primary key,
  started timestamptz not null default now(),
  hits integer not null default 1
);
alter table public.checker_accounts enable row level security;
alter table public.checker_limits enable row level security;
revoke all on public.checker_accounts, public.checker_limits from public, anon, authenticated;
grant select, insert, update, delete on public.checker_accounts, public.checker_limits to service_role;

create function public.checker_attempt(key_hash text, maximum integer)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  cutoff timestamptz := now() - interval '10 minutes';
  n integer;
begin
  insert into public.checker_limits as t(bucket) values(key_hash)
  on conflict (bucket) do update set
    hits = case when t.started < cutoff then 1 else t.hits + 1 end,
    started = case when t.started < cutoff then now() else t.started end
  returning hits into n;
  if n = 1 and random() < 0.05 then
    delete from public.checker_limits where started < cutoff;
  end if;
  return n <= maximum;
end;
$$;

-- The server checks the proof token and its verified email before this call.
-- Lock one account so concurrent attempts cannot both spend a recovery code.
create function public.checker_recover(target uuid, code_hash text, contact uuid,
    proof_at timestamptz, replacement text[])
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  update public.checker_accounts set code_hashes = replacement, last_proof_at = now()
    where user_id = target and (
      (code_hash is not null and code_hash = any(code_hashes)) or
      (contact = verified_contact and proof_at > now() - interval '15 minutes'
        and proof_at > coalesce(last_proof_at, '-infinity'::timestamptz))
    );
  return found;
end;
$$;
revoke all on function public.checker_attempt(text,integer),
  public.checker_recover(uuid,text,uuid,timestamptz,text[]) from public, anon, authenticated;
grant execute on function public.checker_attempt(text,integer),
  public.checker_recover(uuid,text,uuid,timestamptz,text[]) to service_role;
