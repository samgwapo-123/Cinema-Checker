create table public.sheet_links (
  owner uuid primary key references auth.users(id) on delete cascade,
  book text not null check (book ~ '^[a-zA-Z0-9_-]{10,200}$'),
  tabs jsonb not null check (jsonb_typeof(tabs) = 'object'),
  managed boolean not null default false,
  version integer not null default 1 check (version > 0)
);
alter table public.sheet_links enable row level security;
revoke all on public.sheet_links from public, anon, authenticated;
grant select, insert, update, delete on public.sheet_links to authenticated;
create policy own_workbook on public.sheet_links for all to authenticated
  using (owner = (select auth.uid())) with check (owner = (select auth.uid()));

-- Public browser client identifier only. Never store an OAuth secret or token.
create table public.sheet_config (
  singleton boolean primary key default true check (singleton),
  client_id text not null check (client_id ~ '^[0-9]+-[a-zA-Z0-9_-]+[.]apps[.]googleusercontent[.]com$')
);
alter table public.sheet_config enable row level security;
revoke all on public.sheet_config from public, anon, authenticated;
grant select on public.sheet_config to authenticated;
create policy read_sheet_config on public.sheet_config for select to authenticated using (true);
