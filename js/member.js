import { createAcademyClient } from './academy-api.js';
import { bindFavorite, bindRequestFilters, detailActions, listConsultations, loadAccount, loadStudent, refreshRequestBadge, renderConsultation, uuid } from './member-api.js';
import { imageUrls } from './academy-media.js';
import { bindRegions, loadRegions } from './regions.js';

const status = document.querySelector('#member-status');
const auth = document.querySelector('#member-auth');
const signedIn = document.querySelector('#member-signed-in');
const dashboard = document.querySelector('#member-dashboard');
const login = document.querySelector('#member-login');
const signup = document.querySelector('#member-signup');
const profile = document.querySelector('#member-profile');
const emailForm = document.querySelector('#member-email');
const favorites = document.querySelector('#member-favorites');
const consultations = document.querySelector('#member-consultations');
const favoriteTemplate = document.querySelector('#favorite-card-template');
const replyCount = document.querySelector('#member-reply-count');

const params = new URLSearchParams(location.search);
const academyId = params.get('academy');
const hasReturn = uuid.test(academyId);
const action = detailActions.includes(params.get('action')) ? params.get('action') : 'consultation';
const redirect = new URL('../member.html', import.meta.url);
if (hasReturn) {
  redirect.searchParams.set('academy', academyId);
  redirect.searchParams.set('action', action);
}

function formAction(form, message, run) {
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      await run();
    } catch (error) {
      message.textContent = new Map([
        ['invalid_credentials', '이메일과 비밀번호를 확인해 주세요.'],
        ['email_not_confirmed', '가입 확인 메일의 링크를 먼저 열어 주세요.'],
        ['email_address_not_authorized', '확인 메일을 받을 수 있는 Supabase 팀 이메일을 사용해 주세요.'],
        ['over_email_send_rate_limit', '이메일 발송 한도에 도달했습니다. 잠시 후 다시 시도해 주세요.']
      ]).get(error.code) || error.formMessage || '처리하지 못했습니다. 입력 내용을 확인하고 다시 시도해 주세요.';
    } finally {
      button.disabled = false;
    }
  });
}

function profileValues(form) {
  const { fullName, phone, district } = form.elements;
  const values = { name: fullName.value.trim(), phone: phone.value.trim(), region_id: Number(district.value) };
  const digits = values.phone.replace(/\D/g, '');
  if (!values.name || !values.region_id || !/^[+0-9 ()-]{7,25}$/.test(values.phone) || digits.length < 7 || digits.length > 15) {
    throw { formMessage: '이름, 올바른 전화번호, 거주 지역을 입력해 주세요.' };
  }
  return values;
}

async function start() {
  const client = await createAcademyClient({ confirmEmail: true });
  const regions = await loadRegions(client);
  bindRegions(signup.elements.province, signup.elements.district, regions);
  const profileRegion = bindRegions(profile.elements.province, profile.elements.district, regions);
  let account;
  let requestNumber = 0;
  const requestFilter = bindRequestFilters(document.querySelector('#member-request-filters'), () => void loadConsultationList());
  const refreshBadge = () => {
    if (account?.role === 'student') void refreshRequestBadge(client,replyCount,'unread_replies');
  };
  window.addEventListener('focus',refreshBadge);

  async function loadFavoriteList() {
    const userId = account?.user.id;
    const { data, error } = await client.from('academy_favorites').select('academy_id,academies(name)').order('created_at', { ascending: false });
    if (userId !== account?.user.id) return;
    if (error) { favorites.textContent = '찜한 학원을 불러오지 못했습니다.'; return; }
    const urls = await imageUrls(client, data.filter(item => item.academies).map(item => `${item.academy_id}/cover`)).catch(() => new Map());
    if (userId !== account?.user.id) return;
    favorites.replaceChildren();
    if (!data.length) favorites.textContent = '찜한 학원이 없습니다.';
    const selection = new Set(data.map(item => item.academy_id));
    for (const item of data) {
      const card = favoriteTemplate.content.firstElementChild.cloneNode(true);
      const name = item.academies?.name ?? '비공개 학원';
      const cover = card.querySelector('.academy-cover-link');
      const image = cover.querySelector('img');
      const url = urls.get(`${item.academy_id}/cover`);
      image.src = url || 'img/class-1.svg';
      if (url) image.alt = `${name} 대표 사진`;
      if (item.academies) {
        cover.href = `academy.html?id=${item.academy_id}`;
        cover.setAttribute('aria-label', `${name} 상세 정보`);
      }
      card.querySelector('.academy-name').textContent = name;
      bindFavorite(card.querySelector('.heart-button'), client, account, item.academy_id, selection, selected => {
        if (selected) return;
        card.remove();
        if (!favorites.childElementCount) favorites.textContent = '찜한 학원이 없습니다.';
      });
      favorites.append(card);
    }
  }

  async function loadConsultationList() {
    const request = ++requestNumber;
    const userId = account?.user.id;
    consultations.textContent = '요청을 불러오고 있습니다.';
    const { data, error } = await listConsultations(client, requestFilter.group);
    if (request !== requestNumber || userId !== account?.user.id) return;
    if (error) { consultations.textContent = '상담 내역을 불러오지 못했습니다.'; return; }
    consultations.replaceChildren(...data.map(item => {
      const unread = (item.consultation_replies ?? []).filter(reply => reply.id && !reply.student_read_at);
      if (!unread.length) return renderConsultation(item);
      const mark = document.createElement('button');
      mark.className = 'btn-outline-soft mt-2';
      mark.type = 'button';
      mark.textContent = `새 답장 ${unread.length}건 읽음 처리`;
      mark.onclick = async () => {
        mark.disabled = true;
        const { error } = await client.rpc('mark_request_replies_read', { p_ids: unread.map(reply => reply.id) });
        if (error) {
          mark.textContent = '읽음 처리 다시 시도';
          mark.disabled = false;
          return;
        }
        refreshBadge();
        await loadConsultationList();
      };
      return renderConsultation(item, mark);
    }));
    if (!data.length) consultations.textContent = '이 상태에 해당하는 요청이 없습니다.';
  }

  async function showAccount() {
    account = await loadAccount(client);
    auth.hidden = Boolean(account);
    signedIn.hidden = !account;
    dashboard.hidden = account?.role !== 'student';
    if (!account) { status.textContent = hasReturn ? '로그인하면 이전 학원 상세로 돌아갑니다.' : '학생·학부모 계정으로 로그인하세요.'; return; }
    if (account.role !== 'student') {
      status.textContent = '학생·학부모 계정을 사용하려면 현재 계정에서 로그아웃하세요.';
      return;
    }
    if (hasReturn) {
      location.replace(`academy.html?id=${academyId}&action=${action}`);
      return;
    }
    const info = await loadStudent(client, account);
    profile.elements.fullName.value = info.name;
    profile.elements.phone.value = info.phone;
    profileRegion.set(info.region_id);
    emailForm.elements.email.value = info.email;
    status.textContent = '';
    refreshBadge();
    await Promise.all([loadFavoriteList(), loadConsultationList()]);
  }

  formAction(login, status, async () => {
    const { error } = await client.auth.signInWithPassword({
      email: login.elements.email.value.trim(), password: login.elements.password.value
    });
    if (error) throw error;
    login.reset();
    await showAccount();
  });
  formAction(signup, status, async () => {
    const values = profileValues(signup);
    const { data, error } = await client.auth.signUp({
      email: signup.elements.email.value.trim(), password: signup.elements.password.value,
      options: { emailRedirectTo: redirect.href, data: {
        account_kind: 'student', signup_name: values.name, signup_phone: values.phone,
        signup_region: values.region_id, privacy_consent: signup.elements.consent.checked
      } }
    });
    if (error) throw error;
    if (data.session) await showAccount();
    else {
      signup.elements.password.value = '';
      status.textContent = '가입 확인 메일의 링크를 열어 주세요.';
    }
  });
  formAction(profile, document.querySelector('#profile-status'), async () => {
    const { error } = await client.from('student_profiles').update(profileValues(profile)).eq('user_id', account.user.id);
    if (error) throw error;
    document.querySelector('#profile-status').textContent = '내 정보를 저장했습니다.';
  });
  formAction(emailForm, document.querySelector('#email-status'), async () => {
    const email = emailForm.elements.email.value.trim();
    if (email === account.user.email) return;
    const { error } = await client.auth.updateUser({ email }, { emailRedirectTo: redirect.href });
    if (error) throw error;
    document.querySelector('#email-status').textContent = '변경 요청을 보냈습니다. 확인 메일의 안내를 따라 주세요.';
  });
  document.querySelector('#member-signout').onclick = async () => {
    const { error } = await client.auth.signOut({ scope: 'local' });
    if (error) { status.textContent = '로그아웃하지 못했습니다. 다시 시도해 주세요.'; return; }
    profile.reset();
    emailForm.reset();
    favorites.replaceChildren();
    consultations.replaceChildren();
    requestFilter.reset();
    replyCount.hidden = true;
    await showAccount();
  };
  await showAccount();
}

void start().catch(() => { status.textContent = '회원 기능을 불러오지 못했습니다. Supabase 설정과 MVP 마이그레이션을 확인해 주세요.'; });
