begin;

alter table public.academy_programs add column schedule text not null default ''
    check (char_length(schedule) <= 200);
grant insert (schedule) on public.academy_programs to authenticated;

create or replace function public.save_academy(
    p_id uuid, p_name text, p_address text, p_region text, p_description text, p_programs jsonb
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare saved_id uuid;
begin
    if jsonb_typeof(p_programs) is distinct from 'array' then
        raise exception 'Programs must be an array' using errcode = '22023';
    end if;
    if jsonb_array_length(p_programs) not between 1 and 10 then
        raise exception 'Provide between 1 and 10 programs' using errcode = '22023';
    end if;
    if p_id is null then
        insert into public.academies (name,address,region,description)
        values (btrim(p_name),btrim(p_address),p_region,btrim(p_description)) returning id into saved_id;
    else
        update public.academies set name=btrim(p_name),address=btrim(p_address),region=p_region,description=btrim(p_description)
        where id=p_id returning id into saved_id;
        if not found then raise exception 'Academy cannot be edited' using errcode = '42501'; end if;
        -- Older clients omit schedule. Match the previous course when possible on those submissions.
        select jsonb_agg(jsonb_build_object('schedule',coalesce(previous.schedule,'')) || entry.value order by entry.ordinality)
        into p_programs
        from jsonb_array_elements(p_programs) with ordinality entry(value,ordinality)
        left join lateral (
            select p.schedule from public.academy_programs p
            where p.academy_id=saved_id and p.subject=entry.value->>'subject'
              and to_jsonb(p.grade_groups)=entry.value->'grade_groups'
            order by p.id limit 1
        ) previous on true;
        delete from public.academy_programs where academy_id=saved_id;
    end if;
    insert into public.academy_programs (academy_id,subject,grade_groups,monthly_fee,teaching_method,schedule,instructors)
    select saved_id,p.subject,p.grade_groups,p.monthly_fee,btrim(p.teaching_method),
        coalesce(btrim(p.schedule),''),coalesce(btrim(p.instructors),'')
    from jsonb_to_recordset(p_programs) p(subject text,grade_groups text[],monthly_fee integer,teaching_method text,schedule text,instructors text);
    return saved_id;
end;
$$;

create table public.consultation_replies (
    id uuid primary key default gen_random_uuid(),
    request_id uuid not null references public.consultation_requests on delete cascade,
    status text not null check (status in ('confirmed','completed','cancelled')),
    reply text not null check (char_length(btrim(reply)) between 2 and 1000),
    created_at timestamptz not null default now()
);
create index consultation_replies_request_idx on public.consultation_replies (request_id,created_at);
alter table public.consultation_replies enable row level security;
revoke all on public.consultation_replies from public, anon, authenticated;
grant select on public.consultation_replies to authenticated;
create policy consultation_reply_read on public.consultation_replies for select to authenticated using (
    exists (select 1 from public.consultation_requests c where c.id = request_id)
);

create function public.reply_to_academy_request(p_id uuid, p_status text, p_reply text)
returns void language plpgsql security definer set search_path = '' as $$
begin
    if p_reply is null or char_length(btrim(p_reply)) not between 2 and 1000 then
        raise exception 'Reply required' using errcode = '22023';
    end if;
    update public.consultation_requests c set status=p_status,updated_at=now()
    where c.id=p_id and c.retention_until>now()
        and exists (select 1 from public.academies a where a.id=c.academy_id and a.owner_id=auth.uid())
        and ((c.status='received' and p_status in ('confirmed','cancelled'))
            or (c.status='confirmed' and p_status in ('completed','cancelled')));
    if not found then raise exception 'Request access or transition denied' using errcode = '42501'; end if;
    insert into public.consultation_replies (request_id,status,reply) values (p_id,p_status,btrim(p_reply));
end;
$$;

-- A requester may cancel their own request. Operators must use the reply function.
create or replace function public.update_consultation_status(p_id uuid,p_status text)
returns void language plpgsql security definer set search_path = '' as $$
begin
    update public.consultation_requests set status='cancelled',updated_at=now()
    where id=p_id and student_id=auth.uid() and p_status='cancelled'
        and status in ('received','confirmed') and retention_until>now();
    if not found then raise exception 'Request access or transition denied' using errcode = '42501'; end if;
end;
$$;

revoke all on function public.reply_to_academy_request(uuid,text,text) from public, anon, authenticated;
grant execute on function public.reply_to_academy_request(uuid,text,text) to authenticated;

alter table public.account_roles drop constraint account_roles_role_check;
alter table public.account_roles add constraint account_roles_role_check check (role in ('operator','student','admin'));

create function public.is_hagwon_admin()
returns boolean language sql stable security definer set search_path = '' as $$
    select exists (select 1 from public.account_roles where user_id=auth.uid() and role='admin');
$$;
revoke all on function public.is_hagwon_admin() from public, anon, authenticated;
grant execute on function public.is_hagwon_admin() to authenticated;

create policy hagwon_admin_proof_read on storage.objects for select to authenticated
    using (bucket_id='academy-proofs' and (select public.is_hagwon_admin()));

create table public.academy_moderation (
    academy_id uuid primary key references public.academies on delete cascade,
    state text not null check (state in ('pending','published','rejected','hidden')),
    note text not null default '' check (char_length(note) <= 1000),
    decided_by uuid references auth.users on delete set null,
    updated_at timestamptz not null default now()
);
alter table public.academy_moderation enable row level security;
revoke all on public.academy_moderation from public, anon, authenticated;
grant select (academy_id,state,note,updated_at) on public.academy_moderation to authenticated;
create policy moderation_read_own on public.academy_moderation for select to authenticated using (
    exists (select 1 from public.academies a where a.id=academy_id and a.owner_id=auth.uid())
);

create or replace function public.unpublish_academy(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
    update public.academies set is_published=false where id=p_id and owner_id=auth.uid() and is_published;
    if not found then raise exception 'Published academy access denied' using errcode = '42501'; end if;
    insert into public.academy_moderation (academy_id,state) values (p_id,'hidden')
    on conflict (academy_id) do update set state='hidden',note='',decided_by=null,updated_at=now();
end;
$$;

create function public.request_academy_review(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
    perform 1 from public.academies where id=p_id and owner_id=auth.uid() and not is_published for update;
    if not found then raise exception 'Unpublished academy access denied' using errcode = '42501'; end if;
    insert into public.academy_moderation (academy_id,state) values (p_id,'pending')
    on conflict (academy_id) do update set state='pending',note='',decided_by=null,updated_at=now();
end;
$$;

create function public.list_admin_academies(p_state text,p_offset integer default 0)
returns table (
    id uuid, name text, address text, description text, region_label text, created_at timestamptz,
    state text, note text, proof_mode text, document_type text, has_proof boolean, programs jsonb
)
language plpgsql stable security definer set search_path = '' as $$
begin
    if not public.is_hagwon_admin() then raise exception 'Admin account required' using errcode = '42501'; end if;
    return query
    select a.id,a.name,a.address,a.description,coalesce(r.province || ' ' || r.district,a.region),
           a.created_at,current_state.value,coalesce(m.note,''),v.submission_mode,v.document_type,
           exists (select 1 from storage.objects o where o.bucket_id='academy-proofs' and o.name=a.id::text || '/proof'),
           coalesce((select jsonb_agg(to_jsonb(p) - 'id' - 'academy_id' order by p.subject,p.id)
                     from public.academy_programs p where p.academy_id=a.id),'[]'::jsonb)
    from public.academies a left join public.regions r on r.id=a.region_id
    left join public.academy_moderation m on m.academy_id=a.id
    left join public.academy_verification v on v.academy_id=a.id
    cross join lateral (values (case when a.is_published then 'published'
                                   when m.state in ('rejected','hidden') then m.state else 'pending' end)) current_state(value)
    where p_state='all' or current_state.value=p_state
    order by a.created_at desc,a.id limit 25 offset greatest(p_offset,0);
end;
$$;

create function public.admin_decide_academy(p_id uuid,p_state text,p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare current_public boolean;
begin
    if not public.is_hagwon_admin() then raise exception 'Admin account required' using errcode = '42501'; end if;
    if p_state is null or p_state not in ('published','rejected','hidden','pending')
       or (p_state='rejected' and coalesce(char_length(btrim(p_note)),0)<2) then
        raise exception 'Valid decision and rejection reason required' using errcode = '22023';
    end if;
    select is_published into current_public from public.academies where id=p_id for update;
    if not found then raise exception 'Academy not found' using errcode = 'P0002'; end if;
    if p_state='published' and not exists (select 1 from public.academy_programs where academy_id=p_id) then
        raise exception 'Academy needs a course before approval' using errcode = '23514';
    end if;
    update public.academies set is_published=(p_state='published') where id=p_id and is_published is distinct from (p_state='published');
    insert into public.academy_moderation (academy_id,state,note,decided_by)
    values (p_id,p_state,coalesce(btrim(p_note),''),auth.uid())
    on conflict (academy_id) do update set state=excluded.state,note=excluded.note,decided_by=excluded.decided_by,updated_at=now();
end;
$$;

revoke all on function public.request_academy_review(uuid), public.list_admin_academies(text,integer),
    public.admin_decide_academy(uuid,text,text) from public, anon, authenticated;
grant execute on function public.request_academy_review(uuid), public.list_admin_academies(text,integer),
    public.admin_decide_academy(uuid,text,text) to authenticated;

commit;
