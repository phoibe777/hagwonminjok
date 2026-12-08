-- 기말 시연 이후의 신규 학생·학부모 가입 집계. SQL Editor에서 실행하는 읽기 전용 쿼리입니다.
-- 예: '2026-12-08 15:30:00+09:00'. 실제 수집을 시작한 시각으로 바꾸세요.
-- 종료 시각을 비워 두면 실행 시각까지 집계합니다.
-- 테스트나 평가 계정이 집계 기간 안에 만들어졌다면 excluded_user_ids에 해당 UUID를 넣으세요.
-- 예: array['테스트-계정-UUID','평가-계정-UUID']::uuid[]
with settings as (
    select
        '여기에_수집을_시작한_시각_입력'::timestamptz as started_at,
        coalesce(nullif('', '')::timestamptz, now()) as ended_at,
        array[]::uuid[] as excluded_user_ids
),
student_signups as (
    select u.email_confirmed_at
    from auth.users as u
    join public.account_roles as r on r.user_id = u.id
    cross join settings as s
    where r.role = 'student'
      and u.created_at >= s.started_at
      and u.created_at < s.ended_at
      and not u.id = any(s.excluded_user_ids)
)
select
    to_char(s.started_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI:SS') as "수집 시작 (한국시간)",
    to_char(s.ended_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI:SS') as "수집 종료 (한국시간)",
    (select count(*) from student_signups) as "신규 가입 요청 계정",
    (select count(*) from student_signups as u where u.email_confirmed_at < s.ended_at) as "이메일 확인 완료 계정"
from settings as s
where s.ended_at > s.started_at;
