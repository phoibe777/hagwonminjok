-- 먼저 seed_demo_academies.sql로 학원을 등록합니다.
-- SQL Editor에서 운영자 UUID와 학생·학부모 테스트 계정 1~3개의 UUID를 입력한 후 실행합니다.
-- 2·3번 계정이 없다면 해당 따옴표를 빈 상태로 두면 됩니다.
begin;

do $$
declare
    operator_uuid text := '여기에_운영자_UUID';
    reviewer_1_uuid text := '여기에_테스트_학생_또는_학부모_UUID';
    reviewer_2_uuid text := '';
    reviewer_3_uuid text := '';
    operator_id uuid;
    reviewer_ids uuid[];
    reviewer_id uuid;
    academy_id_found uuid;
    entry record;
    inserted integer := 0;
    existing integer := 0;
    unavailable integer := 0;
    affected integer;
begin
    if operator_uuid !~* '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' then
        raise exception 'operator_uuid에 학원 운영자 계정의 UUID를 입력해 주세요.';
    end if;
    if btrim(reviewer_1_uuid) = '' or exists (
        select 1 from unnest(array[reviewer_1_uuid,reviewer_2_uuid,reviewer_3_uuid]) as u(value)
        where btrim(value) <> ''
          and btrim(value) !~* '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'
    ) then
        raise exception 'reviewer_1_uuid에 학생·학부모 테스트 계정의 UUID를 넣어 주세요. 선택 계정은 비워 둘 수 있습니다.';
    end if;

    operator_id := operator_uuid::uuid;
    if not exists (select 1 from public.account_roles where user_id=operator_id and role='operator') then
        raise exception 'operator_uuid에 해당하는 운영자 계정이 없습니다.';
    end if;
    reviewer_ids := array[
        nullif(btrim(reviewer_1_uuid),'')::uuid,
        nullif(btrim(reviewer_2_uuid),'')::uuid,
        nullif(btrim(reviewer_3_uuid),'')::uuid
    ];
    if cardinality(array_remove(reviewer_ids,null)) <> (select count(distinct id) from unnest(reviewer_ids) as u(id)) then
        raise exception '리뷰어 UUID는 서로 달라야 합니다.';
    end if;
    if exists (
        select 1 from unnest(reviewer_ids) as u(id)
        where u.id is not null and not exists (
            select 1 from public.student_profiles p
            join public.account_roles r on r.user_id=p.user_id
            where p.user_id=u.id and r.role='student'
        )
    ) then raise exception '리뷰어는 학생·학부모 회원가입을 완료한 테스트 계정이어야 합니다.'; end if;

    for entry in
        select * from (values
            ('대치 라온수학학원',1,4,'틀린 문제를 바로 설명하기보다 먼저 다시 풀게 해서 어디서 헷갈렸는지 알기 쉬웠어요.'),
            ('대치 라온수학학원',2,5,'숙제 오답을 다음 수업에서 다시 확인해 주는 점이 좋았습니다. 주간 진도도 한눈에 알 수 있었어요.'),
            ('대치 라온수학학원',3,4,'질문할 시간은 충분했어요. 학교 시험 기간에는 과제량이 조금 많은 편이었습니다.'),
            ('역삼 더라인수학학원',1,3,'단원별 진도가 일정해서 복습하기 좋았지만, 어려운 문제 풀이 시간이 조금 더 길면 좋겠어요.'),
            ('역삼 더라인수학학원',2,4,'인원이 많지 않아 모르는 부분을 물어보기 쉬웠어요. 늦은 수업 시간은 학원 끝나고 이동할 때 고려해야 할 것 같아요.'),
            ('삼성 수리온 수학학원',1,5,'정답만 확인하지 않고 풀이를 말로 설명해서 서술형에서 어떤 내용을 적어야 하는지 감이 잡혔어요.'),
            ('공덕 온수학학원',1,4,'연산과 문장제를 섞어서 풀어 보는 점이 좋았어요. 어려워하면 바로 전 단계 문제로 돌아갈 수 있었습니다.'),
            ('공덕 온수학학원',2,5,'매주 어떤 유형을 틀렸는지 보여 줘서 집에서 무엇을 다시 보면 좋을지 알기 쉬웠습니다.'),
            ('망원 리드업영어학원',1,4,'글을 읽고 한 문장으로 요약하는 활동이 도움 됐어요. 말하기가 익숙하지 않으면 처음에는 조금 어색할 수 있어요.'),
            ('망원 리드업영어학원',2,4,'읽기와 말하기를 한 수업에서 해볼 수 있는 점이 좋았고, 준비해 간 내용을 발표하기에 부담이 크지 않았어요.'),
            ('연남 바른문장 국어학원',1,5,'비문학 지문에서 근거 문장을 찾은 뒤 답안을 쓰게 해서 채점 기준을 이해하기 쉬웠어요.'),
            ('연남 바른문장 국어학원',2,4,'첨삭에서 어떤 문장을 왜 고쳐야 하는지 구체적으로 알려 줬어요. 지문을 읽는 속도가 느리면 복습이 필요합니다.'),
            ('잠실 수학의길 학원',1,4,'학교 시험 범위에 맞춰 주마다 복습할 문제를 정리해 줘서 계획 세우기가 편했습니다.'),
            ('잠실 수학의길 학원',2,3,'문제 난이도가 다양했어요. 수업 끝나는 시간이 늦어서 다른 일정과 겹치는지는 살펴봐야 할 것 같아요.'),
            ('가락 소리영어학원',1,5,'역할극이 있어서 아이가 틀리는 걸 크게 신경 쓰지 않고 영어로 말해 볼 수 있었어요.'),
            ('목동 바른수학학원',1,4,'풀이 노트에 실수한 이유까지 적는 방식이 익숙해지고 나니 혼자 복습하기 편했어요.'),
            ('목동 바른수학학원',2,5,'기본 개념이 빠진 채로 문제를 풀고 있다는 걸 알려 줬어요. 복습 주기가 일정해서 따라가기 좋았습니다.'),
            ('영통 개념길 수학학원',1,4,'모두가 같은 문제만 풀지 않고 부족한 단원을 골라 다시 풀 수 있는 점이 좋았습니다.'),
            ('영통 개념길 수학학원',2,3,'설명은 차근차근 해 주지만 이미 익숙한 단원에서는 문제 난이도가 조금 더 높아도 좋겠어요.'),
            ('송도 탐구공방 과학학원',1,5,'실험 절차를 미리 생각해 보고 결과가 예상과 왜 달랐는지 얘기하는 시간이 재미있었어요.'),
            ('송도 탐구공방 과학학원',2,4,'실험 중심이라 흥미를 유지하기 좋았어요. 실험일지를 쓰는 숙제는 아이에 따라 시간이 좀 걸릴 수 있어요.'),
            ('노형 하루진도 학원',1,4,'과목별로 해야 할 일을 정리해 줘서 혼자 공부할 때 무엇부터 할지 정하기 편했습니다.'),
            ('노형 하루진도 학원',2,5,'한 과목에만 시간이 몰리지 않도록 계획을 잡아 주는 점이 좋았어요. 복습 진행 상황도 확인할 수 있었습니다.')
        ) as examples(academy_name,reviewer_slot,rating,body)
    loop
        reviewer_id := reviewer_ids[entry.reviewer_slot];
        if reviewer_id is null then continue; end if;
        begin
            -- 해당 운영자가 만든 이름 일치 학원 중 테스트 서류 생략으로 공개된 항목만 대상으로 합니다.
            select a.id into strict academy_id_found
            from public.academies a
            join public.academy_verification v on v.academy_id=a.id and v.submission_mode='test_skipped'
            where a.owner_id=operator_id and a.name=entry.academy_name and a.is_published
                  and a.address like '% 일대';
        exception
            when no_data_found or too_many_rows then
                unavailable := unavailable + 1;
                continue;
        end;

        insert into public.academy_reviews(academy_id,student_id,rating,body)
        values (academy_id_found,reviewer_id,entry.rating,'[예시 리뷰] ' || entry.body)
        on conflict (academy_id,student_id) do nothing;
        get diagnostics affected = row_count;
        inserted := inserted + affected;
        existing := existing + (1 - affected);
    end loop;

    if inserted + existing = 0 then
        raise exception '대상 학원이 없습니다. 최신 학원 일괄 등록 SQL과 학원의 공개 상태를 확인해 주세요.';
    end if;
    raise notice '예시 리뷰 %건 추가. 기존 리뷰 유지 %건. 대상 학원 없음 또는 복수 일치 %건.',inserted,existing,unavailable;
end;
$$;

commit;
