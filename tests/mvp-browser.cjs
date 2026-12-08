const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright-core');

const root = process.cwd();
const sdk = fs.readFileSync(path.join(path.dirname(require.resolve('@supabase/supabase-js/package.json')), 'dist/umd/supabase.js'));
const academyId = '11111111-1111-1111-1111-111111111111';
const operatorId = '22222222-2222-2222-2222-222222222222';
const studentId = '33333333-3333-3333-3333-333333333333';
const consultationId = '44444444-4444-4444-4444-444444444444';
const adminId = '55555555-5555-5555-5555-555555555555';
const users = {
  'operator@example.test': {id:operatorId,email:'operator@example.test',user_metadata:{}},
  'student@example.test': {id:studentId,email:'student@example.test',user_metadata:{}},
  'admin@example.test': {id:adminId,email:'admin@example.test',user_metadata:{}}
};
const profile = { name:'테스트 학부모',phone:'01012345678',region_id:1 };
const regions = [
  {id:1,province:'서울특별시',district:'강남구',legacy_key:'강남'},
  {id:2,province:'인천광역시',district:'검단구',legacy_key:null}
];
const media = new Map();
const errors = [];
const visits = [];
const surveys = [];
let favorite = false;
let signup;
let academy;
let verification;
let moderation;
let consultation;
let enrollment;
let review;
let emailChange;
let passwordChange;
let recoveryEmail;
let lastSearch;
let extraAcademies = 0;

const contentTypes = { '.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8','.svg':'image/svg+xml' };
const server = http.createServer((request,response) => {
  const pathname = new URL(request.url,'http://localhost').pathname;
  if (pathname === '/js/config.js') {
    response.writeHead(200,{'content-type':contentTypes['.js']});
    return response.end("window.DHP_CONFIG={APPS_SCRIPT_URL:'https://script.google.com/macros/s/testfixture/exec',ENABLE_VISITOR_LOG:true};");
  }
  if (pathname === '/js/supabase-config.js') {
    response.writeHead(200,{'content-type':contentTypes['.js']});
    return response.end("window.HAGWON_SUPABASE={url:'https://fixture.supabase.co',publishableKey:'sb_publishable_test_fixture'};");
  }
  const parts = pathname === '/' ? '/index.html' : pathname;
  if (!/^\/(index|academy|operator|member|admin|reset-password|receipt-frame)\.html$|^\/(js|css|img)\/[\w.-]+$/.test(parts)) {
    response.writeHead(404); return response.end();
  }
  const file = path.join(root,parts);
  response.writeHead(200,{'content-type':contentTypes[path.extname(file)]});
  response.end(fs.readFileSync(file));
});

function makeToken(user) {
  const token = [{alg:'HS256',typ:'JWT'},{sub:user.id,role:'authenticated',exp:Math.floor(Date.now()/1000)+3600}]
    .map(obj=>Buffer.from(JSON.stringify(obj)).toString('base64url')).join('.')+'.fixture';
  return {access_token:token,refresh_token:'fixture-refresh',expires_in:3600,token_type:'bearer',user};
}
function authenticatedId(request) {
  const part = request.headers().authorization?.split('.')[1];
  return part ? JSON.parse(Buffer.from(part,'base64url')).sub : null;
}

async function mockSupabase(route) {
  const request = route.request();
  const { pathname,searchParams } = new URL(request.url());
  const method = request.method();
  function respond(json,status=200,headers={}) { return route.fulfill({status,json,headers:{'access-control-allow-origin':'*',...headers}}); }
  if (method === 'OPTIONS') return route.fulfill({status:204,headers:{
    'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,PATCH,PUT,DELETE,OPTIONS'
  }});
  const who = authenticatedId(request);
  const body = /json/.test(request.headers()['content-type'] || '') ? request.postDataJSON() : null;
  if (pathname.endsWith('/signup')) { signup = body; return respond(users[body.email]); }
  if (pathname.endsWith('/token')) return respond(makeToken(users[body.email]));
  if (pathname.endsWith('/recover')) {
    recoveryEmail = { email: body.email, redirect: searchParams.get('redirect_to') };
    return respond({});
  }
  if (pathname.endsWith('/user')) {
    if (method === 'PUT' && body.email) emailChange = body.email;
    if (method === 'PUT' && body.password) passwordChange = body.password;
    return respond({user:Object.values(users).find(user=>user.id===who)});
  }
  if (pathname.endsWith('/logout')) return route.fulfill({status:204,headers:{'access-control-allow-origin':'*'}});
  if (pathname.endsWith('/account_roles')) return respond({role:who===operatorId?'operator':who===adminId?'admin':'student'});
  if (pathname.endsWith('/student_profiles')) {
    if (method === 'PATCH') { Object.assign(profile,body); return route.fulfill({status:204,headers:{'access-control-allow-origin':'*'}}); }
    return respond(profile);
  }
  if (pathname.endsWith('/regions')) return respond(regions);
  if (pathname.endsWith('/save_academy_mvp') || pathname.endsWith('/save_academy_with_slots')) {
    assert.equal(who,operatorId);
    academy = {id:academyId,name:body.p_name,region_id:body.p_region_id,regions:regions.find(x=>x.id===body.p_region_id),
      address:body.p_address,description:body.p_description,is_published:academy?.is_published ?? false,
      academy_programs:body.p_programs,created_at:new Date().toISOString()};
    return respond(academyId);
  }
  if (pathname.endsWith('/academies')) {
    const owner = searchParams.has('owner_id');
    const district = searchParams.get('region_id');
    const found = academy && (owner ? who===operatorId : academy.is_published && (!district || district.includes(String(academy.region_id))));
    return respond(found?[academy]:[],200,{'content-range':found?'0-0/1':'*/0'});
  }
  if (pathname.endsWith('/search_public_academies')) {
    lastSearch = body;
    const eligible = academy?.is_published && (!body.p_region_ids.length || body.p_region_ids.includes(academy.region_id));
    const programs = eligible ? academy.academy_programs.filter(program =>
      (body.p_subject==='all' || program.subject===body.p_subject) &&
      (body.p_grade==='all' || program.grade_groups.includes(body.p_grade)) &&
      (!body.p_day || program.schedule_slots.some(slot=>slot.day===body.p_day))) : [];
    const results = programs.length ? Array.from({length:extraAcademies + 1}, (_, index) => ({
      ...academy, academy_programs:programs, total_count:extraAcademies + 1,
      id:index ? `99999999-9999-4999-8999-${String(index).padStart(12,'0')}` : academy.id,
      name:index ? `추가 학원 ${index}` : academy.name
    })) : [];
    return respond(results.slice(body.p_offset,body.p_offset+body.p_limit));
  }
  if (pathname.endsWith('/unpublish_academy')) {
    assert.equal(who,operatorId);
    academy.is_published=false;
    moderation={academy_id:academyId,state:'hidden'};
    return respond(null);
  }
  if (pathname.endsWith('/academy_moderation')) return respond(moderation?[moderation]:[]);
  if (pathname.endsWith('/request_academy_review')) {
    assert.equal(who,operatorId); moderation={academy_id:academyId,state:'pending'}; return respond(null);
  }
  if (pathname.endsWith('/list_admin_academies')) {
    assert.equal(who,adminId);
    const state = academy.is_published ? 'published' : moderation?.state ?? 'pending';
    return respond(body.p_state===state ? [{...academy,state,region_label:'서울 강남구',note:moderation?.note,
      proof_mode:verification.submission_mode, document_type:verification.document_type,has_proof:true,programs:academy.academy_programs}] : []);
  }
  if (pathname.endsWith('/admin_decide_academy')) {
    assert.equal(who,adminId);
    moderation={academy_id:academyId,state:body.p_state,note:body.p_note};
    academy.is_published=body.p_state==='published';
    return respond(null);
  }
  if (pathname.endsWith('/get_academy_review_summaries')) {
    return respond(review && academy.is_published ? [{academy_id:academyId,average:review.rating,review_count:1}] : []);
  }
  if (pathname.endsWith('/get_academy_reviews')) {
    return respond(review && academy.is_published ? [{...review,mine:who===studentId}] : []);
  }
  if (pathname.endsWith('/save_academy_review')) {
    assert.equal(who,studentId);
    review = {rating:body.p_rating,body:body.p_body,author:'테*****모',created_at:new Date().toISOString()};
    return respond(null);
  }
  if (pathname.endsWith('/academy_verification')) return respond(verification?[verification]:[]);
  if (pathname.endsWith('/begin_verification_review')) { academy.is_published=false; return respond(null); }
  if (pathname.endsWith('/submit_verification')) {
    verification = {submission_mode:body.p_mode,document_type:body.p_type}; academy.is_published = false; return respond(null);
  }
  if (pathname.endsWith('/academy_favorites')) {
    assert.equal(who,studentId);
    if (method==='POST') favorite=true;
    if (method==='DELETE') favorite=false;
    return respond(favorite?[{academy_id:academyId,academies:{name:academy.name}}]:[]);
  }
  if (pathname.endsWith('/submit_consultation') || pathname.endsWith('/submit_academy_request')) {
    assert.equal(who,studentId);
    const entry = {id:consultationId,academy_name:academy.name,contact_name:body.p_name,contact_email:body.p_email,
      contact_phone:body.p_phone,requested_class:body.p_class,student_grade:body.p_grade,
      preferred_time:body.p_time,message:body.p_message,status:'received',created_at:new Date().toISOString()};
    if(body.p_kind==='enrollment') enrollment = {...entry,id:academyId,request_kind:'enrollment'};
    else consultation=entry;
    return respond(consultationId);
  }
  if (pathname.endsWith('/reply_to_academy_request')) {
    assert.equal(who,operatorId);
    const item = body.p_id===consultation.id ? consultation : enrollment;
    item.status = body.p_status;
    const replies = (item.consultation_replies ??= []);
    replies.push({id:item.id+'-'+replies.length,status:body.p_status,reply:body.p_reply,created_at:new Date().toISOString(),student_read_at:null});
    return respond(null);
  }
  if (pathname.endsWith('/get_request_counts')) {
    const entries = [consultation,enrollment].filter(Boolean);
    return respond({pending_requests:who===operatorId?entries.filter(item=>item.status==='received').length:0,
      unread_replies:who===studentId?entries.flatMap(item=>item.consultation_replies??[]).filter(reply=>!reply.student_read_at).length:0});
  }
  if (pathname.endsWith('/mark_request_replies_read')) {
    assert.equal(who,studentId);
    const read = [consultation,enrollment].filter(Boolean).flatMap(item=>item.consultation_replies??[]).filter(reply=>body.p_ids.includes(reply.id));
    for (const reply of read) reply.student_read_at = new Date().toISOString();
    return respond(read.length);
  }
  if (pathname.endsWith('/consultation_requests')) {
    const statuses = searchParams.get('status') || '';
    return respond([consultation,enrollment].filter(item=>item && statuses.includes(item.status)));
  }
  if (pathname.includes('/storage/v1/object/list/')) {
    const prefix = pathname.split('/').at(-1)+'/'+body.prefix+'/';
    return respond([...media.keys()].filter(key=>key.startsWith(prefix)).map(key=>({name:key.slice(prefix.length),
      metadata:{mimetype:prefix.startsWith('academy-proofs')?'application/pdf':'image/png'}})));
  }
  if (pathname.includes('/storage/v1/object/sign/')) {
    if (method==='GET' && pathname.includes('/academy-proofs/')) return route.fulfill({
      contentType:'application/pdf',body:'%PDF-1.4',headers:{'content-disposition':'attachment; filename="academy-proof.pdf"'}
    });
    if (method==='GET') return route.fulfill({contentType:'image/png',
      body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jv1sAAAAASUVORK5CYII=','base64')});
    const bucket = pathname.split('/')[5];
    if (body.paths) return respond(body.paths.map(path=>media.has(bucket+'/'+path)
      ? {path,signedURL:'/object/sign/'+bucket+'/'+path+'?token=fixture'}
      : {path,error:'not found'}));
    return respond({signedURL:'/object/sign/academy-proofs/'+academyId+'/proof?token=fixture'});
  }
  if (pathname.includes('/storage/v1/object/academy-')) {
    const key = pathname.split('/').slice(4).join('/');
    if (method === 'DELETE') {
      for(const object of body.prefixes) media.delete(key+'/'+object);
      return respond([]);
    }
    assert.equal(who,operatorId);
    media.set(key,request.postDataBuffer());
    return respond({Key:key});
  }
  errors.push('Unexpected request '+method+' '+pathname);
  return respond({message:'Unexpected request'},500);
}

async function context(browser, base) {
  const ctx = await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await ctx.route('https://fixture.supabase.co/**',mockSupabase);
  await ctx.route('https://cdn.jsdelivr.net/**',route=>route.fulfill({body:sdk,headers:{
    'content-type':'application/javascript','access-control-allow-origin':'*'
  }}));
  await ctx.route('https://cdnjs.cloudflare.com/**',route=>route.abort());
  await ctx.route('https://fonts.googleapis.com/**',route=>route.abort());
  await ctx.route('https://script.google.com/**',route=>{
    const request = route.request();
    if (request.method() === 'POST') {
      const values = new URLSearchParams(request.postData());
      (values.get('table')==='visitors'?visits:surveys).push(values);
      return route.fulfill({body:'ok'});
    }
    const params = new URL(request.url()).searchParams;
    assert.equal(params.get('action'),'status');
    assert.equal(params.get('request_id'),surveys.at(-1).get('request_id'));
    return route.fulfill({contentType:'application/javascript',body:
      `let blocked = false; try { void parent.sessionStorage; } catch { blocked = true; } ${params.get('callback')}({saved:blocked});`});
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  page.setDefaultNavigationTimeout(25000);
  page.on('pageerror',error=>errors.push(error.message));
  return page;
}

async function run(browser,base) {
  const operator = await context(browser,base);
  await operator.goto(base+'/operator.html',{waitUntil:'domcontentloaded'});
  const operatorAuth = operator.locator('#operator-auth-form');
  await operatorAuth.locator('[name=email]').fill('operator@example.test');
  await operatorAuth.locator('[name=password]').fill('fixture-password');
  await operatorAuth.getByRole('button',{name:'이메일 회원가입'}).click();
  await operator.getByText(/가입 확인 메일을 확인해 주세요/).waitFor();
  assert.equal(signup.email,'operator@example.test');
  await operatorAuth.locator('[name=password]').fill('fixture-password');
  await operatorAuth.getByRole('button',{name:'로그인',exact:true}).click();
  const edit = operator.locator('#academy-edit-form');
  await edit.locator('#academy-name').fill('검증 학원');
  await edit.locator('#academy-province').selectOption('서울특별시');
  await edit.locator('#academy-district').selectOption('1');
  await edit.locator('#academy-address').fill('검증 주소');
  await edit.locator('#academy-intro').fill('검증 소개');
  await edit.locator('[data-field=subject]').selectOption('수학');
  await edit.locator('[data-field=fee]').fill('255000');
  await edit.locator('[data-field=method]').fill('문제 풀이');
  await edit.getByRole('button',{name:'요일·시간 추가'}).click();
  await edit.getByRole('combobox',{name:'수업 요일'}).selectOption('1');
  await edit.getByLabel('시작 시간').fill('18:00');
  await edit.getByLabel('종료 시간').fill('19:30');
  await edit.locator('.operator-grade-group input').nth(1).check();
  await edit.locator('.media-slot input').first().setInputFiles({name:'class.png',mimeType:'image/png',buffer:Buffer.from('fixture')});
  await edit.locator('.media-slot input').nth(1).setInputFiles({name:'gallery.png',mimeType:'image/png',buffer:Buffer.from('gallery')});
  await edit.locator('.media-slot input').nth(2).setInputFiles({name:'old.png',mimeType:'image/png',buffer:Buffer.from('old')});
  assert.match(await edit.locator('.media-slot img').first().getAttribute('src'),/^blob:/);
  await edit.getByRole('button',{name:'상세 화면 미리보기'}).click();
  assert.equal(await operator.locator('#preview-name').textContent(),'검증 학원');
  await operator.locator('#preview-programs').getByText('수업 시간 · 월 18:00–19:30').waitFor();
  await operator.locator('#academy-preview').getByRole('button',{name:'닫기'}).click();
  await edit.locator('#proof-skip').check();
  await edit.getByRole('button',{name:'학원 정보 저장'}).click();
  await operator.locator('#academy-save-status.success').waitFor();
  assert.equal(verification.submission_mode,'test_skipped');
  assert(media.has('academy-images/'+academyId+'/cover'));
  await operator.reload({waitUntil:'domcontentloaded'});
  await operator.getByRole('button',{name:/검증 학원 · 공개 승인 대기/}).click();
  await edit.locator('.media-slot').nth(2).getByRole('button',{name:'사진 삭제'}).click();
  await edit.locator('.media-slot input').first().setInputFiles({name:'replacement.png',mimeType:'image/png',buffer:Buffer.from('replacement')});
  await edit.locator('#proof-type').selectOption('registration');
  await edit.locator('#proof-file').setInputFiles({name:'proof.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4')});
  await edit.getByRole('button',{name:'학원 정보 저장'}).click();
  await operator.locator('#academy-save-status.success').waitFor();
  assert.equal(verification.submission_mode,'document');
  assert(media.has('academy-proofs/'+academyId+'/proof'));
  assert(!media.has('academy-images/'+academyId+'/gallery-2'));
  assert(media.get('academy-images/'+academyId+'/cover').includes(Buffer.from('replacement')));
  academy.is_published=true;

  const student = await context(browser,base);
  await student.goto(base+'/',{waitUntil:'domcontentloaded'});
  await student.getByRole('link',{name:'자세히 보기 →'}).click();
  await student.locator('#detail-content').waitFor();
  assert.match(await student.locator('#detail-fee').textContent(),/255,000원/);
  await student.locator('#detail-image[alt="학원 대표 사진"]').waitFor();
  await student.locator('#detail-gallery img').waitFor();
  const galleryImage = await student.locator('#detail-gallery img').boundingBox();
  assert(galleryImage.width<130);
  await student.locator('#detail-features').getByText('수업 시간 · 월 18:00–19:30').waitFor();
  await student.getByRole('button',{name:'상담 신청하기'}).click();
  assert.match(student.url(),/member\.html\?academy=/);
  const signupForm = student.locator('#member-signup');
  await signupForm.locator('[name=fullName]').fill('테스트 학부모');
  await signupForm.locator('[name=email]').fill('student@example.test');
  await signupForm.locator('[name=phone]').fill('01012345678');
  await signupForm.locator('[name=password]').fill('fixture-password');
  await signupForm.locator('[name=province]').selectOption('서울특별시');
  await signupForm.locator('[name=district]').selectOption('1');
  await signupForm.locator('[name=consent]').check();
  await signupForm.getByRole('button',{name:'이메일 회원가입'}).click();
  await student.getByText('가입 확인 메일의 링크를 열어 주세요.').waitFor();
  assert.equal(signup.data.account_kind,'student');
  const login = student.locator('#member-login');
  await login.locator('[name=email]').fill('student@example.test');
  await login.locator('[name=password]').fill('fixture-password');
  await login.getByRole('button',{name:'로그인',exact:true}).click();
  const form = student.locator('#consultation-form');
  await form.waitFor();
  await student.waitForFunction(() => {
    const heading = document.querySelector('#consultation-title');
    const top = heading.getBoundingClientRect().top;
    return document.activeElement === heading &&
      top >= document.querySelector('.site-header').getBoundingClientRect().bottom && top < innerHeight / 2;
  });
  await student.locator('[data-account-name]').getByText(/테\*+모님/).waitFor();
  assert.equal(await form.locator('#consult-name').inputValue(),'테스트 학부모');
  await student.getByRole('button',{name:'찜하기',exact:true}).click();
  await student.getByRole('button',{name:'찜 취소',exact:true}).waitFor();
  assert.equal(await student.locator('#detail-favorite').getAttribute('aria-pressed'),'true');
  assert.equal(await student.locator('#detail-favorite span').textContent(),'♥');
  await student.locator('#review-rating').selectOption('5');
  await student.locator('#review-body').fill('테스트 학원의 수업 환경을 확인했습니다.');
  await student.getByRole('button',{name:'리뷰 저장'}).click();
  await student.locator('#detail-rating').getByText('★ 5.0 · 리뷰 1개').waitFor();
  await form.locator('#consult-class').fill('수학');
  await form.locator('#consult-grade').selectOption('중등');
  await form.locator('#consult-time').fill('평일 18시');
  await form.locator('#consult-message').fill('수업에 대해 문의합니다.');
  await form.locator('[name=consent]').check();
  await form.getByRole('button',{name:'상담 신청',exact:true}).click();
  await student.getByText(/상담이 접수되었습니다/).waitFor();
  await student.getByRole('button',{name:'등록하기',exact:true}).click();
  await form.locator('#consult-class').fill('수학');
  await form.locator('#consult-grade').selectOption('중등');
  await form.locator('#consult-time').fill('저녁 6시');
  await form.locator('#consult-message').fill('수강 등록 요청입니다.');
  await form.locator('[name=consent]').check();
  await form.getByRole('button',{name:'등록 요청 보내기'}).click();
  await student.getByText(/수강 등록 요청을 보냈습니다/).waitFor();
  await student.getByRole('link',{name:/마이페이지/}).click();
  await student.locator('#member-consultations').getByText('검증 학원 · 접수',{exact:true}).waitFor();
  await student.locator('#member-favorites').getByRole('link',{name:'검증 학원 상세 정보'}).waitFor();
  await student.locator('#member-favorites img[alt="검증 학원 대표 사진"]').waitFor();
  await student.locator('#member-favorites').getByRole('button',{name:'찜 취소'}).click();
  await student.getByText('찜한 학원이 없습니다.').waitFor();
  const memberProfile = student.locator('#member-profile');
  await memberProfile.locator('[name=province]').selectOption('인천광역시');
  await memberProfile.locator('[name=district]').selectOption('2');
  await memberProfile.getByRole('button',{name:'내 정보 저장'}).click();
  await student.getByText('내 정보를 저장했습니다.').waitFor();
  assert.equal(profile.region_id,2);
  const memberEmail = student.locator('#member-email');
  await memberEmail.locator('[name=email]').fill('changed@example.test');
  await memberEmail.getByRole('button',{name:'이메일 변경 요청'}).click();
  await student.getByText(/변경 요청을 보냈습니다/).waitFor();
  assert.equal(emailChange,'changed@example.test');

  await operator.reload({waitUntil:'domcontentloaded'});
  await operator.locator('#operator-request-count').getByText('2').waitFor();
  await operator.locator('#show-requests').click();
  await operator.locator('#operator-consultations').getByRole('heading',{name:/수강 등록 요청/}).waitFor();
  const consultationCard = operator.locator('#operator-consultations article').filter({hasText:'수업에 대해 문의합니다.'});
  await consultationCard.locator('textarea').fill('오후 6시에 연락드리겠습니다.');
  await consultationCard.getByRole('button',{name:'수락 및 답장 보내기'}).click();
  await operator.locator('#operator-consultations').getByText('검증 학원 · 수락',{exact:true}).waitFor();
  await student.reload({waitUntil:'domcontentloaded'});
  await student.locator('#member-consultations').getByText('오후 6시에 연락드리겠습니다.').waitFor();
  await student.locator('#member-reply-count').getByText('1').waitFor();
  await student.getByRole('button',{name:'새 답장 1건 읽음 처리'}).click();
  await student.locator('#member-reply-count').waitFor({state:'hidden'});
  await consultationCard.locator('textarea').fill('상담을 완료했습니다.');
  await consultationCard.getByRole('button',{name:'완료 및 답장 보내기'}).click();
  await consultationCard.waitFor({state:'detached'});
  const enrollmentCard = operator.locator('#operator-consultations article').filter({hasText:'수강 등록 요청입니다.'});
  await enrollmentCard.locator('textarea').fill('해당 시간의 반이 마감되었습니다.');
  await enrollmentCard.getByRole('button',{name:'거절 및 답장 보내기'}).click();
  await enrollmentCard.waitFor({state:'detached'});
  await operator.locator('#operator-request-filters').getByRole('button',{name:'취소·거절'}).click();
  await operator.locator('#operator-consultations').getByText('해당 시간의 반이 마감되었습니다.').waitFor();
  await student.locator('#member-request-filters').getByRole('button',{name:'완료',exact:true}).click();
  await student.locator('#member-consultations').getByText('상담을 완료했습니다.').waitFor();
  await student.locator('#member-request-filters').getByRole('button',{name:'취소·거절'}).click();
  await student.locator('#member-consultations').getByRole('heading',{name:/검증 학원 · 거절/}).waitFor();
  await student.goto(base+'/',{waitUntil:'domcontentloaded'});
  await student.getByText('조건에 맞는 공개 학원이 없어요.',{exact:false}).waitFor();
  assert.equal(await student.locator('#district').inputValue(),'2');
  await student.locator('#province').selectOption('');
  await student.getByRole('button',{name:'학원 검색'}).click();
  await student.getByRole('link',{name:'자세히 보기 →'}).waitFor();
  await student.locator('#search-sort').selectOption('schedule');
  await student.locator('#search-day').selectOption('1');
  await student.getByText('이른 수업 · 월 18:00–19:30').waitFor();
  assert.equal(lastSearch.p_sort,'schedule');
  assert.equal(lastSearch.p_day,1);
  extraAcademies = 12;
  await student.getByRole('button',{name:'학원 검색'}).click();
  await student.locator('#catalog-next').waitFor();
  async function assertCatalogHeading() {
    await student.waitForFunction(() => {
      const title = document.querySelector('#catalog-heading');
      const top = title.getBoundingClientRect().top;
      return document.activeElement === title &&
        top >= document.querySelector('.site-header').getBoundingClientRect().bottom && top < innerHeight / 2;
    });
  }
  await student.locator('#catalog-next').click();
  await student.getByText('추가 학원 12',{exact:true}).waitFor();
  await assertCatalogHeading();
  assert.equal(await student.locator('#academy-grid article').count(),1);
  await student.locator('#catalog-previous').click();
  await student.getByText('검증 학원',{exact:true}).waitFor();
  await assertCatalogHeading();
  assert.equal(await student.locator('#academy-grid article').count(),12);
  extraAcademies = 0;
  await student.locator('.academy-rating').getByText('★ 5.0 · 리뷰 1개').waitFor();
  assert(await student.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await student.locator('.intent-option').first().click();
  await student.getByRole('button',{name:/의견 제출하기/}).click();
  await student.getByText('설문이 저장되었습니다. 참여해주셔서 감사합니다!').waitFor();
  assert.equal(surveys.length,1);
  assert.equal(visits.length,1);
  await operator.getByRole('button',{name:'학원 관리',exact:true}).click();
  await operator.getByRole('button',{name:/검증 학원 · 공개/}).click();
  operator.once('dialog',dialog=>dialog.accept());
  await operator.getByRole('button',{name:'학원 비공개',exact:true}).click();
  await operator.getByText('학원을 비공개로 전환했습니다.').waitFor();
  await operator.getByRole('button',{name:'다시 승인 요청'}).click();
  await operator.getByText('다시 승인 요청을 보냈습니다.').waitFor();
  const admin = await context(browser,base);
  await admin.goto(base+'/admin.html',{waitUntil:'domcontentloaded'});
  await admin.locator('#admin-login [name=email]').fill('admin@example.test');
  await admin.locator('#admin-login [name=password]').fill('fixture-pass');
  await admin.getByRole('button',{name:'로그인',exact:true}).click();
  await admin.getByText('검증 학원 · 승인 대기',{exact:true}).click();
  const proofDownload = admin.waitForEvent('download',{timeout:12000});
  await admin.getByRole('button',{name:'제출 서류 내려받기'}).click();
  assert.equal((await proofDownload).suggestedFilename(),'academy-proof.pdf');
  await admin.locator('#admin-academies textarea').fill('주소를 확인해 주세요.');
  await admin.getByRole('button',{name:'반려',exact:true}).last().click();
  await admin.getByText('검증 학원 · 반려 상태로 변경했습니다.').waitFor();
  await admin.locator('#admin-filters').getByRole('button',{name:'반려',exact:true}).click();
  await admin.getByText('검증 학원 · 반려',{exact:true}).click();
  await admin.getByRole('button',{name:'승인 및 공개'}).click();
  await admin.getByText('검증 학원 · 공개 상태로 변경했습니다.').waitFor();
  await admin.locator('#admin-filters').getByRole('button',{name:'공개',exact:true}).click();
  await admin.getByText('검증 학원 · 공개',{exact:true}).click();
  await admin.getByRole('button',{name:'비공개 전환'}).click();
  await admin.getByText('검증 학원 · 비공개 상태로 변경했습니다.').waitFor();
  const recovery = await context(browser,base);
  await recovery.goto(base+'/reset-password.html',{waitUntil:'domcontentloaded'});
  await recovery.getByLabel('가입한 이메일').fill('student@example.test');
  await recovery.getByRole('button',{name:'재설정 메일 보내기'}).click();
  await recovery.getByText(/등록된 이메일이면 재설정 링크가 전송됩니다/).waitFor();
  assert.deepEqual(recoveryEmail,{email:'student@example.test',redirect:base+'/reset-password.html'});
  const { access_token,refresh_token } = makeToken(users['student@example.test']);
  const recoveryLink = await context(browser,base);
  await recoveryLink.goto(base+'/reset-password.html#'+new URLSearchParams({access_token,refresh_token,
    expires_in:'3600',token_type:'bearer',type:'recovery'}), {waitUntil:'domcontentloaded'});
  await recoveryLink.getByLabel('새 비밀번호 (8자 이상)').fill('new-fixture-password');
  await recoveryLink.getByLabel('새 비밀번호 확인').fill('new-fixture-password');
  await recoveryLink.getByRole('button',{name:'새 비밀번호 저장'}).click();
  await recoveryLink.getByText(/비밀번호를 변경했습니다/).waitFor();
  assert.equal(passwordChange,'new-fixture-password');
  assert.deepEqual(errors,[]);
  console.log('Edge mobile + mock Supabase/Apps Script passed — request title placement, replies and unread badges, schedule search, password recovery, admin and survey regression.');
}

(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser = await chromium.launch({channel:'msedge',headless:true,args:['--no-proxy-server']});
  try { await run(browser,'http://127.0.0.1:'+server.address().port); }
  finally { await browser.close(); }
})().catch(error=>{console.error(error,errors);process.exitCode=1;}).finally(()=>server.close());
