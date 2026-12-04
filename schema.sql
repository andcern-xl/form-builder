-- Form builder schema, installed in the agent-engine Supabase project.
-- Tables live in a private schema `forms` that the Data API never exposes. The app reaches them only
-- through the public.fb_* functions below (security definer, each one checks who is asking), the same
-- pattern as the engine's public.submit_enquiry. A blanket "revoke all on all tables in schema public"
-- in a future engine migration therefore cannot break or expose the forms.
-- Safe to run more than once.

create schema if not exists forms;
revoke all on schema forms from public, anon, authenticated;

create table if not exists forms.builders (
  email text primary key check (email = lower(email))
);

create table if not exists forms.forms (
  id          uuid primary key default gen_random_uuid(),
  owner       uuid not null references auth.users(id) on delete cascade,
  slug        text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 10),
  title       text not null default 'Untitled form' check (length(title) <= 500),
  description text not null default '' check (length(description) <= 10000),
  questions   jsonb not null default '[]'::jsonb check (jsonb_typeof(questions) = 'array' and pg_column_size(questions) < 500000),
  settings    jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object'),
  is_open     boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists forms_owner_idx on forms.forms(owner);

create table if not exists forms.responses (
  id         uuid primary key default gen_random_uuid(),
  form_id    uuid not null references forms.forms(id) on delete cascade,
  answers    jsonb not null check (jsonb_typeof(answers) = 'object' and pg_column_size(answers) < 200000),
  created_at timestamptz not null default now()
);
create index if not exists responses_form_idx on forms.responses(form_id, created_at desc);
create index if not exists responses_created_idx on forms.responses(created_at desc);

-- RLS on with no policies: only the owner role (and the definer functions) can touch rows.
alter table forms.builders  enable row level security;
alter table forms.forms     enable row level security;
alter table forms.responses enable row level security;
revoke all on all tables in schema forms from public, anon, authenticated;

-- ---------- helpers ----------
create or replace function public.fb_is_builder() returns boolean
language sql stable security definer set search_path = forms, public as $$
  select auth.uid() is not null and exists (
    select 1 from forms.builders b where b.email = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;

create or replace function forms.require_builder() returns uuid
language plpgsql stable security definer set search_path = forms, public as $$
begin
  if not public.fb_is_builder() then raise exception 'Not allowed' using errcode = '42501'; end if;
  return auth.uid();
end $$;

create or replace function forms.own_form(p_id uuid) returns forms.forms
language plpgsql stable security definer set search_path = forms, public as $$
declare f forms.forms;
begin
  select * into f from forms.forms where id = p_id and owner = forms.require_builder();
  if f.id is null then raise exception 'Form not found' using errcode = 'P0002'; end if;
  return f;
end $$;

-- ---------- builder functions ----------
create or replace function public.fb_my_forms()
returns table (id uuid, slug text, title text, is_open boolean, updated_at timestamptz, response_count bigint)
language sql stable security definer set search_path = forms, public as $$
  select f.id, f.slug, f.title, f.is_open, f.updated_at,
         (select count(*) from forms.responses r where r.form_id = f.id)
  from forms.forms f
  where f.owner = forms.require_builder()
  order by f.updated_at desc;
$$;

create or replace function public.fb_create_form(p_title text, p_questions jsonb) returns uuid
language plpgsql security definer set search_path = forms, public as $$
declare new_id uuid;
begin
  insert into forms.forms(owner, title, questions)
  values (forms.require_builder(), coalesce(nullif(p_title, ''), 'Untitled form'), coalesce(p_questions, '[]'::jsonb))
  returning id into new_id;
  return new_id;
end $$;

create or replace function public.fb_get_form(p_id uuid) returns jsonb
language sql stable security definer set search_path = forms, public as $$
  select to_jsonb(f) - 'owner' from forms.own_form(p_id) f;
$$;

create or replace function public.fb_save_form(p_id uuid, p_title text, p_description text, p_questions jsonb, p_settings jsonb, p_is_open boolean) returns void
language plpgsql security definer set search_path = forms, public as $$
begin
  perform forms.own_form(p_id);
  update forms.forms set title = coalesce(p_title, ''), description = coalesce(p_description, ''),
    questions = coalesce(p_questions, '[]'::jsonb), settings = coalesce(p_settings, '{}'::jsonb),
    is_open = coalesce(p_is_open, false), updated_at = now()
  where id = p_id;
end $$;

create or replace function public.fb_delete_form(p_id uuid) returns void
language plpgsql security definer set search_path = forms, public as $$
begin
  perform forms.own_form(p_id);
  delete from forms.forms where id = p_id;
end $$;

create or replace function public.fb_responses(p_form_id uuid)
returns table (id uuid, answers jsonb, created_at timestamptz)
language sql stable security definer set search_path = forms, public as $$
  select r.id, r.answers, r.created_at from forms.responses r
  where r.form_id = (select f.id from forms.own_form(p_form_id) f)
  order by r.created_at desc;
$$;

create or replace function public.fb_delete_response(p_id uuid) returns void
language plpgsql security definer set search_path = forms, public as $$
declare fid uuid;
begin
  select form_id into fid from forms.responses where id = p_id;
  perform forms.own_form(fid);
  delete from forms.responses where id = p_id;
end $$;

-- ---------- public functions (anyone with the link) ----------
-- Returns the form if it is open, or if the signed-in owner is previewing it. Otherwise null.
create or replace function public.fb_public_form(p_slug text) returns jsonb
language sql stable security definer set search_path = forms, public as $$
  select jsonb_build_object('id', f.id, 'title', f.title, 'description', f.description, 'questions', f.questions,
                            'settings', f.settings, 'is_open', f.is_open, 'is_owner', f.owner = auth.uid())
  from forms.forms f
  where f.slug = p_slug and (f.is_open or f.owner = auth.uid());
$$;

create or replace function public.fb_submit(p_form_id uuid, p_answers jsonb) returns void
language plpgsql security definer set search_path = forms, public as $$
declare f forms.forms; q jsonb; v jsonb;
begin
  select * into f from forms.forms where id = p_form_id;
  if f.id is null or not f.is_open then raise exception 'This form is not accepting responses'; end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' then raise exception 'Invalid answers'; end if;
  -- throttle: this is a public write into the shared engine database
  if (select count(*) from forms.responses r where r.form_id = f.id and r.created_at > now() - interval '1 minute') >= 30
     or (select count(*) from forms.responses r where r.created_at > now() - interval '1 minute') >= 200 then
    raise exception 'Too many responses right now. Please try again in a minute.' using errcode = 'P0001';
  end if;
  for q in select * from jsonb_array_elements(f.questions) loop
    if coalesce((q ->> 'required')::boolean, false) and q ->> 'type' <> 'section' then
      v := p_answers -> (q ->> 'id');
      if v is null or v = 'null'::jsonb or v = '""'::jsonb or v = '[]'::jsonb then
        raise exception 'Missing answer: %', q ->> 'title';
      end if;
    end if;
  end loop;
  -- keep only answers to questions that exist on the form
  insert into forms.responses(form_id, answers)
  values (f.id, (select coalesce(jsonb_object_agg(k, val), '{}'::jsonb) from jsonb_each(p_answers) as e(k, val)
                 where exists (select 1 from jsonb_array_elements(f.questions) x where x ->> 'id' = k)));
end $$;

-- ---------- who may call what ----------
do $$
declare fn text;
begin
  foreach fn in array array[
    'forms.require_builder()', 'forms.own_form(uuid)',
    'public.fb_is_builder()', 'public.fb_my_forms()', 'public.fb_create_form(text, jsonb)', 'public.fb_get_form(uuid)',
    'public.fb_save_form(uuid, text, text, jsonb, jsonb, boolean)', 'public.fb_delete_form(uuid)',
    'public.fb_responses(uuid)', 'public.fb_delete_response(uuid)', 'public.fb_public_form(text)', 'public.fb_submit(uuid, jsonb)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
  end loop;
end $$;
grant execute on function public.fb_is_builder(), public.fb_my_forms(), public.fb_create_form(text, jsonb),
  public.fb_get_form(uuid), public.fb_save_form(uuid, text, text, jsonb, jsonb, boolean), public.fb_delete_form(uuid),
  public.fb_responses(uuid), public.fb_delete_response(uuid) to authenticated;
grant execute on function public.fb_public_form(text), public.fb_submit(uuid, jsonb) to anon, authenticated;

-- Add a builder (lowercase email), e.g.:
-- insert into forms.builders(email) values ('you@example.com') on conflict do nothing;
