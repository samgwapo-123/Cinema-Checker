-- A separate line is a separate admission even when its price is zero or
-- the sale has already been included in another amount.
create or replace function public.save_report(payload jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  extra_count bigint;
begin
  if jsonb_typeof(payload->'specials') = 'array' and payload->'specials' <> '[]'::jsonb then
    select sum(qty) into extra_count
      from jsonb_to_recordset(payload->'specials') as pass(qty integer);
    if extra_count > 0 and (payload->>'admissions')::bigint is distinct from
      (payload->>'r')::bigint + (payload->>'sr')::bigint + (payload->>'pwd')::bigint + extra_count then
      raise exception 'Check total admissions including every special ticket';
    end if;
  end if;
  return cinema_private.save_report(payload);
end;
$$;
