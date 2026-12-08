-- 발표용 가상 학원 30곳. 기존 마이그레이션을 모두 적용한 뒤 SQL Editor에서 실행합니다.
-- 운영자의 UUID만 바꾸면 됩니다. 공개 없이 먼저 살펴보려면 아래 publish_demo를 false로 변경합니다.
begin;

do $$
declare
    operator_uuid text := '여기에_운영자_UUID';
    publish_demo boolean := true;
    operator_id uuid;
    academy_id uuid;
    region_id_found integer;
    legacy_region text;
    demo record;
    was_published boolean;
    added integer := 0;
    renamed integer := 0;
begin
    if operator_uuid !~* '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' then
        raise exception 'operator_uuid에 학원 운영자 계정의 UUID를 입력해 주세요.';
    end if;
    operator_id := operator_uuid::uuid;
    if not exists (select 1 from public.account_roles where user_id=operator_id and role='operator') then
        raise exception '이 UUID에 해당하는 운영자 계정이 없습니다.';
    end if;

    for demo in
        select * from (values
            ('서울특별시','강남구','대치 라온수학학원','다온수리 연구실','대치동','수학',array['중등'],230000,array[1,3],'17:30','19:00','개념을 짧게 설명하고 학생별 오답을 함께 정리합니다.'),
            ('서울특별시','강남구','역삼 더라인수학학원','모눈길 수학학원','역삼동','수학',array['중등'],280000,array[1,3],'18:30','20:00','소수 인원으로 단원별 문제 풀이와 주간 진도 점검을 진행합니다.'),
            ('서울특별시','강남구','삼성 수리온 수학학원','정오수학 스튜디오','삼성동','수학',array['중등'],320000,array[1,5],'16:30','18:00','풀이 과정을 직접 설명하며 서술형 문제 해결력을 기릅니다.'),
            ('서울특별시','강남구','논현 브릿지영어학원','한칸씩 영어학원','논현동','영어',array['초등','중등'],260000,array[2,4],'17:00','18:30','짧은 읽기 자료를 바탕으로 말하기와 어휘를 함께 연습합니다.'),
            ('서울특별시','강남구','도곡 사이언스랩','궤도선 과학학원','도곡동','과학',array['중등','고등'],300000,array[3,6],'19:00','20:30','실험 자료를 해석하고 발견 과정을 정리하는 탐구 수업입니다.'),
            ('서울특별시','마포구','공덕 온수학학원','서로수학 교실','공덕동','수학',array['초등','중등'],210000,array[2,4],'16:00','17:30','기초 연산부터 문장제까지 학생별로 학습 단계를 조절합니다.'),
            ('서울특별시','마포구','망원 리드업영어학원','산책영어 스튜디오','망원동','영어',array['중등'],240000,array[1,3],'18:00','19:30','짧은 글을 읽고 자기 말로 요약하는 발표형 영어 수업입니다.'),
            ('서울특별시','마포구','연남 바른문장 국어학원','문장포켓 국어학원','연남동','국어',array['중등','고등'],270000,array[2,5],'18:30','20:00','비문학 독해와 서술형 답안 쓰기를 연결해 연습합니다.'),
            ('서울특별시','송파구','잠실 수학의길 학원','수의결 수학학원','잠실동','수학',array['중등','고등'],290000,array[1,4],'19:00','20:30','수준별 문제와 학교 시험 범위를 바탕으로 주간 복습을 진행합니다.'),
            ('서울특별시','송파구','가락 소리영어학원','말결 영어교실','가락동','영어',array['초등'],190000,array[2,4],'15:30','17:00','게임과 역할극으로 회화 표현을 익히는 초등 소그룹 수업입니다.'),
            ('서울특별시','송파구','문정 탐구숲 과학학원','초록렌즈 과학학원','문정동','과학',array['초등','중등'],230000,array[3,6],'17:00','18:30','생활 속 주제를 골라 관찰하고 실험 결과를 기록합니다.'),
            ('서울특별시','양천구','목동 바른수학학원','목동 오름칸 수학','목동','수학',array['중등'],240000,array[1,3],'17:00','18:30','단원별 핵심 개념을 풀이 노트에 정리하며 실수를 줄입니다.'),
            ('서울특별시','양천구','신정 포인트영어학원','두모금 영어학원','신정동','영어',array['중등','고등'],280000,array[2,5],'18:30','20:00','지문을 문장 구조별로 나누어 읽고 내신형 문제로 점검합니다.'),
            ('서울특별시','양천구','신월 생각나무 독서논술','종이숲 글쓰기학원','신월동','국어',array['초등','중등'],200000,array[3,6],'16:30','18:00','읽은 책을 토론하고 주장과 근거를 글로 정리합니다.'),
            ('서울특별시','노원구','중계 정진수학학원','계단수리 학원','중계동','수학',array['고등'],340000,array[1,5],'19:00','21:00','고등 개념의 연결 관계를 먼저 정리하고 응용 유형을 공부합니다.'),
            ('서울특별시','노원구','상계 하이랩 과학학원','별잇기 과학교실','상계동','과학',array['초등','중등'],220000,array[2,6],'16:00','17:30','관찰과 간단한 실험을 통해 과학 용어를 스스로 설명하게 합니다.'),
            ('서울특별시','노원구','공릉 하루공부 학원','고른길 학습관','공릉동','종합',array['중등'],330000,array[2,4],'18:00','20:00','국어·영어·수학의 주간 목표를 함께 세우고 과목별 복습을 관리합니다.'),
            ('서울특별시','서초구','방배 지문읽기 국어학원','아침결 국어학원','방배동','국어',array['고등'],300000,array[3,6],'18:00','19:30','문학 작품과 비문학 자료를 읽고 근거 중심으로 답안을 작성합니다.'),
            ('서울특별시','성동구','성수 그림수학학원','도형창 수학교실','성수동','수학',array['초등'],180000,array[2,4],'15:30','17:00','교구와 그림을 이용해 도형, 분수, 규칙을 이해하는 수업입니다.'),
            ('서울특별시','강서구','마곡 리딩하우스 영어학원','숨고르기 영어학원','마곡동','영어',array['초등','중등'],220000,array[1,4],'17:30','19:00','주제별 대화와 읽기 활동으로 영어 사용에 익숙해지도록 돕습니다.'),
            ('경기도','수원시 영통구','영통 개념길 수학학원','서랍수학 교실','영통동','수학',array['중등'],220000,array[1,3],'17:30','19:00','개념 학습 뒤 학생별 문제 묶음을 풀고 오답을 정리합니다.'),
            ('경기도','성남시 분당구','정자 논리선 국어학원','솔잎 독해학원','정자동','국어',array['중등','고등'],270000,array[2,5],'18:30','20:00','문단의 요지를 찾아 요약하고 시험형 질문에 답하는 수업입니다.'),
            ('부산광역시','해운대구','해운대 웨이브영어학원','물빛 영어교실','좌동','영어',array['초등','중등'],210000,array[1,4],'16:30','18:00','읽기 자료를 활용해 단어와 회화 표현을 반복 연습합니다.'),
            ('부산광역시','동래구','동래 수리길 수학학원','그물결 수학학원','명륜동','수학',array['중등','고등'],260000,array[2,5],'18:00','19:30','문제 유형을 분류하고 여러 풀이를 비교하는 수학 수업입니다.'),
            ('인천광역시','연수구','송도 탐구공방 과학학원','해뜰 과학스튜디오','송도동','과학',array['초등','중등'],225000,array[3,6],'17:00','18:30','일상에서 발견한 과학 문제를 실험 활동으로 해결합니다.'),
            ('인천광역시','부평구','부평 차근수학학원','반듯길 수학교실','부평동','수학',array['초등','중등'],195000,array[2,4],'16:30','18:00','학생이 취약한 단원을 매주 확인하고 기본 문제부터 다시 풉니다.'),
            ('대전광역시','유성구','유성 실험노트 과학학원','작은회로 과학학원','궁동','과학',array['중등','고등'],250000,array[2,6],'18:00','19:30','물리와 화학 사례를 실험 기록과 그래프로 정리합니다.'),
            ('대구광역시','수성구','범어 문해온 국어학원','넓은한줄 국어학원','범어동','국어',array['고등'],290000,array[1,5],'19:00','20:30','글의 구조를 분석하고 답안의 근거가 명확한지 첨삭합니다.'),
            ('광주광역시','광산구','수완 잉글리시가든','가온말 영어학원','수완동','영어',array['초등','중등'],205000,array[2,4],'17:00','18:30','주간 주제에 맞춰 영어 그림책과 짧은 발표 활동을 진행합니다.'),
            ('제주특별자치도','제주시','노형 하루진도 학원','바람씨앗 학습관','노형동','종합',array['초등','중등'],245000,array[1,3,5],'16:30','17:50','과목별 학습 계획을 세우고 국어·영어·수학 기본기를 꾸준히 점검합니다.')
        ) as examples(province,district,name,previous_name,neighborhood,subject,grades,fee,days,start_time,end_time,method)
    loop
        select r.id,coalesce(r.legacy_key,'기타') into strict region_id_found,legacy_region
        from public.regions r where r.province=demo.province and r.district=demo.district;

        if exists (
            select 1 from public.academies a
            where a.owner_id=operator_id and a.name=demo.name
        ) then continue; end if;

        -- 이전 파일로 등록한 행은 ID, 수업, 사용자 편집 내용과 공개 상태를 보존합니다.
        select a.id,a.is_published into academy_id,was_published
        from public.academies a
        join public.academy_verification v on v.academy_id=a.id and v.submission_mode='test_skipped'
        where a.owner_id=operator_id and a.region_id=region_id_found
            and a.name in ('[시연] ' || demo.previous_name, demo.previous_name)
            and (a.name='[시연] ' || demo.previous_name
                 or a.address like '% (시연 위치)'
                 or a.description like '발표를 위한 가상 학원입니다. %')
        order by a.created_at,a.id limit 1 for update of a;

        if found then
            update public.academies a
            set name=demo.name,
                address=regexp_replace(a.address,' [(]시연 위치[)]$',''),
                description=regexp_replace(a.description,'^발표를 위한 가상 학원입니다[.] ','')
            where a.id=academy_id;
            if was_published then
                update public.academies a set is_published=true where a.id=academy_id;
            end if;
            renamed := renamed + 1;
            continue;
        end if;

        insert into public.academies (owner_id,name,address,region,region_id,description)
        values (operator_id,demo.name,demo.province || ' ' || demo.district || ' ' || demo.neighborhood || ' 일대',
                legacy_region,region_id_found,demo.method)
        returning id into academy_id;

        insert into public.academy_programs
            (academy_id,subject,grade_groups,monthly_fee,teaching_method,schedule_slots,instructors)
        values (academy_id,demo.subject,demo.grades,demo.fee,demo.method,
            (select jsonb_agg(jsonb_build_object('day',d,'start',demo.start_time,'end',demo.end_time) order by d)
             from unnest(demo.days) d),'');

        insert into public.academy_verification (academy_id,submission_mode) values (academy_id,'test_skipped');
        if publish_demo then
            update public.academies set is_published=true where id=academy_id;
        end if;
        added := added + 1;
    end loop;
    raise notice '학원 %곳 추가, 이전 등록분 %곳 이름 변경. 신규 공개 설정: %',added,renamed,publish_demo;
end;
$$;

commit;
