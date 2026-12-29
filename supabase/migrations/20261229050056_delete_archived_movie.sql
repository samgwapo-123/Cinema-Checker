-- Only archived assignments may be removed. The assignment lock also
-- serializes with save_report, so the confirmation covers every revision.
create function cinema_private.delete_archived_movie(movie_id uuid, expected_version integer, report_versions jsonb)
returns text[] language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  photos text[];
begin
  perform 1 from public.movie_assignments
    where user_id = actor and id = movie_id and archived and version = expected_version
    for update;
  if not found then
    raise exception 'Archived movie unavailable or changed. Refresh records.';
  end if;
  if report_versions is distinct from (
    select coalesce(jsonb_object_agg(id, version), '{}'::jsonb)
    from public.daily_reports where user_id = actor and assignment_id = movie_id
  ) then
    raise exception 'Reports changed. Refresh records and review before deleting.';
  end if;

  select array_agg(distinct a.snapshot->>'path') into photos
    from public.audit_logs a join public.daily_reports r on r.id = a.report_id
    where r.user_id = actor and r.assignment_id = movie_id
      and a.user_id = actor and a.snapshot->>'path' is not null;
  delete from public.movie_assignments where user_id = actor and id = movie_id;
  -- Use the Storage API for file removal. Retain photos still in use.
  return array(select path from unnest(photos) as p(path)
    where split_part(path, '/', 1) = actor::text
      and not exists (select 1 from public.audit_logs a
        where a.user_id = actor and a.snapshot->>'path' = p.path));
end;
$$;

create function public.delete_archived_movie(movie_id uuid, expected_version integer, report_versions jsonb)
returns text[] language sql security invoker set search_path = '' as $$
  select cinema_private.delete_archived_movie(movie_id, expected_version, report_versions)
$$;
revoke all on function public.delete_archived_movie(uuid, integer, jsonb),
  cinema_private.delete_archived_movie(uuid, integer, jsonb) from public, anon;
grant execute on function public.delete_archived_movie(uuid, integer, jsonb),
  cinema_private.delete_archived_movie(uuid, integer, jsonb) to authenticated;

create policy remove_unused_printouts on storage.objects for delete to authenticated using (
  bucket_id = 'printouts' and split_part(name, '/', 1) = (select auth.uid())::text
  and not exists (select 1 from public.printout_images p where p.path = objects.name)
  and not exists (select 1 from public.audit_logs a where a.snapshot->>'path' = objects.name)
);
