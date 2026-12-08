import { createAcademyClient } from './academy-api.js';
import { loadAccount } from './member-api.js';
import { programSchedule } from './schedules.js';

const status = document.querySelector('#admin-status');
const panel = document.querySelector('#admin-auth');
const form = document.querySelector('#admin-login');
const signout = document.querySelector('#admin-signout');
const dashboard = document.querySelector('#admin-dashboard');
const list = document.querySelector('#admin-academies');
const more = document.querySelector('#admin-more');
const filters = document.querySelectorAll('#admin-filters [data-state]');
const labels = { pending: '승인 대기', published: '공개', rejected: '반려', hidden: '비공개' };
const documentTypes = { registration: '학원설립·운영등록증', tutoring: '교습소 신고증명서', business: '사업자등록증' };
const feeFormat = new Intl.NumberFormat('ko-KR');
const pageSize = 25;

function text(tag, value, className) {
  const element = document.createElement(tag);
  element.textContent = value;
  if (className) element.className = className;
  return element;
}

async function start() {
  const client = await createAcademyClient();
  let chosen = 'pending';
  let offset = 0;
  let request = 0;

  function card(item) {
    const wrapper = document.createElement('details');
    wrapper.className = 'detail-box admin-academy';
    const title = text('summary', `${item.name} · ${labels[item.state]}`);
    const proof = item.proof_mode === 'test_skipped' ? '테스트 목적 제출 생략'
      : item.proof_mode === 'document' ? documentTypes[item.document_type] : '제출 기록 없음';
    wrapper.append(title, text('p', `${item.region_label} · ${item.address}`),
      text('p', item.description, 'preview-copy'), text('p', `증빙 · ${proof}`));
    if (item.note) wrapper.append(text('p', `검토 의견 · ${item.note}`, 'preview-copy'));

    const programs = document.createElement('ul');
    for (const program of item.programs) {
      const fields = [program.subject, program.grade_groups.join(' / '), `월 ${feeFormat.format(program.monthly_fee)}원`,
        programSchedule(program), program.teaching_method, program.instructors].filter(Boolean);
      programs.append(text('li', fields.join(' · ')));
    }
    wrapper.append(programs);
    const feedback = text('p', '', 'form-status');
    feedback.setAttribute('role', 'status');
    if (item.has_proof) {
      const download = text('button', '제출 서류 내려받기', 'btn-outline-soft mb-3');
      download.type = 'button';
      download.onclick = async () => {
        download.disabled = true;
        const bucket = client.storage.from('academy-proofs');
        const { data: files } = await bucket.list(item.id);
        const mime = files?.find(file => file.name === 'proof')?.metadata?.mimetype;
        const extension = { 'application/pdf': '.pdf', 'image/jpeg': '.jpg', 'image/png': '.png' }[mime] ?? '';
        const { data, error } = await bucket.createSignedUrl(`${item.id}/proof`, 60, { download: `academy-proof${extension}` });
        if (error) feedback.textContent = '증빙 서류를 열 수 없습니다.';
        else location.assign(data.signedUrl);
        download.disabled = false;
      };
      wrapper.append(download);
    }
    const decision = document.createElement('form');
    const label = text('label', '검토 의견 (반려 시 필수)', 'field operator-field-label');
    const note = document.createElement('textarea');
    note.maxLength = 1000;
    note.rows = 2;
    label.append(note);
    const actions = document.createElement('div');
    actions.className = 'operator-actions';
    const choices = item.state === 'published' ? [['hidden','비공개 전환']]
      : item.state === 'pending' ? [['published','승인 및 공개'],['rejected','반려']]
      : [['pending','승인 대기로 이동'],['published','승인 및 공개']];
    for (const [value, label] of choices) {
      const button = text('button', label, value === 'published' ? 'btn-primary-soft' : 'btn-outline-soft');
      button.type = 'submit';
      button.value = value;
      actions.append(button);
    }
    decision.append(label, actions, feedback);
    decision.onsubmit = async event => {
      event.preventDefault();
      const value = event.submitter?.value;
      if (!value) return;
      if (value === 'rejected' && note.value.trim().length < 2) {
        feedback.textContent = '운영자에게 안내할 반려 사유를 입력해 주세요.';
        note.focus();
        return;
      }
      for (const button of actions.children) button.disabled = true;
      const { error } = await client.rpc('admin_decide_academy', { p_id: item.id, p_state: value, p_note: note.value.trim() });
      if (error) {
        feedback.textContent = error.code === '23514' ? '등록 수업과 증빙 제출 상태를 확인해 주세요.' : '심사 결과를 저장하지 못했습니다.';
        for (const button of actions.children) button.disabled = false;
        return;
      }
      status.textContent = `${item.name} · ${labels[value]} 상태로 변경했습니다.`;
      await load();
    };
    wrapper.append(decision);
    return wrapper;
  }

  async function load(append = false) {
    const current = ++request;
    if (!append) { offset = 0; list.textContent = '학원을 불러오고 있습니다.'; }
    more.disabled = true;
    const { data, error } = await client.rpc('list_admin_academies', { p_state: chosen, p_offset: offset });
    if (current !== request) return;
    more.disabled = false;
    if (error) { list.textContent = '관리자 학원 목록을 불러오지 못했습니다. 관리자 권한을 확인해 주세요.'; more.hidden = true; return; }
    if (!append) list.replaceChildren();
    list.append(...data.map(card));
    if (!offset && !data.length) list.textContent = '이 상태에 해당하는 학원이 없습니다.';
    offset += data.length;
    more.hidden = data.length < pageSize;
  }

  async function showAccount() {
    const account = await loadAccount(client);
    panel.hidden = Boolean(account);
    signout.hidden = !account;
    dashboard.hidden = account?.role !== 'admin';
    if (!account) { status.textContent = '관리자 계정으로 로그인하세요.'; return; }
    if (account.role !== 'admin') { status.textContent = '이 계정에는 사이트 관리자 권한이 없습니다.'; return; }
    status.textContent = '';
    await load();
  }

  form.onsubmit = async event => {
    event.preventDefault();
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      const { error } = await client.auth.signInWithPassword({
        email: form.elements.email.value.trim(), password: form.elements.password.value
      });
      if (error) { status.textContent = '이메일, 비밀번호 또는 이메일 확인 상태를 확인해 주세요.'; return; }
      form.reset();
      await showAccount();
    } finally { button.disabled = false; }
  };
  signout.onclick = async () => {
    const { error } = await client.auth.signOut({ scope: 'local' });
    if (error) { status.textContent = '로그아웃하지 못했습니다.'; return; }
    request++;
    list.replaceChildren();
    await showAccount();
  };
  for (const filter of filters) {
    filter.onclick = () => {
      chosen = filter.dataset.state;
      for (const button of filters) button.setAttribute('aria-pressed', String(filter === button));
      void load();
    };
  }
  more.onclick = () => void load(true);
  await showAccount();
}

void start().catch(() => { status.textContent = '관리자 화면에 연결하지 못했습니다. Supabase 설정을 확인해 주세요.'; });
