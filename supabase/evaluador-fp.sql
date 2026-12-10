begin;

create schema fp_private;
revoke all on schema fp_private from public, anon, authenticated;
grant usage on schema fp_private to service_role;

create table public.fp_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique check (email = lower(btrim(email)) and length(email) <= 254)
);

create table public.fp_admins (
  user_id uuid primary key references public.fp_members(user_id) on delete cascade
);

create table public.fp_evaluations (
  id text primary key check (id ~ '^[A-Za-z0-9-]{8,80}$'),
  evaluation jsonb not null check (
    jsonb_typeof(evaluation) = 'object'
    and evaluation ->> 'id' is not null
    and evaluation ->> 'id' = id
    and coalesce(jsonb_typeof(evaluation -> 'docs'), '') = 'array'
  ),
  revision integer not null default 1 check (revision > 0),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);

create table fp_private.setup_tokens (
  token_hash text primary key check (token_hash ~ '^[a-f0-9]{64}$'),
  email text not null,
  expires_at timestamptz not null
);

alter table public.fp_members enable row level security;
alter table public.fp_admins enable row level security;
alter table public.fp_evaluations enable row level security;
alter table fp_private.setup_tokens enable row level security;

revoke all on public.fp_members, public.fp_admins, public.fp_evaluations from public, anon, authenticated;
grant select, delete on public.fp_members to authenticated;
grant select on public.fp_admins to authenticated;
grant select, delete, insert (id, evaluation), update (evaluation) on public.fp_evaluations to authenticated;
grant select, insert, update, delete on public.fp_members, public.fp_admins, public.fp_evaluations to service_role;
grant select, delete on fp_private.setup_tokens to service_role;

create policy fp_admin_self on public.fp_admins for select to authenticated
  using ((select auth.uid()) = user_id);

create policy fp_members_read on public.fp_members for select to authenticated
  using ((select auth.uid()) = user_id or exists (select 1 from public.fp_admins));

create policy fp_members_remove on public.fp_members for delete to authenticated
  using ((select auth.uid()) <> user_id and exists (select 1 from public.fp_admins));

create policy fp_evaluations_team on public.fp_evaluations for all to authenticated
  using (exists (select 1 from public.fp_members where user_id = (select auth.uid())))
  with check (exists (select 1 from public.fp_members where user_id = (select auth.uid())));

create function fp_private.bump_evaluation_revision() returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.revision := old.revision + 1;
  new.updated_at := statement_timestamp();
  new.updated_by := auth.uid();
  return new;
end
$$;

create trigger fp_evaluation_revision before update on public.fp_evaluations
for each row execute function fp_private.bump_evaluation_revision();

create function public.fp_delete_evaluations(expected jsonb) returns integer
language plpgsql security invoker set search_path = ''
as $$
declare removed integer;
begin
  if expected is null or jsonb_typeof(expected) <> 'array' then
    raise exception 'Expected an array' using errcode = '22023';
  end if;
  delete from public.fp_evaluations as current_row
  using pg_catalog.jsonb_to_recordset(expected) as selection(id text, revision integer)
  where current_row.id = selection.id and current_row.revision = selection.revision;
  get diagnostics removed = row_count;
  if removed <> pg_catalog.jsonb_array_length(expected) then
    raise exception 'At least one evaluation changed' using errcode = '40001';
  end if;
  return removed;
end
$$;

create function public.fp_consume_setup(candidate_hash text) returns text
language sql security invoker set search_path = ''
as $$
  delete from fp_private.setup_tokens
  where token_hash = candidate_hash and expires_at > statement_timestamp()
  returning email
$$;

revoke all on function fp_private.bump_evaluation_revision() from public, anon, authenticated;
revoke all on function public.fp_delete_evaluations(jsonb) from public, anon, authenticated;
revoke all on function public.fp_consume_setup(text) from public, anon, authenticated;
grant execute on function public.fp_delete_evaluations(jsonb) to authenticated;
grant execute on function public.fp_consume_setup(text) to service_role;

commit;
