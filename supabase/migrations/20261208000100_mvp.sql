begin;

create table public.regions (
    id integer generated always as identity primary key,
    province text not null,
    district text not null,
    legacy_key text unique,
    unique (province, district)
);

-- Lower-level choices use the city prefix for administrative districts in larger cities.
insert into public.regions (province, district)
select province, unnest(string_to_array(districts, '|'))
from (values
    ('서울특별시','종로구|중구|용산구|성동구|광진구|동대문구|중랑구|성북구|강북구|도봉구|노원구|은평구|서대문구|마포구|양천구|강서구|구로구|금천구|영등포구|동작구|관악구|서초구|강남구|송파구|강동구'),
    ('부산광역시','중구|서구|동구|영도구|부산진구|동래구|남구|북구|해운대구|사하구|금정구|강서구|연제구|수영구|사상구|기장군'),
    ('대구광역시','중구|동구|서구|남구|북구|수성구|달서구|달성군|군위군'),
    ('인천광역시','제물포구|영종구|미추홀구|연수구|남동구|부평구|계양구|서해구|검단구|강화군|옹진군'),
    ('광주광역시','동구|서구|남구|북구|광산구'),
    ('대전광역시','동구|중구|서구|유성구|대덕구'),
    ('울산광역시','중구|남구|동구|북구|울주군'),
    ('세종특별자치시','세종시'),
    ('경기도','수원시|수원시 장안구|수원시 권선구|수원시 팔달구|수원시 영통구|성남시 분당구|성남시 수정구|성남시 중원구|고양시 덕양구|고양시 일산동구|고양시 일산서구|용인시 처인구|용인시 기흥구|용인시 수지구|부천시 원미구|부천시 소사구|부천시 오정구|안산시 상록구|안산시 단원구|안양시 만안구|안양시 동안구|화성시 만세구|화성시 효행구|화성시 병점구|화성시 동탄구|평택시|시흥시|김포시|광주시|광명시|군포시|오산시|이천시|안성시|의왕시|하남시|여주시|과천시|의정부시|남양주시|파주시|양주시|구리시|포천시|동두천시|양평군|가평군|연천군'),
    ('강원특별자치도','춘천시|원주시|강릉시|동해시|태백시|속초시|삼척시|홍천군|횡성군|영월군|평창군|정선군|철원군|화천군|양구군|인제군|고성군|양양군'),
    ('충청북도','청주시 상당구|청주시 서원구|청주시 흥덕구|청주시 청원구|충주시|제천시|보은군|옥천군|영동군|증평군|진천군|괴산군|음성군|단양군'),
    ('충청남도','천안시 동남구|천안시 서북구|공주시|보령시|아산시|서산시|논산시|계룡시|당진시|금산군|부여군|서천군|청양군|홍성군|예산군|태안군'),
    ('전북특별자치도','전주시 완산구|전주시 덕진구|군산시|익산시|정읍시|남원시|김제시|완주군|진안군|무주군|장수군|임실군|순창군|고창군|부안군'),
    ('전라남도','목포시|여수시|순천시|나주시|광양시|담양군|곡성군|구례군|고흥군|보성군|화순군|장흥군|강진군|해남군|영암군|무안군|함평군|영광군|장성군|완도군|진도군|신안군'),
    ('경상북도','포항시 남구|포항시 북구|경주시|김천시|안동시|구미시|영주시|영천시|상주시|문경시|경산시|의성군|청송군|영양군|영덕군|청도군|고령군|성주군|칠곡군|예천군|봉화군|울진군|울릉군'),
    ('경상남도','창원시 의창구|창원시 성산구|창원시 마산합포구|창원시 마산회원구|창원시 진해구|진주시|통영시|사천시|김해시|밀양시|거제시|양산시|의령군|함안군|창녕군|고성군|남해군|하동군|산청군|함양군|거창군|합천군'),
    ('제주특별자치도','제주시|서귀포시')
) as data(province, districts);

-- Keep both city-level and district-level choices where a city has general districts.
insert into public.regions (province, district)
select distinct province, split_part(district, ' ', 1)
from public.regions where district like '%시 %구'
on conflict (province, district) do nothing;

update public.regions set legacy_key = left(district, -1)
where (province = '서울특별시' and district in ('강남구','마포구','송파구','양천구','노원구'))
   or (province = '경기도' and district = '수원시');

alter table public.regions enable row level security;
revoke all on public.regions from public, anon, authenticated;
grant select on public.regions to anon, authenticated;
create policy regions_read on public.regions for select to anon, authenticated using (true);

create table public.account_roles (
    user_id uuid primary key references auth.users on delete cascade,
    role text not null check (role in ('operator','student'))
);

-- Before MVP, all web registrations were made from the operator page.
insert into public.account_roles select id, 'operator' from auth.users;

create table public.student_profiles (
    user_id uuid primary key references public.account_roles on delete cascade,
    name text not null check (char_length(btrim(name)) between 1 and 80),
    phone text not null check (phone ~ '^[+0-9 ()-]{7,25}$' and length(regexp_replace(phone,'[^0-9]','','g')) between 7 and 15),
    region_id integer not null references public.regions,
    consent_at timestamptz not null default now(),
    consent_version text not null default '2026-12-08'
);

alter table public.account_roles enable row level security;
alter table public.student_profiles enable row level security;
revoke all on public.account_roles, public.student_profiles from public, anon, authenticated;
grant select on public.account_roles, public.student_profiles to authenticated;
grant update (name, phone, region_id) on public.student_profiles to authenticated;
create policy account_read_own on public.account_roles for select to authenticated using (user_id = (select auth.uid()));
create policy profile_read_own on public.student_profiles for select to authenticated using (user_id = (select auth.uid()));
create policy profile_update_own on public.student_profiles for update to authenticated
    using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create function public.assign_hagwon_account()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
    if new.raw_user_meta_data->>'account_kind' = 'student' then
        if (new.raw_user_meta_data->>'privacy_consent') is distinct from 'true' then
            raise exception 'Privacy consent is required' using errcode = '22023';
        end if;
        insert into public.account_roles values (new.id,'student');
        insert into public.student_profiles (user_id,name,phone,region_id) values (
            new.id, btrim(new.raw_user_meta_data->>'signup_name'),
            btrim(new.raw_user_meta_data->>'signup_phone'), (new.raw_user_meta_data->>'signup_region')::integer
        );
        update auth.users set raw_user_meta_data = raw_user_meta_data
            - array['signup_name','signup_phone','signup_region','privacy_consent']::text[]
        where id = new.id;
    else
        insert into public.account_roles values (new.id,'operator');
    end if;
    return new;
end;
$$;

revoke all on function public.assign_hagwon_account() from public, anon, authenticated;
create trigger hagwon_new_account after insert on auth.users for each row execute function public.assign_hagwon_account();

alter table public.academies add column region_id integer references public.regions;
update public.academies a set region_id = r.id from public.regions r where r.legacy_key = a.region;
alter table public.academies add column requires_verification boolean not null default false;
alter table public.academies alter column requires_verification set default true;
create index academies_region_id_idx on public.academies (region_id) where is_published;
grant select (region_id) on public.academies to anon, authenticated;
grant update (region_id) on public.academies to authenticated;

alter policy academies_insert_own on public.academies with check (
    owner_id = (select auth.uid()) and not is_published
    and exists (select 1 from public.account_roles where user_id = (select auth.uid()) and role = 'operator')
);

create function public.save_academy_mvp(
    p_id uuid, p_name text, p_address text, p_region_id integer, p_description text, p_programs jsonb
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare saved_id uuid; legacy text;
begin
    select coalesce(legacy_key, '기타') into strict legacy from public.regions where id = p_region_id;
    saved_id := public.save_academy(p_id, p_name, p_address, legacy, p_description, p_programs);
    update public.academies set region_id = p_region_id where id = saved_id and region_id is distinct from p_region_id;
    return saved_id;
end;
$$;
revoke all on function public.save_academy_mvp(uuid,text,text,integer,text,jsonb) from public, anon, authenticated;
grant execute on function public.save_academy_mvp(uuid,text,text,integer,text,jsonb) to authenticated;

create table public.academy_verification (
    academy_id uuid primary key references public.academies on delete cascade,
    submission_mode text not null check (submission_mode in ('document','test_skipped')),
    document_type text check (document_type in ('registration','tutoring','business')),
    submitted_at timestamptz not null default now(),
    check ((submission_mode = 'document') = (document_type is not null))
);
alter table public.academy_verification enable row level security;
revoke all on public.academy_verification from public, anon, authenticated;
grant select on public.academy_verification to authenticated;
create policy verification_read_own on public.academy_verification for select to authenticated using (
    exists (select 1 from public.academies a where a.id = academy_id and a.owner_id = (select auth.uid()))
);

create function public.submit_verification(p_id uuid, p_mode text, p_type text)
returns void language plpgsql security definer set search_path = '' as $$
begin
    perform 1 from public.academies where id = p_id and owner_id = auth.uid() for update;
    if not found then raise exception 'Academy access denied' using errcode = '42501'; end if;
    if p_mode = 'document' and not exists (
        select 1 from storage.objects where bucket_id = 'academy-proofs' and name = p_id::text || '/proof'
    ) then raise exception 'Upload the proof first' using errcode = '22023'; end if;
    insert into public.academy_verification (academy_id,submission_mode,document_type) values (p_id,p_mode,p_type)
    on conflict (academy_id) do update set submission_mode = excluded.submission_mode,
        document_type = excluded.document_type, submitted_at = now();
    update public.academies set is_published = false, requires_verification = true where id = p_id;
end;
$$;
revoke all on function public.submit_verification(uuid,text,text) from public, anon, authenticated;
grant execute on function public.submit_verification(uuid,text,text) to authenticated;

create function public.begin_verification_review(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
    update public.academies set is_published = false, requires_verification = true
    where id = p_id and owner_id = auth.uid();
    if not found then raise exception 'Academy access denied' using errcode = '42501'; end if;
end;
$$;
revoke all on function public.begin_verification_review(uuid) from public, anon, authenticated;
grant execute on function public.begin_verification_review(uuid) to authenticated;

create function public.validate_academy_publication()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
    if new.region_id is distinct from old.region_id then new.is_published := false; end if;
    if new.is_published and not old.is_published and new.requires_verification and not exists (
        select 1 from public.academy_verification v
        where v.academy_id = new.id and (v.submission_mode = 'test_skipped' or exists (
            select 1 from storage.objects where bucket_id = 'academy-proofs' and name = new.id::text || '/proof'
        ))
    ) then raise exception 'Academy must submit verification or record the test-only skip before approval' using errcode = '23514'; end if;
    return new;
end;
$$;
revoke all on function public.validate_academy_publication() from public, anon, authenticated;
create trigger academy_publication_check before update on public.academies for each row execute function public.validate_academy_publication();

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types) values
    ('academy-images','academy-images',false,5242880,array['image/jpeg','image/png','image/webp']),
    ('academy-proofs','academy-proofs',false,5242880,array['application/pdf','image/jpeg','image/png']);

create function public.can_access_academy_file(p_bucket text, p_name text, p_write boolean)
returns boolean language sql stable security definer set search_path = '' as $$
    select exists (
        select 1 from public.academies a
        where a.id::text = split_part(p_name,'/',1)
          and (
            (p_bucket = 'academy-images' and p_name ~ '^[0-9a-f-]{36}/(cover|gallery-[1-5])$'
                and (a.owner_id = auth.uid() or (not p_write and a.is_published)))
            or (p_bucket = 'academy-proofs' and p_name ~ '^[0-9a-f-]{36}/proof$'
                and a.owner_id = auth.uid() and (not p_write or not a.is_published))
          )
    );
$$;
revoke all on function public.can_access_academy_file(text,text,boolean) from public, anon, authenticated;
grant execute on function public.can_access_academy_file(text,text,boolean) to anon, authenticated;
create policy hagwon_storage_read on storage.objects for select to anon, authenticated
    using (public.can_access_academy_file(bucket_id,name,false));
create policy hagwon_storage_insert on storage.objects for insert to authenticated
    with check (public.can_access_academy_file(bucket_id,name,true));
create policy hagwon_storage_update on storage.objects for update to authenticated
    using (public.can_access_academy_file(bucket_id,name,true))
    with check (public.can_access_academy_file(bucket_id,name,true));
create policy hagwon_storage_delete on storage.objects for delete to authenticated
    using (public.can_access_academy_file(bucket_id,name,true));

create table public.academy_favorites (
    student_id uuid not null default auth.uid() references public.student_profiles on delete cascade,
    academy_id uuid not null references public.academies on delete cascade,
    created_at timestamptz not null default now(),
    primary key (student_id,academy_id)
);
alter table public.academy_favorites enable row level security;
revoke all on public.academy_favorites from public, anon, authenticated;
grant select, delete on public.academy_favorites to authenticated;
grant insert (academy_id) on public.academy_favorites to authenticated;
create policy favorites_read_own on public.academy_favorites for select to authenticated
    using (student_id = (select auth.uid()));
create policy favorites_delete_own on public.academy_favorites for delete to authenticated
    using (student_id = (select auth.uid()));
create policy favorites_insert_own on public.academy_favorites for insert to authenticated
    with check (student_id = (select auth.uid()) and exists (
        select 1 from public.academies a where a.id = academy_id and a.is_published
    ));

create table public.consultation_requests (
    id uuid primary key default gen_random_uuid(),
    student_id uuid not null references public.student_profiles on delete cascade,
    academy_id uuid not null references public.academies on delete restrict,
    academy_name text not null,
    contact_name text not null check (char_length(contact_name) between 1 and 80),
    contact_email text not null check (length(contact_email) <= 254 and contact_email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'),
    contact_phone text not null check (contact_phone ~ '^[+0-9 ()-]{7,25}$' and length(regexp_replace(contact_phone,'[^0-9]','','g')) between 7 and 15),
    requested_class text not null check (length(requested_class) between 1 and 100),
    student_grade text not null check (student_grade in ('초등','중등','고등','기타')),
    preferred_time text not null check (length(preferred_time) between 1 and 120),
    message text not null check (length(message) between 1 and 1000),
    status text not null default 'received' check (status in ('received','confirmed','completed','cancelled')),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    consent_at timestamptz not null default now(),
    consent_version text not null default '2026-12-08',
    retention_until timestamptz not null default now() + interval '90 days'
);
create unique index consultation_one_active_idx on public.consultation_requests (student_id,academy_id)
    where status in ('received','confirmed');
create index consultation_student_time_idx on public.consultation_requests (student_id,created_at desc);
create index consultation_academy_time_idx on public.consultation_requests (academy_id,created_at desc);
alter table public.consultation_requests enable row level security;
revoke all on public.consultation_requests from public, anon, authenticated;
grant select on public.consultation_requests to authenticated;
create policy consultation_read_parties on public.consultation_requests for select to authenticated using (
    retention_until > now() and (student_id = (select auth.uid()) or exists (
        select 1 from public.academies a where a.id = academy_id and a.owner_id = (select auth.uid())
    ))
);

create function public.submit_consultation(
    p_academy uuid, p_name text, p_email text, p_phone text, p_class text,
    p_grade text, p_time text, p_message text, p_consent boolean
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare caller uuid := auth.uid(); academy_label text; saved_id uuid;
begin
    if p_consent is distinct from true then raise exception 'Consent required' using errcode = '22023'; end if;
    perform 1 from public.student_profiles where user_id = caller for update;
    if not found then raise exception 'Student account required' using errcode = '42501'; end if;
    select name into academy_label from public.academies where id = p_academy and is_published for share;
    if not found then raise exception 'Academy is not public' using errcode = '42501'; end if;
    if exists (select 1 from public.consultation_requests where student_id = caller and created_at > now() - interval '20 seconds')
       or (select count(*) from public.consultation_requests where student_id = caller and created_at > now() - interval '1 hour') >= 5 then
        raise exception 'Consultation rate limit' using errcode = 'P0429';
    end if;
    update public.consultation_requests set status = 'cancelled', updated_at = now()
    where student_id = caller and academy_id = p_academy and retention_until <= now() and status in ('received','confirmed');
    insert into public.consultation_requests (student_id,academy_id,academy_name,contact_name,contact_email,contact_phone,requested_class,student_grade,preferred_time,message)
    values (caller,p_academy,academy_label,btrim(p_name),btrim(p_email),btrim(p_phone),btrim(p_class),p_grade,btrim(p_time),btrim(p_message))
    returning id into saved_id;
    return saved_id;
end;
$$;

create function public.update_consultation_status(p_id uuid, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
begin
    update public.consultation_requests c set status = p_status, updated_at = now()
    where c.id = p_id and c.retention_until > now() and (
        (c.student_id = auth.uid() and c.status in ('received','confirmed') and p_status = 'cancelled')
        or (
            exists (select 1 from public.academies a where a.id = c.academy_id and a.owner_id = auth.uid())
            and ((c.status = 'received' and p_status in ('confirmed','cancelled'))
                or (c.status = 'confirmed' and p_status in ('completed','cancelled')))
        )
    );
    if not found then raise exception 'Consultation access or transition denied' using errcode = '42501'; end if;
end;
$$;

revoke all on function public.submit_consultation(uuid,text,text,text,text,text,text,text,boolean) from public, anon, authenticated;
revoke all on function public.update_consultation_status(uuid,text) from public, anon, authenticated;
grant execute on function public.submit_consultation(uuid,text,text,text,text,text,text,text,boolean),
    public.update_consultation_status(uuid,text) to authenticated;

commit;
