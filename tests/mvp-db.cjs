const assert = require('node:assert/strict');
const fs = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');

const db = new PGlite();
const [operator, otherOperator, student, otherStudent, invalid] = [1, 2, 3, 4, 5]
  .map(n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`);
const base = 'supabase/migrations/';

async function role(name, id = '') {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
  await db.exec('set role ' + name);
}
async function count(table) {
  return (await db.query('select count(*)::integer as total from ' + table)).rows[0].total;
}
const programs = JSON.stringify([{ subject: '수학', grade_groups: ['중등'], monthly_fee: 255000, teaching_method: '수업' }]);
const legacySave = (name, region) => db.query(
  "select public.save_academy(null,$1,'주소',$2,'소개',$3::jsonb) id", [name, region, programs]
);
const save = (region, name) => db.query(
  "select public.save_academy_mvp(null,$1,'주소',$2,'소개',$3::jsonb) id", [name, region, programs]
);
const submit = academy => db.query(
  "select public.submit_consultation($1,'신청자','student@example.invalid','01012345678','수학','중등','평일 저녁','문의',true) id",
  [academy]
);

async function test() {
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; create schema storage;
    create table auth.users (id uuid primary key, raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid
    $$;
    create table storage.buckets (
      id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]
    );
    create table storage.objects (bucket_id text, name text, primary key (bucket_id,name));
    alter table storage.objects enable row level security;
    grant usage on schema auth, storage to anon, authenticated;
    grant select, insert, update, delete on storage.objects to anon, authenticated;
  `);
  await db.exec(fs.readFileSync(base + '20261207000100_academy_catalog.sql','utf8'));
  await db.query("insert into auth.users values ($1,'{}'),($2,'{}')", [operator, otherOperator]);
  await role('authenticated',operator);
  const oldId = (await legacySave('기존 학원','강남')).rows[0].id;
  const unknownId = (await legacySave('기존 기타 학원','기타')).rows[0].id;
  await db.exec('reset role');
  await db.query('update public.academies set is_published=true where id=$1',[oldId]);
  await db.exec(fs.readFileSync(base + '20261208000100_mvp.sql','utf8'));

  assert.equal((await db.query('select count(distinct province)::int n from public.regions')).rows[0].n,17);
  const region = (await db.query("select id from public.regions where province='서울특별시' and district='강남구'")).rows[0].id;
  assert.deepEqual((await db.query('select is_published,region_id from public.academies where id=$1',[oldId])).rows[0],
    { is_published:true, region_id:region });
  assert.equal((await db.query('select region_id from public.academies where id=$1',[unknownId])).rows[0].region_id,null);
  const signup = { account_kind:'student', privacy_consent:true, signup_name:'학생', signup_phone:'01012345678', signup_region:region };
  await db.query('insert into auth.users values ($1,$3),($2,$3)',[student,otherStudent, signup]);
  await db.query("insert into auth.users values ('00000000-0000-0000-0000-000000000006','{}')");
  assert.equal((await db.query("select role from public.account_roles where user_id='00000000-0000-0000-0000-000000000006'")).rows[0].role,'operator');
  assert.equal((await db.query('select raw_user_meta_data from auth.users where id=$1',[student])).rows[0].raw_user_meta_data.signup_phone,undefined);
  await assert.rejects(db.query('insert into auth.users values ($1,$2)',[invalid,{...signup,privacy_consent:false}]),{code:'22023'});

  await role('authenticated',operator);
  const academy = (await save(region,'등록 학원')).rows[0].id;
  const cover = academy + '/cover', proof = academy + '/proof';
  await db.query("insert into storage.objects values ('academy-images',$1),('academy-proofs',$2)",[cover,proof]);
  await assert.rejects(db.query("insert into storage.objects values ('academy-images',$1)",[academy+'/gallery-6']),{code:'42501'});
  await role('anon');
  assert.equal(await count('storage.objects'),0);
  assert.equal(await count('public.academies'),1);
  await role('authenticated',student);
  assert.equal(await count('public.student_profiles'),1);
  assert.equal((await db.query('update public.student_profiles set name=$1 where user_id=$2',['다른 이름',otherStudent])).affectedRows,0);
  await assert.rejects(db.exec("update public.account_roles set role='operator'"),{code:'42501'});
  await assert.rejects(save(region,'권한 없음'),{code:'42501'});
  await assert.rejects(submit(academy),{code:'42501'});
  await db.exec('reset role');
  await assert.rejects(db.query('update public.academies set is_published=true where id=$1',[academy]),{code:'23514'});
  await role('authenticated',operator);
  await db.query("select public.submit_verification($1,'document','registration')",[academy]);
  await db.exec('reset role');
  await db.query('update public.academies set is_published=true where id=$1',[academy]);
  await role('anon');
  assert.deepEqual((await db.query('select name from storage.objects')).rows,[{name:cover}]);
  assert.equal(await count('public.academies'),2);
  await assert.rejects(submit(academy),{code:'42501'});
  await role('authenticated',otherOperator);
  assert.equal((await db.query('delete from storage.objects where name=$1',[cover])).affectedRows,0);
  assert.equal(await count('public.academy_verification'),0);
  await assert.rejects(db.query('select public.begin_verification_review($1)',[academy]),{code:'42501'});

  await role('authenticated',student);
  await db.query('insert into public.academy_favorites(academy_id) values ($1)',[academy]);
  const consultation = (await submit(academy)).rows[0].id;
  await assert.rejects(submit(academy),{code:'P0429'});
  await role('authenticated',otherStudent);
  assert.equal(await count('public.academy_favorites'),0);
  assert.equal(await count('public.consultation_requests'),0);
  await assert.rejects(db.query("select public.update_consultation_status($1,'confirmed')",[consultation]),{code:'42501'});
  await role('authenticated',otherOperator);
  assert.equal(await count('public.consultation_requests'),0);
  await assert.rejects(db.query("select public.update_consultation_status($1,'confirmed')",[consultation]),{code:'42501'});
  await role('authenticated',operator);
  assert.equal(await count('public.consultation_requests'),1);
  await db.query("select public.update_consultation_status($1,'confirmed')",[consultation]);
  await role('authenticated',student);
  assert.equal((await db.query('select status from public.consultation_requests')).rows[0].status,'confirmed');
  await db.exec('reset role');
  await db.query("update public.consultation_requests set created_at=now()-interval '21 seconds' where id=$1",[consultation]);
  await role('authenticated',student);
  await assert.rejects(submit(academy),{code:'23505'});
  await role('authenticated',operator);
  await db.query("select public.update_consultation_status($1,'completed')",[consultation]);
  await role('authenticated',student);
  const second = (await submit(academy)).rows[0].id;
  assert.notEqual(second,consultation);
  await db.exec('reset role');
  await db.query("update public.consultation_requests set retention_until=now()-interval '1 minute' where id=$1",[consultation]);
  await role('authenticated',student);
  assert.equal(await count('public.consultation_requests'),1);
  await role('authenticated',operator);
  const skipped = (await save(region,'테스트 학원')).rows[0].id;
  await db.query("select public.submit_verification($1,'test_skipped',null)",[skipped]);
  assert.equal((await db.query('select is_published from public.academies where id=$1',[skipped])).rows[0].is_published,false);
  await db.exec('reset role');
  await db.query('update public.academies set is_published=true where id=$1',[skipped]);
  await db.exec(fs.readFileSync(base + '20261208000200_reviews_and_requests.sql','utf8'));
  await role('authenticated',student);
  await db.query("select public.save_academy_review($1,5::smallint,'처음 리뷰')",[academy]);
  await db.query("select public.save_academy_review($1,4::smallint,'수정 리뷰')",[academy]);
  await role('authenticated',otherStudent);
  await db.query("select public.save_academy_review($1,5::smallint,'다른 리뷰')",[academy]);
  await role('anon');
  assert.deepEqual((await db.query('select average::float8,review_count::int from public.get_academy_review_summaries(array[$1]::uuid[])',[academy])).rows,[{average:4.5,review_count:2}]);
  assert.deepEqual(Object.keys((await db.query('select * from public.get_academy_reviews($1)',[academy])).rows[0]),['rating','body','author','created_at','mine']);
  await assert.rejects(db.query('select * from public.academy_reviews'),{code:'42501'});
  await role('authenticated',otherOperator);
  await assert.rejects(db.query("select public.save_academy_review($1,5::smallint,'운영자 리뷰')",[academy]),{code:'42501'});
  await assert.rejects(db.query('select public.unpublish_academy($1)',[academy]),{code:'42501'});
  await db.exec('reset role');
  await db.query("update public.consultation_requests set created_at=now()-interval '21 seconds' where id=$1",[second]);
  await role('authenticated',student);
  const enrollment = await db.query("select public.submit_academy_request($1,'신청자','student@example.invalid','01012345678','수학','중등','평일 저녁','등록',true,'enrollment') id",[academy]);
  assert.equal((await db.query('select request_kind from public.consultation_requests where id=$1',[enrollment.rows[0].id])).rows[0].request_kind,'enrollment');
  await role('authenticated',operator);
  await db.query('select public.unpublish_academy($1)',[academy]);
  await role('anon');
  assert.equal((await db.query('select * from public.get_academy_reviews($1)',[academy])).rows.length,0);
  await role('authenticated',student);
  await assert.rejects(db.query("select public.save_academy_review($1,5::smallint,'비공개 리뷰')",[academy]),{code:'42501'});
  console.log('Follow-up SQL passed — reviews, masked public output, average/count, enrollment alongside consultation, and owner-only unpublish.');
  await db.exec('reset role');
  await db.exec(fs.readFileSync(base + '20261208000300_management.sql','utf8'));
  const admin = '00000000-0000-0000-0000-000000000006';
  await db.query("update public.account_roles set role='admin' where user_id=$1",[admin]);
  const reply = (id, state, body) => db.query('select public.reply_to_academy_request($1,$2,$3)',[id,state,body]);
  await role('authenticated',otherOperator);
  await assert.rejects(db.query("select * from public.list_admin_academies('pending')"),{code:'42501'});
  await assert.rejects(db.query("select public.admin_decide_academy($1,'published','')",[academy]),{code:'42501'});
  await assert.rejects(reply(second,'confirmed','다른 운영자 답장'),{code:'42501'});
  assert.equal(await count('public.consultation_replies'),0);
  await role('authenticated',operator);
  await assert.rejects(db.query("select public.update_consultation_status($1,'confirmed')",[second]),{code:'42501'});
  await assert.rejects(reply(second,'confirmed','  '),{code:'22023'});
  await reply(second,'confirmed','오후 6시에 연락드립니다.');
  await reply(second,'completed','상담을 마쳤습니다.');
  await reply(enrollment.rows[0].id,'cancelled','희망 시간에 수업이 없습니다.');
  await assert.rejects(reply(second,'cancelled','이미 완료'),{code:'42501'});
  await role('authenticated',student);
  assert.equal(await count('public.consultation_replies'),3);
  await assert.rejects(db.query("update public.account_roles set role='admin'"),{code:'42501'});
  await role('authenticated',otherStudent);
  assert.equal(await count('public.consultation_replies'),0);

  await role('authenticated',operator);
  await db.query("select public.save_academy_mvp($1,'등록 학원','주소',$2,'소개',$3::jsonb)",[academy,region,
    JSON.stringify([{...JSON.parse(programs)[0],schedule:'월·수 18:00'}])]);
  assert.equal((await db.query('select schedule from public.academy_programs where academy_id=$1',[academy])).rows[0].schedule,'월·수 18:00');
  await db.query("select public.save_academy_mvp($1,'등록 학원','주소',$2,'소개',$3::jsonb)",[academy,region,programs]);
  assert.equal((await db.query('select schedule from public.academy_programs where academy_id=$1',[academy])).rows[0].schedule,'월·수 18:00');
  await role('authenticated',admin);
  assert.equal((await db.query("select has_proof from public.list_admin_academies('pending') where id=$1",[academy])).rows[0].has_proof,true);
  assert.equal((await db.query("select count(*)::int from storage.objects where name=$1",[proof])).rows[0].count,1);
  assert.equal(await count('public.consultation_replies'),0);
  await assert.rejects(db.query("select public.admin_decide_academy($1,'rejected',' ')",[academy]),{code:'22023'});
  await db.query("select public.admin_decide_academy($1,'rejected','주소 확인이 필요합니다.')",[academy]);
  await role('authenticated',operator);
  assert.equal((await db.query('select note from public.academy_moderation where academy_id=$1',[academy])).rows[0].note,'주소 확인이 필요합니다.');
  await db.query('select public.request_academy_review($1)',[academy]);
  await role('authenticated',admin);
  assert.equal((await db.query("select state from public.list_admin_academies('pending') where id=$1",[academy])).rows[0].state,'pending');
  await db.query("select public.admin_decide_academy($1,'published','')",[academy]);
  await role('anon');
  assert.equal((await db.query('select id from public.academies where id=$1',[academy])).rows.length,1);
  assert.equal((await db.query('select name from storage.objects where name=$1',[proof])).rows.length,0);
  await role('authenticated',admin);
  await db.query("select public.admin_decide_academy($1,'hidden','')",[academy]);
  assert.equal((await db.query("select state from public.list_admin_academies('hidden') where id=$1",[academy])).rows[0].state,'hidden');
  console.log('Management SQL passed — schedule preservation, replies required and visible only to the parties, and admin proof/rejection/reapproval/visibility access.');
  await db.exec('reset role');
  await db.exec(fs.readFileSync(base + '20261208000400_search_notifications.sql','utf8'));
  const slots = [ { day:1,start:'18:00',end:'19:30' }, { day:3,start:'17:00',end:'18:30' } ];
  await role('authenticated',operator);
  await db.query("select public.save_academy_with_slots($1,'등록 학원','주소',$2,'소개',$3::jsonb)",[academy,region,
    JSON.stringify([{...JSON.parse(programs)[0],monthly_fee:320000,schedule_slots:slots}])]);
  await assert.rejects(db.query("select public.save_academy_mvp($1,'등록 학원','주소',$2,'소개',$3::jsonb)",[academy,region,
    JSON.stringify([{...JSON.parse(programs)[0],schedule_slots:[{day:1,start:'19:00',end:'18:00'}]}])]),{code:'23514'});
  await db.query("select public.save_academy_mvp($1,'테스트 학원','주소',$2,'소개',$3::jsonb)",[skipped,region,
    JSON.stringify([{...JSON.parse(programs)[0],monthly_fee:200000,schedule_slots:[{day:1,start:'19:00',end:'20:30'}]}])]);
  await role('authenticated',admin);
  await db.query("select public.admin_decide_academy($1,'published','')",[academy]);
  await role('anon');
  const search = (sort,day=null,offset=0,limit=20) => db.query(
    "select id,total_count::int as total from public.search_public_academies(array[$1]::integer[],'수학','중등',$2,$3,$4,$5)",
    [region,day,sort,offset,limit]
  );
  assert.equal((await search('fee_asc')).rows[0].id,skipped);
  assert.equal((await search('fee_desc')).rows[0].id,academy);
  assert.equal((await search('schedule',1)).rows[0].id,academy);
  assert.deepEqual((await search('schedule',3)).rows,[{id:academy,total:1}]);
  assert.deepEqual((await search('rating',null,0,1)).rows,[{id:academy,total:3}]);
  assert.equal((await search('rating',null,1,1)).rows[0].id,skipped);
  await role('authenticated',student);
  assert.equal((await db.query('select public.get_request_counts() data')).rows[0].data.unread_replies,3);
  const unread = (await db.query('select id from public.consultation_replies order by created_at')).rows[0].id;
  await role('authenticated',otherStudent);
  assert.equal((await db.query('select public.mark_request_replies_read(array[$1]::uuid[]) n',[unread])).rows[0].n,0);
  await role('authenticated',student);
  assert.equal((await db.query('select public.mark_request_replies_read(array[$1]::uuid[]) n',[unread])).rows[0].n,1);
  assert.equal((await db.query('select public.get_request_counts() data')).rows[0].data.unread_replies,2);
  await role('authenticated',operator);
  await reply(enrollment.rows[0].id,'cancelled','희망 시간에 수업이 없습니다.');
  assert.equal(await count('public.consultation_replies'),3);
  await assert.rejects(reply(enrollment.rows[0].id,'confirmed','상태가 이미 변경됨'),{code:'PT409'});
  await db.exec('reset role');
  await db.query("update public.consultation_requests set created_at=now()-interval '22 seconds' where id=$1",[enrollment.rows[0].id]);
  await role('authenticated',student);
  const nextEnrollment = (await db.query("select public.submit_academy_request($1,'신청자','student@example.invalid','01012345678','수학','중등','평일 저녁','재등록 신청',true,'enrollment') id",[academy])).rows[0].id;
  await role('authenticated',operator);
  assert.equal((await db.query('select public.get_request_counts() data')).rows[0].data.pending_requests,1);
  await reply(nextEnrollment,'confirmed','수강 요청을 확인했습니다.');
  await reply(nextEnrollment,'completed','수강 등록을 마쳤습니다.');
  assert.equal((await db.query('select status from public.consultation_requests where id=$1',[nextEnrollment])).rows[0].status,'completed');
  console.log('Search and notifications SQL passed — fee, class time, weekday, rating, pagination, unread isolation, and retry-safe replies.');
  console.log('MVP SQL passed — legacy data, roles, profiles, regions, approval, both proof paths, storage permissions, favorites, consultation isolation, status, duplicate/retry and expiration.');
}

test().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => db.close());
