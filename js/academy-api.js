export const REGIONS = {
  '강남': '서울 강남구',
  '마포': '서울 마포구',
  '송파': '서울 송파구',
  '양천': '서울 양천구',
  '노원': '서울 노원구',
  '수원': '경기 수원시',
  '기타': '기타 지역'
};

export const SUBJECTS = ['수학', '영어', '국어', '과학', '종합', '기타'];
export const GRADES = ['초등', '중등', '고등'];

const PROGRAM_FIELDS = '*';
const ACADEMY_FIELDS = 'id,name,address,region,region_id,regions(province,district),description,created_at,is_published';
const SDK_URL = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.89.0/dist/umd/supabase.js';
const SDK_INTEGRITY = 'sha384-sddcMIX7Ar6auuLM3TihDPYO6uOeMYsjtmZKfi8V83eeqdFWdnpAtk90odEwbXjh';
let sdkReady;

function loadSdk() {
  if (!sdkReady) {
    sdkReady = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = SDK_URL;
      script.integrity = SDK_INTEGRITY;
      script.crossOrigin = 'anonymous';
      script.onload = () => {
        if (window.supabase?.createClient) resolve(window.supabase);
        else reject(new Error('Supabase 라이브러리를 초기화하지 못했습니다.'));
      };
      script.onerror = () => reject(new Error('Supabase 라이브러리를 불러오지 못했습니다.'));
      document.head.append(script);
    });
  }
  return sdkReady;
}

export async function createAcademyClient({ operator = false, confirmEmail = operator } = {}) {
  const url = window.HAGWON_SUPABASE?.url?.trim();
  const key = window.HAGWON_SUPABASE?.publishableKey?.trim();
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(url ?? '') || !key?.startsWith('sb_publishable_')) {
    throw new Error('Supabase 연결 설정이 필요합니다. README의 설정 절차를 확인해 주세요.');
  }

  const { createClient } = await loadSdk();
  return createClient(url, key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: confirmEmail,
      storage: window.sessionStorage,
      storageKey: 'hagwon-operator-session'
    }
  });
}

export async function searchAcademies(client, { regionIds, subject, grade, day, sort, page, pageSize }) {
  const start = page * pageSize;
  const result = await client.rpc('search_public_academies', {
    p_region_ids: regionIds, p_subject: subject, p_grade: grade, p_day: day,
    p_sort: sort, p_offset: start, p_limit: pageSize
  });
  if (!result.error) return { ...result, count: Number(result.data[0]?.total_count ?? 0) };
  if (result.error.code !== 'PGRST202' || sort !== 'recent' || day !== null) return result;
  // Keep ordinary search available while the latest SQL migration is being applied.
  let query = client.from('academies')
    .select(`${ACADEMY_FIELDS},academy_programs!inner(${PROGRAM_FIELDS})`, { count: 'exact' })
    .eq('is_published', true);

  if (regionIds.length) query = query.in('region_id', regionIds);
  if (subject !== 'all') query = query.eq('academy_programs.subject', subject);
  if (grade !== 'all') query = query.contains('academy_programs.grade_groups', [grade]);

  return query.order('created_at', { ascending: false }).order('id').range(start, start + pageSize - 1);
}

export function getPublishedAcademy(client, id) {
  return client.from('academies')
    .select(`${ACADEMY_FIELDS},academy_programs(${PROGRAM_FIELDS})`)
    .eq('id', id)
    .eq('is_published', true)
    .maybeSingle();
}

export function getOperatorAcademies(client, operatorId) {
  return client.from('academies')
    .select(`${ACADEMY_FIELDS},academy_programs(${PROGRAM_FIELDS})`)
    .eq('owner_id', operatorId)
    .order('created_at', { ascending: false });
}

export async function saveAcademy(client, academy) {
  const args = {
    p_id: academy.id,
    p_name: academy.name,
    p_address: academy.address,
    p_region_id: academy.regionId,
    p_description: academy.description,
    p_programs: academy.programs
  };
  const result = await client.rpc('save_academy_with_slots',args);
  if (result.error?.code !== 'PGRST202' || academy.programs.some(program => program.schedule_slots.length)) return result;
  return client.rpc('save_academy_mvp',args);
}
