-- Track completed layout upgrades on the account, independent of OAuth sessions.
alter table public.sheet_links add column layout_version integer not null default 0
  check (layout_version >= 0);
