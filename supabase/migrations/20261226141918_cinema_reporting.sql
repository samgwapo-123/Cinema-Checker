-- Private schema is intentionally outside PostgREST's exposed schemas.
create schema cinema_private;
revoke all on schema cinema_private from public, anon, authenticated;
grant usage on schema cinema_private to authenticated;

create domain cinema_private.label as text
  check (value = btrim(value) and length(value) between 1 and 200 and value !~ '[[:cntrl:]]');
create domain cinema_private.amount as numeric
  check (value between 0 and 999999999.99 and value = round(value, 2));
create domain cinema_private.discount as numeric
  check (value between 0 and 100 and value = round(value, 2));

create table public.profiles (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  checker cinema_private.label,
  mall cinema_private.label
);

create table public.movie_assignments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title cinema_private.label not null,
  mall cinema_private.label not null,
  cinema cinema_private.label not null,
  format cinema_private.label not null,
  checker cinema_private.label not null,
  price cinema_private.amount not null check (price > 0),
  sr_discount cinema_private.discount not null default 20,
  pwd_discount cinema_private.discount not null default 20,
  start_date date not null default (now() at time zone 'Asia/Manila')::date check (isfinite(start_date)),
  end_date date check (isfinite(end_date) and end_date >= start_date),
  archived boolean not null default false,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  unique (user_id, id)
);

create function cinema_private.assignment_version() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.version := case when tg_op = 'INSERT' then 1 else old.version + 1 end;
  return new;
end;
$$;
create trigger assignment_version before insert or update on public.movie_assignments
  for each row execute function cinema_private.assignment_version();

-- Only the transaction below may write to a report or its dependent rows.
-- Store unrounded NUMERICs like the workbook and round only at presentation.
create table public.daily_reports (
  id uuid primary key,
  user_id uuid not null,
  assignment_id uuid not null,
  date date not null check (isfinite(date)),
  r integer not null check (r >= 0),
  sr integer not null check (sr >= 0),
  pwd integer not null check (pwd >= 0),
  adm numeric not null check (adm = price),
  screens integer not null check (screens >= 0),
  admissions integer not null check (admissions >= 0),
  price cinema_private.amount not null check (price > 0),
  sr_discount cinema_private.discount not null,
  pwd_discount cinema_private.discount not null,
  gross numeric not null check (gross >= 0),
  tax numeric generated always as (gross / 1.1 * 0.1) stored,
  net numeric generated always as (gross - gross / 1.1 * 0.1) stored,
  official cinema_private.amount,
  verified boolean not null check (verified),
  voided boolean not null default false,
  version integer not null default 1,
  updated_at timestamptz not null default now(),
  unique (assignment_id, date),
  unique (user_id, id),
  foreign key (user_id, assignment_id) references public.movie_assignments(user_id, id) on delete cascade
);

create table public.special_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  report_id uuid not null,
  name cinema_private.label not null,
  qty integer not null check (qty > 0),
  price cinema_private.amount not null,
  included boolean not null,
  foreign key (user_id, report_id) references public.daily_reports(user_id, id) on delete cascade
);
create index special_by_report on public.special_tickets(user_id, report_id);

create table public.printout_images (
  report_id uuid primary key,
  user_id uuid not null,
  path text not null unique,
  foreign key (user_id, report_id) references public.daily_reports(user_id, id) on delete cascade
);
create index images_by_owner on public.printout_images(user_id);

create table public.audit_logs (
  user_id uuid not null,
  report_id uuid not null,
  version integer not null,
  created_at timestamptz not null default now(),
  snapshot jsonb not null,
  request jsonb not null,
  primary key (report_id, version),
  foreign key (user_id, report_id) references public.daily_reports(user_id, id) on delete cascade
);
create index history_by_owner on public.audit_logs(user_id, created_at desc);

do $$
declare
  relation text;
begin
  foreach relation in array array['profiles','movie_assignments','daily_reports',
    'special_tickets','printout_images','audit_logs'] loop
    execute format('alter table public.%I enable row level security', relation);
    execute format('revoke all on table public.%I from public, anon, authenticated', relation);
    execute format('grant select on table public.%I to authenticated', relation);
    execute format('create policy own_rows on public.%I for select to authenticated
                    using (user_id = (select auth.uid()))', relation);
  end loop;
end;
$$;

grant insert, update on public.profiles to authenticated;
create policy own_profile_insert on public.profiles for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy own_profile_update on public.profiles for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant insert on public.movie_assignments to authenticated;
grant update (title, mall, cinema, format, checker, price, sr_discount, pwd_discount,
              start_date, end_date, archived, version) on public.movie_assignments to authenticated;
create policy own_assignment_insert on public.movie_assignments for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy own_assignment_update on public.movie_assignments for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('printouts', 'printouts', false, 10485760, array['image/jpeg','image/png','image/webp']);
create policy read_own_printouts on storage.objects for select to authenticated
  using (bucket_id = 'printouts' and split_part(name, '/', 1) = (select auth.uid())::text);
create policy add_own_printouts on storage.objects for insert to authenticated
  with check (bucket_id = 'printouts' and split_part(name, '/', 1) = (select auth.uid())::text
    and name ~* '^[0-9a-f-]+/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}([.](jpe?g|webp|png))?$');

-- The public API has no elevated privileges. Its implementation runs privately
-- so neither direct REST writes nor an interrupted request can skip the audit.
create function cinema_private.save_report(payload jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  assignment public.movie_assignments;
  prior public.daily_reports;
  draft public.daily_reports;
  saved public.daily_reports;
  image_path text := payload->>'path';
  extras jsonb := payload->'specials';
  extra_sales numeric;
begin
  if actor is null or octet_length(payload::text) > 262144 then
    raise exception 'Sign in and submit one report at a time';
  end if;
  draft := jsonb_populate_record(null::public.daily_reports, payload);
  if draft.id is null or draft.version is null or draft.verified is not true
    or jsonb_typeof(extras) is distinct from 'array' then
    raise exception 'Verify all figures before saving';
  end if;

  -- Serialize saves per assignment, including simultaneous first submissions.
  select * into assignment from public.movie_assignments
    where user_id = actor and id = draft.assignment_id for update;
  if not found then raise exception 'Assignment unavailable'; end if;

  select * into prior from public.daily_reports
    where user_id = actor and assignment_id = assignment.id and id = draft.id;
  if prior.id is not null then
    if prior.version = draft.version + 1 and exists (
      select 1 from public.audit_logs
      where report_id = prior.id and user_id = actor and version = prior.version and request = payload
    ) then
      return prior.id; -- Previous success lost in transit.
    end if;
    if draft.version <> prior.version then
      raise exception 'Report has changed. Reload before editing.';
    end if;
    if (draft.price, draft.sr_discount, draft.pwd_discount) is distinct from
       (prior.price, prior.sr_discount, prior.pwd_discount) then
      raise exception 'Historical prices must be preserved';
    end if;
  elsif draft.version <> 0 or draft.voided is true or assignment.archived then
    raise exception 'Open an active assignment and reload before adding a report';
  elsif (draft.price, draft.sr_discount, draft.pwd_discount) is distinct from
        (assignment.price, assignment.sr_discount, assignment.pwd_discount) then
    raise exception 'Ticket prices changed. Reload before adding a report.';
  end if;

  if image_path is not null and (
    split_part(image_path, '/', 1) <> actor::text or not exists (
      select 1 from storage.objects where bucket_id = 'printouts' and name = image_path
    )
  ) then raise exception 'Upload the printout to your private folder first'; end if;

  if draft.adm is distinct from draft.price then
    raise exception 'ADM must equal the regular admission price';
  end if;
  if extras = '[]'::jsonb and draft.admissions <> draft.r::bigint + draft.sr + draft.pwd then
    raise exception 'Check total admissions';
  end if;
  select coalesce(sum(qty * price), 0)
    into extra_sales
    from jsonb_to_recordset(extras) as pass(qty integer, price numeric, included boolean)
    where not included;
  draft.gross := draft.price * (
    draft.r + draft.sr * (100 - draft.sr_discount) / 100
            + draft.pwd * (100 - draft.pwd_discount) / 100
  ) + extra_sales;
  if draft.official <> round(draft.gross, 2) and payload->'ack' is distinct from 'true'::jsonb then
    raise exception 'Review and acknowledge the gross discrepancy';
  end if;

  if prior.id is null then
    insert into public.daily_reports
      (id,user_id,assignment_id,date,r,sr,pwd,adm,screens,admissions,price,sr_discount,
       pwd_discount,gross,official,verified)
    values
      (draft.id,actor,assignment.id,draft.date,draft.r,draft.sr,draft.pwd,draft.adm,
       draft.screens,draft.admissions,draft.price,draft.sr_discount,draft.pwd_discount,
       draft.gross,draft.official,true)
    returning * into saved;
  else
    update public.daily_reports set
      date = draft.date, r = draft.r, sr = draft.sr, pwd = draft.pwd,
      screens = draft.screens, admissions = draft.admissions, gross = draft.gross,
      official = draft.official, voided = draft.voided, version = prior.version + 1,
      updated_at = now()
    where user_id = actor and id = prior.id returning * into saved;
    delete from public.special_tickets where user_id = actor and report_id = saved.id;
    delete from public.printout_images where user_id = actor and report_id = saved.id;
  end if;

  insert into public.special_tickets (user_id, report_id, name, qty, price, included)
    select actor, saved.id, name, qty, price, included
    from jsonb_to_recordset(extras) as pass(name text, qty integer, price numeric, included boolean);
  if image_path is not null then
    insert into public.printout_images (user_id, report_id, path) values (actor, saved.id, image_path);
  end if;
  insert into public.audit_logs (user_id, report_id, version, snapshot, request)
    values (actor, saved.id, saved.version, to_jsonb(saved) ||
      jsonb_build_object('specials', extras, 'path', image_path, 'assignment', assignment), payload);
  return saved.id;
end;
$$;

create function public.save_report(payload jsonb) returns uuid
language sql security invoker set search_path = '' as $$
  select cinema_private.save_report(payload)
$$;
revoke all on function cinema_private.save_report(jsonb), public.save_report(jsonb)
  from public, anon, authenticated;
grant execute on function cinema_private.save_report(jsonb), public.save_report(jsonb) to authenticated;
