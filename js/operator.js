import { createAcademyClient, getOperatorAcademies, GRADES, saveAcademy, SUBJECTS } from './academy-api.js';
import { initMediaEditor } from './academy-media.js';
import { bindRequestFilters, listConsultations, loadAccount, refreshRequestBadge, renderConsultation } from './member-api.js';
import { bindRegions, loadRegions } from './regions.js';
import { loadReviewSummaries, ratingLabel } from './reviews.js';
import { initScheduleEditor, programSchedule, readScheduleSlots } from './schedules.js';

const status = document.querySelector('#operator-status');
const authPanel = document.querySelector('#operator-auth');
const authForm = document.querySelector('#operator-auth-form');
const authButtons = authForm.querySelectorAll('button');
const dashboard = document.querySelector('#operator-dashboard');
const accountPanel = document.querySelector('#operator-account');
const identity = document.querySelector('#operator-identity');
const signout = document.querySelector('#operator-signout');
const list = document.querySelector('#operator-academies');
const listStatus = document.querySelector('#operator-list-status');
const editTitle = document.querySelector('#academy-edit-title');
const editForm = document.querySelector('#academy-edit-form');
const saveStatus = document.querySelector('#academy-save-status');
const programTemplate = document.querySelector('#program-template');
const programList = document.querySelector('#academy-programs');
const addProgramButton = document.querySelector('#add-program');
const newAcademyButton = document.querySelector('#new-academy');
const maxPrograms = 10;

let editingId = null;
let regionPicker;

function message(element, text, state = '') {
  element.textContent = text;
  element.classList.toggle('error', state === 'error');
  element.classList.toggle('success', state === 'success');
}

function updateProgramButtons() {
  const programs = [...programList.children];
  addProgramButton.disabled = programs.length >= maxPrograms;
  for (const [index, program] of programs.entries()) {
    program.querySelector('legend').textContent = `수업 ${index + 1}`;
    program.querySelector('.remove-program').hidden = programs.length === 1;
  }
}

function appendProgram(program = {}) {
  const fieldset = programTemplate.content.firstElementChild.cloneNode(true);
  const subject = fieldset.querySelector('[data-field="subject"]');
  for (const value of SUBJECTS) subject.add(new Option(value, value));
  subject.value = program.subject ?? '';
  fieldset.querySelector('[data-field="fee"]').value = program.monthly_fee ?? '';
  fieldset.querySelector('[data-field="method"]').value = program.teaching_method ?? '';
  fieldset.querySelector('[data-field="schedule"]').value = program.schedule ?? '';
  fieldset.querySelector('.legacy-schedule').hidden = !program.schedule;
  initScheduleEditor(fieldset,program.schedule_slots);
  fieldset.querySelector('[data-field="instructors"]').value = program.instructors ?? '';
  const grades = fieldset.querySelector('.operator-grade-group');
  for (const value of GRADES) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = value;
    input.checked = program.grade_groups?.includes(value) ?? false;
    label.append(input, value);
    grades.append(label);
  }
  fieldset.querySelector('.remove-program').addEventListener('click', () => {
    if (programList.children.length <= 1) return;
    fieldset.remove();
    updateProgramButtons();
  });
  programList.append(fieldset);
  updateProgramButtons();
}

function openEditor(academy = null) {
  editingId = academy?.id ?? null;
  editTitle.textContent = academy ? '학원 정보 수정' : '새 학원 등록';
  editForm.elements.academyName.value = academy?.name ?? '';
  editForm.elements.address.value = academy?.address ?? '';
  regionPicker.set(academy?.region_id);
  editForm.elements.description.value = academy?.description ?? '';
  message(saveStatus, '');
  programList.replaceChildren();
  const programs = academy?.academy_programs;
  for (const program of programs?.length ? programs : [{}]) appendProgram(program);
}

function readEditor() {
  const { academyName, address, district, description } = editForm.elements;
  const academy = {
    id: editingId,
    name: academyName.value.trim(),
    address: address.value.trim(),
    regionId: Number(district.value),
    description: description.value.trim(),
    programs: []
  };
  if (!academy.name || !academy.address || !academy.description) {
    throw new Error('학원명, 주소, 소개를 입력해 주세요.');
  }
  for (const [index, fieldset] of [...programList.children].entries()) {
    const teachingMethod = fieldset.querySelector('[data-field="method"]').value.trim();
    const grades = [...fieldset.querySelectorAll('input[type="checkbox"]:checked')].map(input => input.value);
    if (!grades.length || !teachingMethod) {
      throw new Error(`수업 ${index + 1}의 대상 학년과 수업 방식을 입력해 주세요.`);
    }
    academy.programs.push({
      subject: fieldset.querySelector('[data-field="subject"]').value,
      grade_groups: grades,
      monthly_fee: fieldset.querySelector('[data-field="fee"]').valueAsNumber,
      teaching_method: teachingMethod,
      schedule: fieldset.querySelector('[data-field="schedule"]').value.trim(),
      schedule_slots: readScheduleSlots(fieldset),
      instructors: fieldset.querySelector('[data-field="instructors"]').value.trim()
    });
  }
  return academy;
}

function authError(error) {
  const messages = {
    invalid_credentials: '이메일과 비밀번호를 확인해 주세요.',
    email_not_confirmed: '이메일의 확인 링크를 먼저 열어 주세요.',
    user_already_exists: '이미 등록된 이메일입니다. 로그인해 주세요.',
    over_email_send_rate_limit: '이메일을 다시 보내려면 잠시 기다려 주세요.',
    email_address_not_authorized: '이 주소로 확인 메일을 보낼 수 없습니다. Supabase 발신 설정을 확인해 주세요.',
    weak_password: '비밀번호가 Supabase의 보안 조건을 충족하지 않습니다.'
  };
  return messages[error.code] || '인증 요청을 완료하지 못했습니다. 잠시 후 다시 시도해 주세요.';
}

async function start() {
  let client;
  try {
    client = await createAcademyClient({ operator: true });
    regionPicker = bindRegions(editForm.elements.province, editForm.elements.district, await loadRegions(client));
  } catch (error) {
    message(status, error.message, 'error');
    return;
  }

  let currentOperatorId;
  let requestId = 0;
  let saving = false;
  let authRequest = 0;
  let consultationRequest = 0;
  const media = initMediaEditor(client);
  const consultationList = document.querySelector('#operator-consultations');
  const proofStatus = document.querySelector('#proof-status');
  const unpublish = document.querySelector('#unpublish-academy');
  const resubmit = document.querySelector('#resubmit-academy');
  const moderationStatus = document.querySelector('#academy-moderation-status');
  const academyTab = document.querySelector('#show-academies');
  const requestTab = document.querySelector('#show-requests');
  const requestCount = document.querySelector('#operator-request-count');
  const academyPanel = document.querySelector('#operator-academy-panel');
  const requestPanel = document.querySelector('#operator-request-panel');
  const preview = document.querySelector('#academy-preview');
  const feeFormat = new Intl.NumberFormat('ko-KR');
  const requestFilter = bindRequestFilters(document.querySelector('#operator-request-filters'), () => void refreshConsultations());
  const refreshBadge = () => {
    if (currentOperatorId) void refreshRequestBadge(client,requestCount,'pending_requests');
  };
  window.addEventListener('focus',refreshBadge);

  function showPanel(requests) {
    academyPanel.hidden = requests;
    requestPanel.hidden = !requests;
    academyTab.setAttribute('aria-pressed', String(!requests));
    requestTab.setAttribute('aria-pressed', String(requests));
    if (requests && currentOperatorId) void refreshConsultations();
  }

  academyTab.onclick = () => showPanel(false);
  requestTab.onclick = () => showPanel(true);

  document.querySelector('#preview-academy').onclick = () => {
    const { academyName, address, description } = editForm.elements;
    const [cover, ...images] = media.previewImages();
    const coverElement = document.querySelector('#preview-cover');
    coverElement.src = cover || 'img/class-1.svg';
    const gallery = document.querySelector('#preview-gallery');
    gallery.replaceChildren(...images.filter(Boolean).map((url, index) => {
      const image = document.createElement('img');
      image.src = url;
      image.alt = `추가 사진 ${index + 1}`;
      return image;
    }));
    document.querySelector('#preview-name').textContent = academyName.value.trim() || '학원명';
    document.querySelector('#preview-address').textContent = address.value.trim() || '주소 입력 전';
    document.querySelector('#preview-description').textContent = description.value.trim() || '학원 소개 입력 전';
    const programs = [...programList.children].map(field => ({
      subject: field.querySelector('[data-field="subject"]').value,
      fee: field.querySelector('[data-field="fee"]').valueAsNumber,
      grades: [...field.querySelectorAll('input[type="checkbox"]:checked')].map(input => input.value),
      method: field.querySelector('[data-field="method"]').value.trim(),
      schedule: field.querySelector('[data-field="schedule"]').value.trim(),
      schedule_slots: (() => { try { return readScheduleSlots(field); } catch { return []; } })(),
      instructors: field.querySelector('[data-field="instructors"]').value.trim()
    })).filter(program => program.subject);
    const fees = programs.map(program => program.fee).filter(Number.isFinite);
    const min = Math.min(...fees);
    document.querySelector('#preview-fee').textContent = fees.length
      ? `월 ${feeFormat.format(min)}원${fees.some(fee => fee !== min) ? '~' : ''}` : '수강료 입력 전';
    document.querySelector('#preview-programs').replaceChildren(...programs.map(program => {
      const item = document.createElement('li');
      const title = document.createElement('strong');
      title.textContent = [program.subject, program.grades.join(' / '),
        Number.isFinite(program.fee) ? `월 ${feeFormat.format(program.fee)}원` : ''].filter(Boolean).join(' · ');
      item.append(title);
      for (const [label, value] of [['수업 방식', program.method], ['수업 시간', programSchedule(program)], ['강사진', program.instructors]]) {
        if (!value) continue;
        const line = document.createElement('div');
        line.textContent = `${label} · ${value}`;
        item.append(line);
      }
      return item;
    }));
    const rating = document.querySelector('#preview-rating');
    rating.textContent = '리뷰 0개';
    const id = editingId;
    if (id) void loadReviewSummaries(client, [id]).then(summaries => {
      if (preview.open && editingId === id) rating.textContent = ratingLabel(summaries.get(id));
    }).catch(() => { if (preview.open && editingId === id) rating.textContent = '별점 확인 불가'; });
    preview.showModal();
  };

  unpublish.onclick = async () => {
    const id = editingId;
    if (!id || saving || !window.confirm('이 학원을 비공개로 전환할까요? 다시 공개하려면 승인이 필요합니다.')) return;
    saving = true;
    unpublish.disabled = true;
    try {
      const { error } = await client.rpc('unpublish_academy', { p_id: id });
      if (error) throw error;
      const saved = await refreshList(id);
      if (editingId !== id) return;
      paintModeration(saved || { is_published: false, moderation: { state: 'hidden' } });
      message(saveStatus, saved ? '학원을 비공개로 전환했습니다.' : '비공개로 전환했습니다. 목록을 다시 불러와 주세요.', 'success');
    } catch {
      message(saveStatus, '학원을 비공개로 전환하지 못했습니다. 다시 시도해 주세요.', 'error');
    } finally {
      saving = false;
      unpublish.disabled = false;
    }
  };

  resubmit.onclick = async () => {
    const id = editingId;
    if (!id || saving) return;
    saving = true;
    resubmit.disabled = true;
    try {
      const { error } = await client.rpc('request_academy_review', { p_id: id });
      if (error) throw error;
      const saved = await refreshList(id);
      if (editingId !== id) return;
      paintModeration(saved);
      message(saveStatus, '다시 승인 요청을 보냈습니다.', 'success');
    } catch {
      message(saveStatus, '승인 요청을 보내지 못했습니다. 다시 시도해 주세요.', 'error');
    } finally {
      resubmit.disabled = false;
      saving = false;
    }
  };

  function paintModeration(academy) {
    unpublish.hidden = !academy?.is_published;
    const state = academy?.moderation?.state;
    resubmit.hidden = !academy || academy.is_published || !['hidden','rejected'].includes(state);
    moderationStatus.textContent = !academy?.is_published && state === 'rejected' && academy.moderation.note ? `반려 사유 · ${academy.moderation.note}` : '';
  }

  function edit(academy) {
    openEditor(academy);
    paintModeration(academy);
    void media.load(academy?.id).catch(() => { proofStatus.textContent = '파일 정보를 불러오지 못했습니다.'; });
  }

  async function refreshConsultations() {
    refreshBadge();
    const operator = currentOperatorId;
    const request = ++consultationRequest;
    consultationList.textContent = '요청을 불러오고 있습니다.';
    const { data, error } = await listConsultations(client, requestFilter.group);
    if (operator !== currentOperatorId || request !== consultationRequest) return;
    if (error) { consultationList.textContent = '상담을 불러오지 못했습니다.'; return; }
    consultationList.replaceChildren();
    if (!data.length) consultationList.textContent = '이 상태에 해당하는 요청이 없습니다.';
    for (const item of data) {
      const next = { received: [['confirmed','수락'],['cancelled','거절']], confirmed: [['completed','완료'],['cancelled','취소']] }[item.status];
      if (!next) { consultationList.append(renderConsultation(item)); continue; }
      const form = document.createElement('form');
      form.className = 'request-reply-form';
      const label = document.createElement('label');
      label.className = 'field operator-field-label';
      const reply = document.createElement('textarea');
      reply.rows = 2;
      reply.maxLength = 1000;
      reply.minLength = 2;
      reply.required = true;
      reply.placeholder = item.status === 'received' ? '예: 오후 6시에 연락드리겠습니다.' : '학생·학부모에게 전달할 내용을 입력하세요.';
      label.append('답장', reply);
      const feedback = document.createElement('p');
      feedback.className = 'form-status';
      feedback.setAttribute('role','status');
      const actions = document.createElement('div');
      actions.className = 'operator-actions mt-2';
      for (const [state, text] of next) {
        const button = document.createElement('button');
        button.type = 'submit';
        button.value = state;
        button.className = 'btn-outline-soft';
        button.textContent = `${text} 및 답장 보내기`;
        actions.append(button);
      }
      form.onsubmit = async event => {
        event.preventDefault();
        const nextStatus = event.submitter?.value;
        const replyText = reply.value.trim();
        if (!nextStatus || replyText.length < 2) {
          feedback.textContent = '답장을 두 글자 이상 입력해 주세요.';
          return;
        }
        for (const control of actions.children) control.disabled = true;
        reply.disabled = true;
        const { error: updateError } = await client.rpc('reply_to_academy_request', {
          p_id: item.id, p_status: nextStatus, p_reply: replyText
        });
        if (updateError) {
          feedback.textContent = ({
            PGRST202: 'Supabase 답장 기능을 찾지 못했습니다. 최신 SQL을 적용한 뒤 다시 시도해 주세요.',
            PT409: '이미 상태가 바뀌었습니다. 위 상태 탭을 다시 눌러 최신 상태를 확인해 주세요.',
            '42501': '이 요청의 처리 권한이 없거나 조회 기간이 만료되었습니다.',
            '22023': '답장을 2~1,000자로 입력해 주세요.'
          })[updateError.code] || '답장을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.';
          for (const control of actions.children) control.disabled = false;
          reply.disabled = false;
          return;
        }
        await refreshConsultations();
      };
      form.append(label,actions,feedback);
      consultationList.append(renderConsultation(item, form));
    }
  }

  async function refreshList(selectedId) {
    const request = ++requestId;
    listStatus.textContent = '내 학원을 불러오고 있습니다.';
    try {
      const [{ data, error }, { data: moderation }] = await Promise.all([
        getOperatorAcademies(client, currentOperatorId),
        client.from('academy_moderation').select('academy_id,state,note')
      ]);
      if (request !== requestId) return null;
      if (error) throw error;
      list.replaceChildren();
      listStatus.textContent = data.length ? '' : '등록한 학원이 없습니다.';
      for (const academy of data) {
        academy.moderation = moderation?.find(item => item.academy_id === academy.id);
        const item = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn-outline-soft';
        const visibility = { rejected: '반려', hidden: '비공개' }[academy.moderation?.state];
        button.textContent = `${academy.name} · ${academy.is_published ? '공개' : visibility || '공개 승인 대기'}`;
        button.addEventListener('click', () => {
          if (saving) return;
          edit(academy);
          editTitle.scrollIntoView({ block: 'nearest' });
        });
        item.append(button);
        list.append(item);
      }
      return data.find(academy => academy.id === selectedId) ?? null;
    } catch (error) {
      if (request === requestId) {
        console.warn('운영자 학원 조회 실패', error);
        listStatus.textContent = '내 학원을 불러오지 못했습니다. 새로고침해 주세요.';
      }
      return null;
    }
  }

  async function showSession() {
    const request = ++authRequest;
    const account = await loadAccount(client);
    if (request !== authRequest) return;
    const userId = account?.role === 'operator' ? account.user.id : null;
    if (currentOperatorId === userId && accountPanel.hidden === !account) return;
    currentOperatorId = userId;
    requestId++;
    authPanel.hidden = Boolean(account);
    accountPanel.hidden = !account;
    dashboard.hidden = !userId;
    authForm.elements.password.value = '';
    list.replaceChildren();
    listStatus.textContent = '';
    consultationList.replaceChildren();
    requestFilter.reset();
    requestCount.hidden = true;
    identity.textContent = account?.user.email ?? '';
    edit();
    showPanel(false);
    message(status, userId ? '로그인되었습니다.' : account ? '운영자 계정을 사용하려면 현재 계정에서 로그아웃하세요.' : '이메일로 로그인하거나 운영자 계정을 만드세요.');
    if (userId) {
      refreshBadge();
      void refreshList();
    }
  }

  client.auth.onAuthStateChange(event => {
    // Run database requests after Supabase releases the auth callback lock.
    if (event !== 'TOKEN_REFRESHED') setTimeout(() => {
      void showSession().catch(() => message(status, '계정 정보를 확인하지 못했습니다. 새로고침해 주세요.', 'error'));
    }, 0);
  });

  authForm.addEventListener('submit', async event => {
    event.preventDefault();
    const email = authForm.elements.email.value.trim();
    const password = authForm.elements.password.value;
    const signup = event.submitter?.value === 'signup';
    if (signup && password.length < 8) {
      message(status, '가입 비밀번호는 8자 이상이어야 합니다.', 'error');
      return;
    }

    for (const button of authButtons) button.disabled = true;
    message(status, signup ? '가입 요청을 보내고 있습니다.' : '로그인하고 있습니다.');
    try {
      const redirect = new URL('../operator.html', import.meta.url).href;
      const { data, error } = signup
        ? await client.auth.signUp({ email, password, options: { emailRedirectTo: redirect } })
        : await client.auth.signInWithPassword({ email, password });
      if (error) throw error;
      if (data.session) await showSession();
      else {
        authForm.elements.password.value = '';
        message(status, '가입 확인 메일을 확인해 주세요. 메일의 링크를 열면 로그인할 수 있습니다.', 'success');
      }
    } catch (error) {
      message(status, authError(error), 'error');
    } finally {
      for (const button of authButtons) button.disabled = false;
    }
  });

  signout.addEventListener('click', async () => {
    signout.disabled = true;
    try {
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error) throw error;
      await showSession();
      message(status, '로그아웃되었습니다.');
    } catch (error) {
      message(status, authError(error), 'error');
    } finally {
      signout.disabled = false;
    }
  });

  newAcademyButton.addEventListener('click', () => edit());
  addProgramButton.addEventListener('click', () => appendProgram());
  editForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (!currentOperatorId || saving || !editForm.reportValidity()) return;
    let academy, attachments;
    try {
      academy = readEditor();
      attachments = media.read(!editingId);
    } catch (error) {
      message(saveStatus, error.message, 'error');
      return;
    }

    const operatorId = currentOperatorId;
    saving = true;
    for (const field of editForm.elements) field.disabled = true;
    newAcademyButton.disabled = true;
    message(saveStatus, '학원과 수업 정보를 저장하고 있습니다.');
    try {
      const { data: id, error } = await saveAcademy(client, academy);
      if (error) throw error;
      if (currentOperatorId !== operatorId) return;
      editingId = id;
      editTitle.textContent = '학원 정보 수정';
      try {
        await media.save(id, attachments);
      } catch (attachmentError) {
        console.warn('학원 파일 저장 실패', attachmentError);
        await refreshList(id);
        message(saveStatus, '학원 정보는 저장했습니다. 일부 파일 또는 증빙 제출을 완료하지 못했습니다. 다시 저장해 주세요.', 'error');
        return;
      }
      const saved = await refreshList(id);
      if (currentOperatorId !== operatorId) return;
      await media.load(id).catch(() => { proofStatus.textContent = '파일 정보를 새로고침해 주세요.'; });
      paintModeration(saved);
      message(saveStatus, saved?.is_published ? '저장했습니다. 공개 검색에 표시됩니다.' : '저장했습니다. 공개 상태는 내 학원에서 확인할 수 있습니다.', 'success');
    } catch (error) {
      if (currentOperatorId === operatorId) {
        console.warn('학원 저장 실패', error);
        message(saveStatus, error.code === 'PGRST202' ? '요일·시간을 저장하려면 Supabase에 최신 검색 정렬 SQL을 적용해 주세요.'
          : '저장하지 못했습니다. 입력 내용과 학원 수정 권한을 확인해 주세요.', 'error');
      }
    } finally {
      saving = false;
      for (const field of editForm.elements) field.disabled = false;
      newAcademyButton.disabled = false;
      updateProgramButtons();
    }
  });
}

void start();
