const consultationStatuses = { received: '접수', confirmed: '수락', completed: '완료', cancelled: '취소' };
const requestGroups = { pending: ['received','confirmed'], completed: ['completed'], cancelled: ['cancelled'] };

export const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
export const detailActions = ['consultation', 'enrollment', 'favorite', 'review'];

export function memberLink(academyId, action = 'consultation') {
  return uuid.test(academyId) ? `member.html?academy=${academyId}&action=${action}` : 'member.html';
}

export function bindHeaderAccount(client, account, profile) {
  const header = document.querySelector('[data-header-account]');
  if (!header || !account) return;
  const name = header.querySelector('[data-account-name]');
  const logout = header.querySelector('[data-account-logout]');
  const link = header.querySelector('[data-account-link]');
  const parts = [...(profile?.name || '')];
  const masked = parts.length > 2 ? parts[0] + '*'.repeat(parts.length - 2) + parts.at(-1) : parts.length ? parts[0] + '*' : '';
  name.textContent = masked ? `${masked}님` : account.role === 'admin' ? '사이트 관리자' : '학원 운영자';
  name.hidden = false;
  logout.hidden = false;
  link.textContent = profile ? '마이페이지' : account.role === 'admin' ? '관리자 화면' : '운영자 관리';
  link.href = profile ? 'member.html' : account.role === 'admin' ? 'admin.html' : 'operator.html';
  const badge = document.createElement('span');
  badge.className = 'request-count-badge';
  badge.hidden = true;
  link.append(badge);
  const refresh = () => void refreshRequestBadge(client,badge,profile ? 'unread_replies' : 'pending_requests');
  refresh();
  window.addEventListener('focus',refresh);
  logout.onclick = async () => {
    logout.disabled = true;
    const { error } = await client.auth.signOut({ scope: 'local' });
    if (error) {
      logout.textContent = '로그아웃 다시 시도';
      logout.disabled = false;
      return;
    }
    location.reload();
  };
}

export async function loadAccount(client) {
  const { data: { session }, error: sessionError } = await client.auth.getSession();
  if (sessionError) throw sessionError;
  if (!session) return null;
  const { data, error } = await client.from('account_roles').select('role').eq('user_id', session.user.id).single();
  if (error) throw error;
  return { user: session.user, role: data.role };
}

export async function loadStudent(client, account) {
  if (account?.role !== 'student') return null;
  const { data, error } = await client.from('student_profiles')
    .select('name,phone,region_id').eq('user_id', account.user.id).single();
  if (error) throw error;
  return { ...data, email: account.user.email };
}

export async function changeFavorite(client, id, isFavorite) {
  const { error } = isFavorite
    ? await client.from('academy_favorites').delete().eq('academy_id', id)
    : await client.from('academy_favorites').insert({ academy_id: id });
  if (error && error.code !== '23505') throw error;
}

export function bindFavorite(button, client, account, id, favorites, onChange = () => {}) {
  function paint() {
    const selected = favorites.has(id);
    const label = selected ? '찜 취소' : '찜하기';
    button.querySelector('span').textContent = selected ? '♥' : '♡';
    button.setAttribute('aria-pressed', String(selected));
    button.setAttribute('aria-label', label);
    button.title = label;
  }
  paint();
  button.onclick = async () => {
    if (account?.role !== 'student') {
      location.href = memberLink(id, 'favorite');
      return;
    }
    button.disabled = true;
    try {
      const wasFavorite = favorites.has(id);
      await changeFavorite(client, id, wasFavorite);
      if (wasFavorite) favorites.delete(id);
      else favorites.add(id);
      paint();
      onChange(favorites.has(id));
    } catch {
      button.title = '찜 변경 실패 · 다시 시도';
      button.setAttribute('aria-label', button.title);
    } finally {
      button.disabled = false;
    }
  };
}

export async function loadFavorites(client, account) {
  if (account?.role !== 'student') return new Set();
  const { data, error } = await client.from('academy_favorites').select('academy_id');
  if (error) throw error;
  return new Set(data.map(item => item.academy_id));
}

export function bindRequestFilters(root, onChange) {
  const buttons = root.querySelectorAll('button[data-status]');
  let current = 'pending';
  function select(group) {
    current = group;
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.status === group));
  }
  for (const button of buttons) {
    button.onclick = () => {
      select(button.dataset.status);
      onChange();
    };
  }
  return { get group() { return current; }, reset() { select('pending'); } };
}

export async function refreshRequestBadge(client, badge, key) {
  const { data, error } = await client.rpc('get_request_counts');
  if (error) return;
  const count = Number(data[key]) || 0;
  badge.hidden = !count;
  badge.textContent = count > 99 ? '99+' : count ? String(count) : '';
  badge.setAttribute('aria-label', `${key === 'unread_replies' ? '새 답장' : '대기 요청'} ${count}건`);
}

export async function listConsultations(client, group) {
  const fields = 'id,academy_name,contact_name,contact_email,contact_phone,requested_class,student_grade,preferred_time,message,status,created_at';
  const list = columns => client.from('consultation_requests').select(columns)
    .in('status', requestGroups[group]).order('created_at', { ascending: false });
  const missing = error => ['PGRST200','PGRST204','42703'].includes(error?.code);
  const result = await list(`${fields},request_kind,consultation_replies(id,status,reply,created_at,student_read_at)`);
  if (!missing(result.error)) return result;
  const previous = await list(`${fields},request_kind,consultation_replies(status,reply,created_at)`);
  if (!missing(previous.error)) return previous;
  const legacy = await list(`${fields},request_kind`);
  return missing(legacy.error) ? list(fields) : legacy;
}

export function renderConsultation(item, controls) {
  const card = document.createElement('article');
  card.className = 'detail-box';
  const title = document.createElement('h3');
  const replies = (item.consultation_replies ?? []).slice().sort((a,b) => a.created_at.localeCompare(b.created_at));
  const rejected = replies.some(reply => reply.status === 'cancelled') && !replies.some(reply => reply.status === 'confirmed');
  const label = state => state === 'cancelled' && rejected ? '거절' : consultationStatuses[state];
  title.textContent = `${item.academy_name} · ${label(item.status)}`;
  if (item.request_kind === 'enrollment') title.textContent += ' · 수강 등록 요청';
  const details = document.createElement('p');
  details.textContent = `${item.requested_class} · ${item.student_grade} · ${item.preferred_time}`;
  const contact = document.createElement('p');
  contact.textContent = `${item.contact_name} · ${item.contact_email} · ${item.contact_phone}`;
  const note = document.createElement('p');
  note.textContent = item.message;
  const date = document.createElement('time');
  date.dateTime = item.created_at;
  date.textContent = new Date(item.created_at).toLocaleString('ko-KR');
  card.append(title, details, contact, note, date);
  if (replies.length) {
    const history = document.createElement('div');
    history.className = 'request-replies';
    for (const item of replies) {
      const byline = document.createElement('strong');
      byline.textContent = `운영자 답장 · ${label(item.status)}`;
      const text = document.createElement('p');
      text.textContent = item.reply;
      history.append(byline, text);
    }
    card.append(history);
  }
  if (controls) card.append(controls);
  return card;
}
