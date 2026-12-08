import { memberLink } from './member-api.js';

export async function loadReviewSummaries(client, ids) {
  if (!ids.length) return new Map();
  const { data, error } = await client.rpc('get_academy_review_summaries', { p_ids: ids });
  if (error) throw error;
  return new Map(data.map(item => [item.academy_id, item]));
}

export function ratingLabel(summary) {
  return summary ? `★ ${Number(summary.average).toFixed(1)} · 리뷰 ${summary.review_count}개` : '리뷰 0개';
}

export function initReviews(client, id, account, focus) {
  const panel = document.querySelector('#academy-reviews');
  const rating = document.querySelector('#detail-rating');
  const login = document.querySelector('#review-login');
  const form = document.querySelector('#review-form');
  const status = document.querySelector('#review-status');
  const list = document.querySelector('#review-list');
  const more = document.querySelector('#review-more');
  const save = form.querySelector('button[type="submit"]');
  let offset = 0;

  function render(item) {
    const article = document.createElement('article');
    article.className = 'review-list-item';
    const byline = document.createElement('strong');
    byline.textContent = `${item.author} · ${'★'.repeat(item.rating)}${'☆'.repeat(5 - item.rating)}`;
    const body = document.createElement('p');
    body.textContent = item.body;
    article.append(byline, body);
    return article;
  }

  async function load(append = false) {
    const { data, error } = await client.rpc('get_academy_reviews', { p_id: id, p_offset: append ? offset : 0 });
    if (error) throw error;
    if (!append) {
      list.replaceChildren();
      offset = 0;
      const mine = data.find(item => item.mine);
      if (mine) {
        form.elements.rating.value = mine.rating;
        form.elements.reviewBody.value = mine.body;
        save.textContent = '내 리뷰 수정';
      }
      if (!data.length) list.textContent = '아직 등록된 리뷰가 없습니다.';
    }
    list.append(...data.map(render));
    offset += data.length;
    more.hidden = data.length < 10;
  }

  async function summary() {
    rating.textContent = ratingLabel((await loadReviewSummaries(client, [id])).get(id));
  }

  login.href = memberLink(id, 'review');
  login.hidden = Boolean(account);
  form.hidden = account?.role !== 'student';
  if (focus && !form.hidden) {
    panel.scrollIntoView({ behavior: 'smooth' });
    form.elements.rating.focus({ preventScroll: true });
  }
  more.onclick = async () => {
    more.disabled = true;
    try { await load(true); }
    catch { status.textContent = '리뷰를 더 불러오지 못했습니다.'; }
    finally { more.disabled = false; }
  };
  form.onsubmit = async event => {
    event.preventDefault();
    const body = form.elements.reviewBody.value.trim();
    if (body.length < 2) { status.textContent = '리뷰를 두 글자 이상 입력해 주세요.'; return; }
    save.disabled = true;
    try {
      const { error } = await client.rpc('save_academy_review', { p_id: id, p_rating: Number(form.elements.rating.value), p_body: body });
      if (error) throw error;
      status.textContent = '리뷰를 저장했습니다.';
      await Promise.all([load(), summary()]);
    } catch {
      status.textContent = '리뷰를 저장하거나 표시하지 못했습니다. 다시 시도해 주세요.';
    } finally {
      save.disabled = false;
    }
  };
  void Promise.all([load(), summary()]).catch(() => {
    rating.textContent = '별점 확인 불가';
    status.textContent = '리뷰를 불러오지 못했습니다.';
  });
}
