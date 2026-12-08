import { createAcademyClient, getPublishedAcademy, REGIONS, searchAcademies } from './academy-api.js';
import { imageUrls, listAcademyImages } from './academy-media.js';
import { bindFavorite, bindHeaderAccount, loadAccount, loadFavorites, loadStudent, memberLink, uuid } from './member-api.js';
import { bindRegions, loadRegions } from './regions.js';
import { initReviews, loadReviewSummaries, ratingLabel } from './reviews.js';
import { earliestSlot, formatSlot, programSchedule } from './schedules.js';

const pageSize = 12;
const number = new Intl.NumberFormat('ko-KR');
const covers = { '수학': 1, '영어': 2, '과학': 3, '국어': 4, '종합': 5, '기타': 6 };

function coverPath(subject) {
  return `img/class-${covers[subject] || 1}.svg`;
}

function formatFee(programs) {
  if (!programs.length) return '수강료 정보 없음';
  const fees = programs.map(program => program.monthly_fee);
  const min = Math.min(...fees);
  return `월 ${number.format(min)}원${fees.some(fee => fee !== min) ? '~' : ''}`;
}

function displayRegion(academy) {
  if (academy.regions) return `${academy.regions.province} ${academy.regions.district}`;
  return academy.region === '기타' ? academy.address : REGIONS[academy.region];
}

function renderCard(academy, template, state, urls, ratings, day) {
  const card = template.content.cloneNode(true);
  const programs = academy.academy_programs;
  const subjects = [...new Set(programs.map(program => program.subject))];
  const grades = [...new Set(programs.flatMap(program => program.grade_groups))];
  const detailUrl = `academy.html?id=${encodeURIComponent(academy.id)}`;

  const coverLink = card.querySelector('.academy-cover-link');
  coverLink.href = detailUrl;
  coverLink.setAttribute('aria-label', `${academy.name} 상세 정보`);
  card.querySelector('.card-link').href = detailUrl;
  const image = card.querySelector('img');
  const imageUrl = urls.get(`${academy.id}/cover`);
  image.src = imageUrl || coverPath(subjects[0]);
  if (imageUrl) {
    image.loading = 'eager';
    image.alt = `${academy.name} 대표 사진`;
  }
  bindFavorite(card.querySelector('.favorite-button'), state.client, state.account, academy.id, state.favorites);
  card.querySelector('.academy-name').textContent = academy.name;
  card.querySelector('.badge-subject').textContent = subjects.join(' · ');
  card.querySelector('.academy-region').textContent = displayRegion(academy);
  card.querySelector('.academy-desc').textContent = academy.description;
  card.querySelector('.academy-rating').textContent = ratings ? ratingLabel(ratings.get(academy.id)) : '별점 확인 불가';
  const slot = earliestSlot(programs,day);
  const time = card.querySelector('.academy-next-slot');
  time.hidden = !slot;
  if (slot) time.textContent = `이른 수업 · ${formatSlot(slot)}`;
  card.querySelector('.price').textContent = formatFee(programs);

  for (const grade of grades) {
    const tag = document.createElement('span');
    tag.className = 'tag';
    tag.textContent = grade;
    card.querySelector('.academy-meta').append(tag);
  }
  return card;
}

async function initSearch(clientPromise) {
  const form = document.querySelector('#academy-search');
  const grid = document.querySelector('#academy-grid');
  const template = document.querySelector('#academy-card-template');
  const resultCount = document.querySelector('#result-count');
  const status = document.querySelector('#catalog-status');
  const section = document.querySelector('#academies');
  const heading = document.querySelector('#catalog-heading');
  const pager = document.querySelector('#catalog-pagination');
  const previous = document.querySelector('#catalog-previous');
  const next = document.querySelector('#catalog-next');
  const chips = document.querySelectorAll('.subject-chip');
  const { province, district, subject, grade, weekday, sort } = form.elements;
  const client = await clientPromise;
  const [regions, account] = await Promise.all([loadRegions(client), loadAccount(client)]);
  const picker = bindRegions(province, district, regions, { search: true });
  const [favorites, profile] = await Promise.all([loadFavorites(client, account), loadStudent(client, account)]);
  if (profile) picker.set(profile.region_id);
  bindHeaderAccount(client, account, profile);
  const state = { client, account, favorites };
  let filters;
  let page = 0;
  let total = 0;
  let latestRequest = 0;

  async function loadPage(requestedPage, { keepResults = false } = {}) {
    const request = ++latestRequest;
    grid.setAttribute('aria-busy', 'true');
    previous.disabled = true;
    next.disabled = true;
    if (keepResults) {
      status.hidden = true;
      resultCount.textContent = '페이지를 불러오는 중…';
    } else {
      grid.replaceChildren();
      status.hidden = false;
      status.textContent = '학원 정보를 불러오고 있습니다.';
      resultCount.textContent = '';
      pager.hidden = true;
    }

    try {
      const { data, error, count } = await searchAcademies(client, { ...filters, page: requestedPage, pageSize });
      if (request !== latestRequest) return;
      if (error) throw error;
      if (requestedPage > 0 && data.length === 0) {
        await loadPage(Math.max(0, Math.min(requestedPage - 1, Math.ceil(count / pageSize) - 1)), { keepResults });
        return;
      }
      const [urls, ratings] = await Promise.all([
        imageUrls(client, data.map(academy => `${academy.id}/cover`)).catch(() => new Map()),
        loadReviewSummaries(client, data.map(academy => academy.id)).catch(() => null)
      ]);
      if (request !== latestRequest) return;

      page = requestedPage;
      total = count;
      resultCount.textContent = `${count}개 학원 보기`;
      status.hidden = data.length > 0;
      status.textContent = data.length ? '' : '조건에 맞는 공개 학원이 없어요. 다른 조건으로 검색해 보세요.';
      grid.replaceChildren(...data.map(academy => renderCard(academy, template, state, urls, ratings, filters.day)));
      pager.hidden = count <= pageSize;
    } catch (error) {
      if (request !== latestRequest) return;
      console.warn('학원 검색 실패', error);
      status.hidden = false;
      if (keepResults) {
        resultCount.textContent = '페이지를 불러오지 못했습니다.';
        status.textContent = '아래 페이지 버튼을 눌러 다시 시도해 주세요.';
      } else status.textContent = error.code === 'PGRST202' ? '새 검색 기능을 사용하려면 Supabase에 검색 정렬 마이그레이션을 적용해 주세요.'
        : error instanceof Error && error.message.startsWith('Supabase')
        ? error.message
        : '학원 정보를 불러오지 못했습니다. 잠시 후 다시 검색해 주세요.';
    } finally {
      if (request === latestRequest) {
        grid.setAttribute('aria-busy', 'false');
        previous.disabled = page === 0;
        next.disabled = (page + 1) * pageSize >= total;
      }
    }
  }

  function applyFilters(scrollToResults) {
    filters = { regionIds: picker.ids(), subject: subject.value, grade: grade.value,
      day: weekday.value ? Number(weekday.value) : null, sort: sort.value };
    for (const chip of chips) {
      const active = chip.dataset.subject === filters.subject;
      chip.classList.toggle('active', active);
      chip.setAttribute('aria-pressed', String(active));
    }
    void loadPage(0);
    if (scrollToResults) section.scrollIntoView({ behavior: 'smooth' });
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    applyFilters(true);
  });
  sort.addEventListener('change', () => applyFilters(false));
  weekday.addEventListener('change', () => applyFilters(false));
  for (const chip of document.querySelectorAll('.quick-chip[data-region]')) {
    chip.addEventListener('click', () => {
      picker.set(regions.find(region => region.legacy_key === chip.dataset.region)?.id);
      applyFilters(true);
    });
  }
  for (const chip of chips) {
    chip.addEventListener('click', () => {
      subject.value = chip.dataset.subject;
      applyFilters(false);
    });
  }
  function turnPage(requestedPage) {
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: 'start', behavior: 'instant' });
    void loadPage(requestedPage, { keepResults: true });
  }

  previous.addEventListener('click', () => turnPage(page - 1));
  next.addEventListener('click', () => turnPage(page + 1));
  applyFilters(false);
}

async function showImages(client, id) {
  const slots = await listAcademyImages(client, id);
  const urls = await imageUrls(client, slots.map(slot => `${id}/${slot}`));
  const cover = urls.get(`${id}/cover`);
  if (cover) {
    const image = document.querySelector('#detail-image');
    image.src = cover;
    image.alt = '학원 대표 사진';
  }
  const gallery = document.querySelector('#detail-gallery');
  for (const slot of slots.filter(value => value !== 'cover')) {
    const url = urls.get(`${id}/${slot}`);
    if (!url) continue;
    const image = document.createElement('img');
    image.src = url;
    image.alt = `학원 추가 사진 ${slot.at(-1)}`;
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener';
    link.append(image);
    gallery.append(link);
  }
}

async function setupDetailActions(client, id) {
  const account = await loadAccount(client);
  const [favorites, profile] = await Promise.all([loadFavorites(client, account), loadStudent(client, account)]);
  bindHeaderAccount(client, account, profile);
  const favorite = document.querySelector('#detail-favorite');
  const open = document.querySelector('#consultation-open');
  const enroll = document.querySelector('#enrollment-open');
  const form = document.querySelector('#consultation-form');
  const panel = document.querySelector('#consultation-panel');
  const status = document.querySelector('#consultation-status');
  const fields = form.elements;
  const action = new URLSearchParams(location.search).get('action');
  const submit = form.querySelector('button[type="submit"]');
  let kind = 'consultation';

  bindFavorite(favorite, client, account, id, favorites);
  initReviews(client, id, account, action === 'review');
  if (profile && action === 'favorite' && !favorites.has(id)) favorite.click();
  function openRequest(nextKind) {
    if (!profile) { location.href = memberLink(id, nextKind); return; }
    kind = nextKind;
    const isEnrollment = kind === 'enrollment';
    const heading = document.querySelector('#consultation-title');
    heading.textContent = isEnrollment ? '수강 등록 요청' : '학원 상담 신청';
    document.querySelector('#enrollment-note').hidden = !isEnrollment;
    document.querySelector('#request-time-label').textContent = isEnrollment ? '연락 가능 시간' : '희망 상담 시간';
    submit.textContent = isEnrollment ? '등록 요청 보내기' : '상담 신청';
    status.textContent = '';
    panel.hidden = false;
    heading.focus({ preventScroll: true });
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    panel.scrollIntoView({ behavior: reduceMotion ? 'instant' : 'smooth', block: 'start' });
  }
  open.onclick = () => openRequest('consultation');
  enroll.onclick = () => openRequest('enrollment');
  if (!profile) return;
  fields.contactName.value = profile.name;
  fields.email.value = profile.email;
  fields.phone.value = profile.phone;
  if (action === 'consultation' || action === 'enrollment') openRequest(action);

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const submittedKind = kind;
    submit.disabled = true;
    open.disabled = true;
    enroll.disabled = true;
    status.textContent = '신청을 접수하고 있습니다.';
    try {
      const isEnrollment = submittedKind === 'enrollment';
      const { error } = await client.rpc(isEnrollment ? 'submit_academy_request' : 'submit_consultation', {
        p_academy: id, p_name: fields.contactName.value.trim(), p_email: fields.email.value.trim(),
        p_phone: fields.phone.value.trim(), p_class: fields.course.value.trim(), p_grade: fields.grade.value,
        p_time: fields.preferredTime.value.trim(), p_message: fields.message.value.trim(), p_consent: fields.consent.checked,
        ...(isEnrollment ? { p_kind: 'enrollment' } : {})
      });
      if (error) throw error;
      status.textContent = isEnrollment ? '수강 등록 요청을 보냈습니다. 마이페이지에서 상태를 확인하세요.'
        : '상담이 접수되었습니다. 마이페이지에서 상태를 확인하세요.';
      fields.course.value = '';
      fields.grade.value = '';
      fields.preferredTime.value = '';
      fields.message.value = '';
      fields.consent.checked = false;
    } catch (error) {
      status.textContent = new Map([
        ['23505', '이미 진행 중인 같은 유형의 신청이 있습니다. 마이페이지에서 확인하세요.'],
        ['P0429', '신청이 너무 잦습니다. 잠시 후 다시 시도해 주세요.'],
        ['42501', '공개된 학원에 학생·학부모 계정으로 신청할 수 있습니다.']
      ]).get(error.code) || '상담 신청에 실패했습니다. 입력값을 확인해 주세요.';
    } finally {
      submit.disabled = false;
      open.disabled = false;
      enroll.disabled = false;
    }
  });
}

function renderProgram(program) {
  const item = document.createElement('li');
  const heading = document.createElement('strong');
  heading.textContent = `${program.subject} · ${program.grade_groups.join(' / ')} · ${formatFee([program])}`;
  const method = document.createElement('div');
  method.textContent = `수업 방식 · ${program.teaching_method}`;
  item.append(heading, method);

  const scheduled = programSchedule(program);
  if (scheduled) {
    const schedule = document.createElement('div');
    schedule.textContent = `수업 시간 · ${scheduled}`;
    item.append(schedule);
  }

  if (program.instructors) {
    const instructors = document.createElement('div');
    instructors.textContent = `강사진 · ${program.instructors}`;
    item.append(instructors);
  }
  return item;
}

async function initDetail(clientPromise, id) {
  const name = document.querySelector('#detail-name');
  const status = document.querySelector('#detail-short');
  const content = document.querySelector('#detail-content');

  function showMissing() {
    name.textContent = '학원 정보를 찾을 수 없습니다';
    status.textContent = '존재하지 않거나 아직 공개되지 않은 학원입니다.';
    document.title = `${name.textContent} | 학원의민족`;
  }

  if (!uuid.test(id)) {
    showMissing();
    return;
  }

  try {
    const client = await clientPromise;
    const { data: academy, error } = await getPublishedAcademy(client, id);
    if (error) throw error;
    if (!academy) {
      showMissing();
      return;
    }
    const programs = academy.academy_programs;
    document.title = `${academy.name} | 학원의민족`;
    name.textContent = academy.name;
    document.querySelector('#detail-academy-name').textContent = academy.name;
    status.textContent = `${displayRegion(academy)} · ${formatFee(programs)}`;
    document.querySelector('#detail-image').src = coverPath(programs[0]?.subject);
    document.querySelector('#detail-description').textContent = academy.description;
    document.querySelector('#detail-address').textContent = academy.address;
    document.querySelector('#detail-fee').textContent = formatFee(programs);
    document.querySelector('#detail-features').replaceChildren(...programs.map(renderProgram));
    content.hidden = false;
    void showImages(client, id).catch(() => {});
    await setupDetailActions(client, id);
  } catch (error) {
    console.warn('학원 상세 조회 실패', error);
    status.textContent = error instanceof Error && error.message.startsWith('Supabase')
      ? error.message
      : '학원 정보를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.';
  }
}

if (document.querySelector('#academy-grid')) {
  void initSearch(createAcademyClient()).catch(error => {
    console.warn('학원 검색 설정 실패', error);
    document.querySelector('#catalog-status').textContent = '검색을 시작하지 못했습니다. Supabase 설정과 MVP 마이그레이션을 확인해 주세요.';
  });
} else {
  const id = new URLSearchParams(window.location.search).get('id') || '';
  void initDetail(uuid.test(id) ? createAcademyClient() : null, id);
}
