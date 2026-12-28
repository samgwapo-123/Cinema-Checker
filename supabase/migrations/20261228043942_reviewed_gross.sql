-- Existing official amounts were comparisons only. Preserve historical reports.
alter table public.daily_reports add column use_official boolean not null default false,
  add constraint reviewed_gross check (not use_official or (official is not null and gross = official));

create or replace function cinema_private.save_report(payload jsonb) returns uuid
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

  draft.use_official := coalesce(draft.use_official, false);
  if draft.use_official then
    draft.gross := draft.official;
  end if;

  if prior.id is null then
    insert into public.daily_reports
      (id,user_id,assignment_id,date,r,sr,pwd,adm,screens,admissions,price,sr_discount,
       pwd_discount,gross,official,use_official,verified)
    values
      (draft.id,actor,assignment.id,draft.date,draft.r,draft.sr,draft.pwd,draft.adm,
       draft.screens,draft.admissions,draft.price,draft.sr_discount,draft.pwd_discount,
       draft.gross,draft.official,draft.use_official,true)
    returning * into saved;
  else
    update public.daily_reports set
      date = draft.date, r = draft.r, sr = draft.sr, pwd = draft.pwd,
      screens = draft.screens, admissions = draft.admissions, gross = draft.gross,
      official = draft.official, use_official = draft.use_official, voided = draft.voided, version = prior.version + 1,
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
