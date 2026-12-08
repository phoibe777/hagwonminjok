begin;

create function public.valid_academy_slots(p_slots jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
begin
    if jsonb_typeof(p_slots) is distinct from 'array' then return false; end if;
    if jsonb_array_length(p_slots) > 14 then return false; end if;
    return not exists (
        select 1 from jsonb_array_elements(p_slots) s(value)
        where jsonb_typeof(value) is distinct from 'object'
           or jsonb_typeof(value->'day') is distinct from 'number'
           or coalesce(value->>'day','') !~ '^[1-7]$'
           or coalesce(value->>'start','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
           or coalesce(value->>'end','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
           or value->>'start' >= value->>'end'
    ) and jsonb_array_length(p_slots) = (
        select count(distinct (value->>'day',value->>'start',value->>'end'))
        from jsonb_array_elements(p_slots) s(value)
    );
end;
$$;

alter table public.academy_programs add column schedule_slots jsonb not null default '[]'::jsonb
    check (public.valid_academy_slots(schedule_slots));
grant insert (schedule_slots) on public.academy_programs to authenticated;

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
        select jsonb_agg(jsonb_build_object('schedule',coalesce(previous.schedule,''),
            'schedule_slots',coalesce(previous.schedule_slots,'[]'::jsonb)) || entry.value order by entry.ordinality)
        into p_programs
        from jsonb_array_elements(p_programs) with ordinality entry(value,ordinality)
        left join lateral (
            select p.schedule,p.schedule_slots from public.academy_programs p
            where p.academy_id=saved_id and p.subject=entry.value->>'subject'
              and to_jsonb(p.grade_groups)=entry.value->'grade_groups'
            order by p.id limit 1
        ) previous on true;
        delete from public.academy_programs where academy_id=saved_id;
    end if;
    insert into public.academy_programs (academy_id,subject,grade_groups,monthly_fee,teaching_method,schedule,schedule_slots,instructors)
    select saved_id,p.subject,p.grade_groups,p.monthly_fee,btrim(p.teaching_method),
        coalesce(btrim(p.schedule),''),coalesce(p.schedule_slots,'[]'::jsonb),coalesce(btrim(p.instructors),'')
    from jsonb_to_recordset(p_programs) p(subject text,grade_groups text[],monthly_fee integer,
        teaching_method text,schedule text,schedule_slots jsonb,instructors text);
    return saved_id;
end;
$$;

create function public.search_public_academies(
    p_region_ids integer[],p_subject text,p_grade text,p_day integer,p_sort text,p_offset integer,p_limit integer
)
returns table (
    id uuid,name text,address text,region text,region_id integer,regions jsonb,description text,created_at timestamptz,
    is_published boolean,academy_programs jsonb,total_count bigint
)
language sql stable security definer set search_path = '' as $$
    select a.id,a.name,a.address,a.region,a.region_id,
        case when r.id is not null then jsonb_build_object('province',r.province,'district',r.district) end,
        a.description,a.created_at,a.is_published,p.programs,count(*) over()
    from public.academies a
    left join public.regions r on r.id=a.region_id
    cross join lateral (
        select jsonb_agg(to_jsonb(program) - 'academy_id' order by program.subject,program.id) as programs,
            min(program.monthly_fee) as min_fee,min(t.first_start) as first_start
        from public.academy_programs program
        cross join lateral (
            select min((slot->>'start')::time) as first_start
            from jsonb_array_elements(program.schedule_slots) slot
            where p_day is null or (slot->>'day')::integer=p_day
        ) t
        where program.academy_id=a.id
            and (p_subject='all' or program.subject=p_subject)
            and (p_grade='all' or p_grade=any(program.grade_groups))
            and (p_day is null or t.first_start is not null)
    ) p
    left join lateral (
        select avg(review.rating) as mean_rating,count(*) as review_count
        from public.academy_reviews review where review.academy_id=a.id
    ) reviews on p_sort='rating'
    where a.is_published and p.programs is not null
        and (coalesce(cardinality(p_region_ids),0)=0 or a.region_id=any(p_region_ids))
    order by
        case when p_sort='fee_asc' then p.min_fee end asc nulls last,
        case when p_sort='fee_desc' then p.min_fee end desc nulls last,
        case when p_sort='schedule' then p.first_start end asc nulls last,
        case when p_sort='rating' then round(reviews.mean_rating,1) end desc nulls last,
        case when p_sort='rating' then reviews.review_count end desc nulls last,
        a.created_at desc,a.id
    limit greatest(1,least(coalesce(p_limit,12),50)) offset greatest(coalesce(p_offset,0),0);
$$;
revoke all on function public.search_public_academies(integer[],text,text,integer,text,integer,integer) from public, anon, authenticated;
grant execute on function public.search_public_academies(integer[],text,text,integer,text,integer,integer) to anon, authenticated;

create function public.save_academy_with_slots(
    p_id uuid,p_name text,p_address text,p_region_id integer,p_description text,p_programs jsonb
)
returns uuid language sql security invoker set search_path = '' as $$
    select public.save_academy_mvp(p_id,p_name,p_address,p_region_id,p_description,p_programs);
$$;
revoke all on function public.save_academy_with_slots(uuid,text,text,integer,text,jsonb) from public, anon, authenticated;
grant execute on function public.save_academy_with_slots(uuid,text,text,integer,text,jsonb) to authenticated;

alter table public.consultation_replies add column student_read_at timestamptz;
create index consultation_unread_by_request_idx on public.consultation_replies (request_id) where student_read_at is null;

create function public.get_request_counts()
returns jsonb language sql stable security definer set search_path = '' as $$
    select jsonb_build_object(
        'unread_replies',(select count(*) from public.consultation_replies r
            join public.consultation_requests c on c.id=r.request_id
            where c.student_id=auth.uid() and c.retention_until>now() and r.student_read_at is null),
        'pending_requests',(select count(*) from public.consultation_requests c
            join public.academies a on a.id=c.academy_id
            where a.owner_id=auth.uid() and c.retention_until>now() and c.status='received')
    );
$$;

create function public.mark_request_replies_read(p_ids uuid[])
returns integer language plpgsql security definer set search_path = '' as $$
declare affected integer;
begin
    if coalesce(cardinality(p_ids),0) not between 1 and 100 then return 0; end if;
    update public.consultation_replies r set student_read_at=now()
    from public.consultation_requests c where c.id=r.request_id and r.id=any(p_ids)
        and c.student_id=auth.uid() and c.retention_until>now() and r.student_read_at is null;
    get diagnostics affected = row_count;
    return affected;
end;
$$;
revoke all on function public.get_request_counts(), public.mark_request_replies_read(uuid[]) from public, anon, authenticated;
grant execute on function public.get_request_counts(), public.mark_request_replies_read(uuid[]) to authenticated;

create or replace function public.reply_to_academy_request(p_id uuid,p_status text,p_reply text)
returns void language plpgsql security definer set search_path = '' as $$
declare current_status text; reply_text text := btrim(p_reply);
begin
    if reply_text is null or char_length(reply_text) not between 2 and 1000 then
        raise exception 'Reply required' using errcode = '22023';
    end if;
    select c.status into current_status from public.consultation_requests c
    join public.academies a on a.id=c.academy_id
    where c.id=p_id and c.retention_until>now() and a.owner_id=auth.uid() for update of c;
    if not found then raise exception 'Request inaccessible or expired' using errcode = '42501'; end if;
    if current_status=p_status and exists (
        select 1 from public.consultation_replies r where r.request_id=p_id and r.status=p_status and r.reply=reply_text
    ) then return; end if;
    if p_status is null or not ((current_status='received' and p_status in ('confirmed','cancelled'))
        or (current_status='confirmed' and p_status in ('completed','cancelled'))) then
        raise exception 'Request status has changed' using errcode = 'PT409';
    end if;
    update public.consultation_requests set status=p_status,updated_at=now() where id=p_id;
    insert into public.consultation_replies (request_id,status,reply) values (p_id,p_status,reply_text);
end;
$$;

notify pgrst, 'reload schema';
commit;
