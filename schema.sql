-- Form builder schema. Run once in the Supabase SQL editor of the NEW project.
-- Then add yourself as a builder (see the last line).

create extension if not exists pgcrypto;

-- Who may build forms. Anyone can sign in, but only emails listed here can create forms.
create table if not exists public.builders (
  email text primary key check (email = lower(email))
);
alter table public.builders enable row level security;
-- nobody reads or writes this table through the API; manage it in the SQL editor.

create or replace function public.is_builder() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.builders b where b.email = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;

create table if not exists public.forms (
  id          uuid primary key default gen_random_uuid(),
  owner       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  slug        text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 10),
  title       text not null default 'Untitled form',
  description text not null default '',
  questions   jsonb not null default '[]'::jsonb check (jsonb_typeof(questions) = 'array'),
  settings    jsonb not null default '{}'::jsonb,
  is_open     boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists forms_owner_idx on public.forms(owner);

create table if not exists public.responses (
  id         uuid primary key default gen_random_uuid(),
  form_id    uuid not null references public.forms(id) on delete cascade,
  answers    jsonb not null check (jsonb_typeof(answers) = 'object' and pg_column_size(answers) < 200000),
  created_at timestamptz not null default now()
);
create index if not exists responses_form_idx on public.responses(form_id, created_at desc);

-- keep updated_at fresh
create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end; $$;
drop trigger if exists forms_touch on public.forms;
create trigger forms_touch before update on public.forms for each row execute function public.touch_updated_at();

-- server-side check: form must be open and every required question answered
create or replace function public.check_response() returns trigger
language plpgsql security definer set search_path = public as $$
declare f public.forms; q jsonb; v jsonb;
begin
  select * into f from public.forms where id = new.form_id;
  if f.id is null or not f.is_open then
    raise exception 'This form is not accepting responses';
  end if;
  for q in select * from jsonb_array_elements(f.questions) loop
    if coalesce((q ->> 'required')::boolean, false) and q ->> 'type' <> 'section' then
      v := new.answers -> (q ->> 'id');
      if v is null or v = 'null'::jsonb or v = '""'::jsonb or v = '[]'::jsonb then
        raise exception 'Missing answer: %', q ->> 'title';
      end if;
    end if;
  end loop;
  new.created_at = now();
  return new;
end; $$;
drop trigger if exists responses_check on public.responses;
create trigger responses_check before insert on public.responses for each row execute function public.check_response();

-- Row level security
alter table public.forms enable row level security;
alter table public.responses enable row level security;

drop policy if exists forms_owner_all on public.forms;
create policy forms_owner_all on public.forms for all to authenticated
  using (owner = auth.uid())
  with check (owner = auth.uid() and public.is_builder());

drop policy if exists forms_public_read on public.forms;
create policy forms_public_read on public.forms for select to anon, authenticated
  using (is_open);

drop policy if exists responses_public_insert on public.responses;
create policy responses_public_insert on public.responses for insert to anon, authenticated
  with check (exists (select 1 from public.forms f where f.id = form_id and f.is_open));

drop policy if exists responses_owner_read on public.responses;
create policy responses_owner_read on public.responses for select to authenticated
  using (exists (select 1 from public.forms f where f.id = form_id and f.owner = auth.uid()));

drop policy if exists responses_owner_delete on public.responses;
create policy responses_owner_delete on public.responses for delete to authenticated
  using (exists (select 1 from public.forms f where f.id = form_id and f.owner = auth.uid()));

grant usage on schema public to anon, authenticated;
grant execute on function public.is_builder() to authenticated;
revoke all on public.builders from anon, authenticated;
grant select on public.forms to anon;
grant select, insert, update, delete on public.forms to authenticated;
grant insert on public.responses to anon;
grant select, insert, delete on public.responses to authenticated;

-- Finally, add yourself (lowercase), e.g.:
-- insert into public.builders(email) values ('you@example.com');
