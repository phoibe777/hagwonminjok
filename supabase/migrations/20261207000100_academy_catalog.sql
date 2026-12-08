begin;

create table public.academies (
    id uuid primary key default gen_random_uuid(),
    owner_id uuid not null default auth.uid() references auth.users (id) on delete restrict,
    name text not null check (char_length(btrim(name)) between 1 and 100),
    address text not null check (char_length(btrim(address)) between 1 and 250),
    region text not null check (region in ('강남', '마포', '송파', '양천', '노원', '수원', '기타')),
    description text not null check (char_length(btrim(description)) between 1 and 2000),
    created_at timestamptz not null default now(),
    is_published boolean not null default false
);

create table public.academy_programs (
    id uuid primary key default gen_random_uuid(),
    academy_id uuid not null references public.academies (id) on delete cascade,
    subject text not null check (subject in ('수학', '영어', '국어', '과학', '종합', '기타')),
    grade_groups text[] not null check (
        cardinality(grade_groups) between 1 and 3
        and grade_groups <@ array['초등', '중등', '고등']::text[]
        and array_position(grade_groups, null) is null
    ),
    monthly_fee integer not null check (monthly_fee between 0 and 10000000),
    teaching_method text not null check (char_length(btrim(teaching_method)) between 1 and 1000),
    instructors text not null default '' check (char_length(instructors) <= 1000)
);

create index academies_owner_idx on public.academies (owner_id);
create index academies_published_region_idx on public.academies (region, created_at desc) where is_published;
create index academy_programs_academy_idx on public.academy_programs (academy_id, subject);

alter table public.academies enable row level security;
alter table public.academy_programs enable row level security;

revoke all on public.academies, public.academy_programs from public, anon, authenticated;
grant select (id, name, address, region, description, created_at, is_published)
    on public.academies to anon, authenticated;
grant select (owner_id) on public.academies to authenticated;
grant insert (name, address, region, description), update (name, address, region, description)
    on public.academies to authenticated;
grant select on public.academy_programs to anon, authenticated;
grant insert (academy_id, subject, grade_groups, monthly_fee, teaching_method, instructors), delete
    on public.academy_programs to authenticated;

create policy academies_read_published on public.academies for select to anon, authenticated
    using (is_published);
create policy academies_read_own on public.academies for select to authenticated
    using (owner_id = (select auth.uid()));
create policy academies_insert_own on public.academies for insert to authenticated
    with check (owner_id = (select auth.uid()) and not is_published);
create policy academies_update_own on public.academies for update to authenticated
    using (owner_id = (select auth.uid()))
    with check (owner_id = (select auth.uid()));

create policy programs_read_published on public.academy_programs for select to anon, authenticated
    using (exists (
        select 1 from public.academies a where a.id = academy_id and a.is_published
    ));
create policy programs_read_own on public.academy_programs for select to authenticated
    using (exists (
        select 1 from public.academies a where a.id = academy_id and a.owner_id = (select auth.uid())
    ));
create policy programs_insert_own on public.academy_programs for insert to authenticated
    with check (exists (
        select 1 from public.academies a where a.id = academy_id and a.owner_id = (select auth.uid())
    ));
create policy programs_delete_own on public.academy_programs for delete to authenticated
    using (exists (
        select 1 from public.academies a where a.id = academy_id and a.owner_id = (select auth.uid())
    ));

create function public.require_academy_reapproval()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    if (new.name, new.address, new.region) is distinct from (old.name, old.address, old.region) then
        new.is_published := false;
    end if;
    return new;
end;
$$;

revoke all on function public.require_academy_reapproval() from public, anon, authenticated;

create trigger academy_identity_change
    before update of name, address, region on public.academies
    for each row execute function public.require_academy_reapproval();

create function public.save_academy(
    p_id uuid,
    p_name text,
    p_address text,
    p_region text,
    p_description text,
    p_programs jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
    saved_id uuid;
begin
    if jsonb_typeof(p_programs) is distinct from 'array' then
        raise exception 'Programs must be an array' using errcode = '22023';
    end if;
    if jsonb_array_length(p_programs) not between 1 and 10 then
        raise exception 'Provide between 1 and 10 programs' using errcode = '22023';
    end if;

    if p_id is null then
        insert into public.academies (name, address, region, description)
        values (btrim(p_name), btrim(p_address), p_region, btrim(p_description))
        returning id into saved_id;
    else
        update public.academies
        set name = btrim(p_name), address = btrim(p_address), region = p_region, description = btrim(p_description)
        where id = p_id
        returning id into saved_id;

        if not found then
            raise exception 'Academy cannot be edited' using errcode = '42501';
        end if;

        delete from public.academy_programs where academy_id = saved_id;
    end if;

    insert into public.academy_programs (academy_id, subject, grade_groups, monthly_fee, teaching_method, instructors)
    select saved_id, program.subject, program.grade_groups, program.monthly_fee,
           btrim(program.teaching_method), coalesce(btrim(program.instructors), '')
    from jsonb_to_recordset(p_programs) as program (
        subject text, grade_groups text[], monthly_fee integer, teaching_method text, instructors text
    );

    return saved_id;
end;
$$;

revoke all on function public.save_academy(uuid, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.save_academy(uuid, text, text, text, text, jsonb) to authenticated;

commit;
