begin;

create table public.academy_reviews (
    id uuid primary key default gen_random_uuid(),
    academy_id uuid not null references public.academies on delete cascade,
    student_id uuid not null references public.student_profiles on delete cascade,
    rating smallint not null check (rating between 1 and 5),
    body text not null check (char_length(body) between 2 and 500),
    created_at timestamptz not null default now(),
    unique (academy_id, student_id)
);
alter table public.academy_reviews enable row level security;
revoke all on public.academy_reviews from public, anon, authenticated;
create index academy_reviews_recent_idx on public.academy_reviews (academy_id, created_at desc);

create function public.get_academy_review_summaries(p_ids uuid[])
returns table (academy_id uuid, average numeric, review_count bigint)
language sql stable security definer set search_path = '' as $$
    select r.academy_id, round(avg(r.rating), 1), count(*)
    from public.academy_reviews r join public.academies a on a.id = r.academy_id
    where cardinality(p_ids) <= 50 and r.academy_id = any(p_ids) and a.is_published
    group by r.academy_id;
$$;

create function public.get_academy_reviews(p_id uuid, p_offset integer default 0)
returns table (rating smallint, body text, author text, created_at timestamptz, mine boolean)
language sql stable security definer set search_path = '' as $$
    select r.rating, r.body,
        case when char_length(p.name) <= 2 then left(p.name, 1) || '*'
            else left(p.name, 1) || repeat('*', char_length(p.name) - 2) || right(p.name, 1) end,
        r.created_at, coalesce(r.student_id = auth.uid(), false)
    from public.academy_reviews r
    join public.academies a on a.id = r.academy_id
    join public.student_profiles p on p.user_id = r.student_id
    where r.academy_id = p_id and a.is_published
    order by (r.student_id = auth.uid()) desc nulls last, r.created_at desc, r.id
    limit 10 offset greatest(p_offset, 0);
$$;

create function public.save_academy_review(p_id uuid, p_rating smallint, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
begin
    if not exists (select 1 from public.student_profiles where user_id = auth.uid()) then
        raise exception 'Student account required' using errcode = '42501';
    end if;
    perform 1 from public.academies where id = p_id and is_published for share;
    if not found then raise exception 'Academy is not public' using errcode = '42501'; end if;
    insert into public.academy_reviews (academy_id, student_id, rating, body)
        values (p_id, auth.uid(), p_rating, btrim(p_body))
    on conflict (academy_id, student_id) do update set rating = excluded.rating, body = excluded.body;
end;
$$;

create function public.unpublish_academy(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
    update public.academies set is_published = false where id = p_id and owner_id = auth.uid();
    if not found then raise exception 'Academy access denied' using errcode = '42501'; end if;
end;
$$;

alter table public.consultation_requests
    add column request_kind text not null default 'consultation' check (request_kind in ('consultation','enrollment'));
drop index public.consultation_one_active_idx;
create unique index consultation_one_active_idx on public.consultation_requests (student_id, academy_id, request_kind)
    where status in ('received','confirmed');

create function public.submit_academy_request(
    p_academy uuid, p_name text, p_email text, p_phone text, p_class text,
    p_grade text, p_time text, p_message text, p_consent boolean, p_kind text
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare caller uuid := auth.uid(); academy_label text; saved_id uuid;
begin
    if p_kind is null or p_kind not in ('consultation','enrollment') or p_consent is distinct from true then
        raise exception 'Valid request type and consent required' using errcode = '22023';
    end if;
    perform 1 from public.student_profiles where user_id = caller for update;
    if not found then raise exception 'Student account required' using errcode = '42501'; end if;
    select name into academy_label from public.academies where id = p_academy and is_published for share;
    if not found then raise exception 'Academy is not public' using errcode = '42501'; end if;
    if exists (select 1 from public.consultation_requests where student_id = caller and created_at > now() - interval '20 seconds')
       or (select count(*) from public.consultation_requests where student_id = caller and created_at > now() - interval '1 hour') >= 5 then
        raise exception 'Request rate limit' using errcode = 'P0429';
    end if;
    update public.consultation_requests set status = 'cancelled', updated_at = now()
    where student_id = caller and academy_id = p_academy and request_kind = p_kind
        and retention_until <= now() and status in ('received','confirmed');
    insert into public.consultation_requests (student_id,academy_id,academy_name,contact_name,contact_email,contact_phone,
        requested_class,student_grade,preferred_time,message,request_kind)
    values (caller,p_academy,academy_label,btrim(p_name),btrim(p_email),btrim(p_phone),btrim(p_class),p_grade,
        btrim(p_time),btrim(p_message),p_kind)
    returning id into saved_id;
    return saved_id;
end;
$$;

create or replace function public.submit_consultation(
    p_academy uuid, p_name text, p_email text, p_phone text, p_class text,
    p_grade text, p_time text, p_message text, p_consent boolean
)
returns uuid language sql security invoker set search_path = '' as $$
    select public.submit_academy_request(p_academy,p_name,p_email,p_phone,p_class,p_grade,p_time,p_message,p_consent,'consultation');
$$;

revoke all on function public.get_academy_review_summaries(uuid[]), public.get_academy_reviews(uuid,integer),
    public.save_academy_review(uuid,smallint,text), public.unpublish_academy(uuid),
    public.submit_academy_request(uuid,text,text,text,text,text,text,text,boolean,text)
    from public, anon, authenticated;
grant execute on function public.get_academy_review_summaries(uuid[]), public.get_academy_reviews(uuid,integer) to anon, authenticated;
grant execute on function public.save_academy_review(uuid,smallint,text), public.unpublish_academy(uuid),
    public.submit_academy_request(uuid,text,text,text,text,text,text,text,boolean,text) to authenticated;

commit;
