-- Only explicit permanent deletions from the updated app enqueue a tab.
-- Keep the sheet ID until Google acknowledges deletion. Never infer deletion
-- from a missing assignment in a partial, stale or offline list.
create function public.delete_archived_movie_and_tab(movie_id uuid, expected_version integer, report_versions jsonb)
returns text[] language plpgsql security invoker set search_path = '' as $$
declare photos text[];
begin
  photos := public.delete_archived_movie(movie_id,expected_version,report_versions);
  update public.sheet_links
    set tabs = (tabs - movie_id::text) ||
      case when managed then jsonb_build_object('delete:' || movie_id::text, tabs -> movie_id::text)
           else '{}'::jsonb end,
        version = version + 1
    where owner = auth.uid() and tabs ? movie_id::text;
  return photos;
end;
$$;
revoke all on function public.delete_archived_movie_and_tab(uuid,integer,jsonb) from public,anon;
grant execute on function public.delete_archived_movie_and_tab(uuid,integer,jsonb) to authenticated;
