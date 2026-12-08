/* 학원의민족 — Makaan 기반 수업용 프로토타입. 실제 학원 정보가 아닌 가상 예시. */
'use strict';
const $ = (s)=>document.querySelector(s);
const params = new URLSearchParams(location.search);
function getClientId() {
  try {
    let id = localStorage.getItem('dhp_demo_uid');
    if (!id) {id = (crypto.randomUUID ? crypto.randomUUID().slice(0,12) : Math.random().toString(36).slice(2,14)).toUpperCase();localStorage.setItem('dhp_demo_uid',id);}
    return id;
  } catch {return Math.random().toString(36).slice(2,14).toUpperCase();}
}
const CLIENT_ID=getClientId();
function scriptURL(){return (window.DHP_CONFIG?.APPS_SCRIPT_URL || '').trim();}
// 접속 시 방문 기록을 visitors 시트로 전송합니다 (같은 탭에서는 1회만 전송).
// 설문 제출 기능과 학원 목록/검색/상세 정보는 변경하지 않습니다.
function trackVisitor() {
  const endpoint = scriptURL();
  if (window.DHP_CONFIG?.ENABLE_VISITOR_LOG === false) return;
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec$/.test(endpoint)) return;

  const flag = 'hagwonminjok_visitor_logged_v3';
  try {
    if (sessionStorage.getItem(flag)) return;
    sessionStorage.setItem(flag, '1');
  } catch (error) { /* 저장소 사용 불가 시에도 전송 시도 */ }

  let referer = '';
  try { if (document.referrer) referer = new URL(document.referrer).origin; } catch (error) {}
  const data = {
    id: CLIENT_ID,
    landingUrl: location.origin + location.pathname,
    ip: '미수집',
    referer,
    utm: (params.get('utm') || 'direct').slice(0, 80),
    device: /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) ? 'mobile' : 'desktop'
  };
  const body = new URLSearchParams();
  body.set('action', 'insert');
  body.set('table', 'visitors');
  body.set('data', JSON.stringify(data));
  // 설문처럼 POST로 전송하므로 URL에 사용자 데이터를 넣지 않습니다.
  fetch(endpoint, {method: 'POST', mode: 'no-cors', body, redirect: 'follow', keepalive: true})
    .catch(error => {
      try { sessionStorage.removeItem(flag); } catch (ignored) {}
      console.warn('방문 기록 전송 실패:', error);
    });
}
// Apps Script의 POST 응답은 브라우저에서 직접 확인하기 어려워,
// 개인정보를 노출하지 않는 확인번호로 저장 여부만 따로 검사합니다.
function makeRequestId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return 'req_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 13);
}
function sendStatusQuery(requestId) {
  return new Promise((resolve, reject) => {
    const endpoint = scriptURL();
    const frame = document.createElement('iframe');
    frame.hidden = true;
    frame.title = '설문 저장 확인';
    frame.setAttribute('sandbox', 'allow-scripts');
    let completed = false;
    const timeout = setTimeout(() => finish(new Error('확인 응답 시간 초과')), 7000);
    function finish(error, value) {
      if (completed) return;
      completed = true; clearTimeout(timeout);
      window.removeEventListener('message', receive);
      frame.remove();
      error ? reject(error) : resolve(value);
    }
    function receive(event) {
      if (event.source !== frame.contentWindow || event.origin !== 'null' || event.data?.requestId !== requestId) return;
      if (event.data.failed) finish(new Error('서버 확인 요청 실패'));
      else finish(null, event.data.saved === true);
    }
    window.addEventListener('message', receive);
    frame.onload = () => frame.contentWindow.postMessage({ endpoint, requestId }, '*');
    frame.src = 'receipt-frame.html';
    document.body.appendChild(frame);
  });
}
async function submitInterest(data) {
  const endpoint = scriptURL();
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec$/.test(endpoint)) {
    throw new Error('js/config.js에 올바른 Apps Script /exec 주소를 입력해주세요.');
  }
  const requestId = makeRequestId();
  const body = new URLSearchParams();
  body.set('action', 'insert');
  body.set('table', 'tab_final');
  body.set('request_id', requestId);
  body.set('data', JSON.stringify(data));
  // 이메일은 URL에 노출하지 않기 위해 POST 본문으로 전송합니다.
  await fetch(endpoint, {method: 'POST', mode: 'no-cors', body, redirect: 'follow'});
  for (let i = 0; i < 4; i++) {
    try { if (await sendStatusQuery(requestId)) return true; } catch (e) { /* 재시도 */ }
    await new Promise(resolve => setTimeout(resolve, 650));
  }
  return false;
}
function initForm(){
 const form=$('#interest-form');if(!form)return;
 const submit=$('#interest-submit');const status=$('#form-status');
 form.addEventListener('submit',async e=>{
  e.preventDefault();const intent=form.querySelector('input[name="intent"]:checked')?.value;
  if(!intent){status.textContent='이용 의향을 선택해주세요.';return;}
  const email=$('#interest-email').value.trim();
  if(email && !$('#email-consent').checked){status.className='form-status error';status.textContent='이메일을 입력했다면 수집·이용 동의가 필요합니다. 이메일을 비워두면 익명 응답이 가능합니다.';return;}
  submit.disabled=true;submit.textContent='전송 중...';status.className='form-status';status.textContent='';
  const advice=$('#advice').value.trim();
  const data={
    id: CLIENT_ID, email, intent, advice, consent: Boolean(email),
    utm: (params.get('utm') || 'direct').slice(0, 80),
    device: /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) ? 'mobile' : 'desktop'
  };
  try {
    const saved = await submitInterest(data);
    if (saved) {
      status.textContent='설문이 저장되었습니다. 참여해주셔서 감사합니다!';
      status.className='form-status success';form.reset();
    } else {
      status.textContent='저장 여부를 확인할 수 없습니다. Apps Script 배포 버전과 tab_final 시트 열 이름을 확인해주세요.';
      status.className='form-status error';
    }
  }catch(err){status.textContent='전송 요청에 실패했습니다: '+err.message;status.className='form-status error';}
  finally {submit.disabled=false;submit.innerHTML='의견 제출하기 <i class="fas fa-arrow-right" aria-hidden="true"></i>';}
 });
 if(!scriptURL()) {status.textContent='시연 모드입니다. js/config.js에 Apps Script URL을 입력하고 서버에 doPost 함수를 배포해야 설문이 저장됩니다.';status.className='form-status error';}
}
document.addEventListener('DOMContentLoaded',()=>{initForm();trackVisitor();});
