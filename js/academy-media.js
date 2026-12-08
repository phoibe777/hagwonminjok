const imageBucket = 'academy-images';
const proofBucket = 'academy-proofs';
const slots = ['cover', 'gallery-1', 'gallery-2', 'gallery-3', 'gallery-4', 'gallery-5'];
const imageTypes = ['image/jpeg', 'image/png', 'image/webp'];
const proofTypes = ['application/pdf', 'image/jpeg', 'image/png'];
const maxSize = 5 * 1024 * 1024;

function validate(file, types) {
  if (!types.includes(file.type) || !file.size || file.size > maxSize) {
    throw new Error('허용된 형식의 5MB 이하 파일을 선택해 주세요.');
  }
}

export async function imageUrls(client, paths) {
  if (!paths.length) return new Map();
  const { data, error } = await client.storage.from(imageBucket).createSignedUrls(paths, 180);
  if (error) throw error;
  return new Map(data.filter(item => item.signedUrl).map(item => [item.path, item.signedUrl]));
}

export async function listAcademyImages(client, id) {
  const { data, error } = await client.storage.from(imageBucket).list(id);
  if (error) throw error;
  return slots.filter(slot => data.some(object => object.name === slot));
}

export function initMediaEditor(client) {
  const root = document.querySelector('#academy-media');
  const gallery = root.querySelector('#media-slots');
  const proof = root.querySelector('#proof-file');
  const proofType = root.querySelector('#proof-type');
  const skip = root.querySelector('#proof-skip');
  const status = root.querySelector('#proof-status');
  const proofLink = root.querySelector('#proof-link');
  let record = null;
  let renderId = 0;

  const fields = slots.map((slot, index) => {
    const section = document.createElement('div');
    section.className = 'media-slot';
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = imageTypes.join(',');
    label.append(index ? `추가 사진 ${index}` : '대표 사진', input);
    const preview = document.createElement('img');
    preview.alt = index ? `추가 사진 ${index} 미리보기` : '대표 사진 미리보기';
    preview.hidden = true;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'btn-outline-soft';
    remove.textContent = '사진 삭제';
    remove.hidden = true;
    const field = { slot, input, preview, remove, existing: false, removeExisting: false, objectUrl: '' };
    input.onchange = () => {
      input.setCustomValidity('');
      if (field.objectUrl) URL.revokeObjectURL(field.objectUrl);
      field.objectUrl = '';
      if (!input.files.length) {
        preview.hidden = !field.existing;
        if (field.existing) preview.src = field.existingUrl;
        return;
      }
      try {
        validate(input.files[0], imageTypes);
        field.removeExisting = false;
        field.objectUrl = URL.createObjectURL(input.files[0]);
        preview.src = field.objectUrl;
        preview.hidden = false;
        remove.hidden = false;
      } catch (error) {
        input.setCustomValidity(error.message);
        input.reportValidity();
      }
    };
    remove.onclick = () => {
      if (field.objectUrl) URL.revokeObjectURL(field.objectUrl);
      field.objectUrl = '';
      field.removeExisting = field.existing;
      input.value = '';
      input.setCustomValidity('');
      preview.hidden = true;
      remove.hidden = true;
    };
    section.append(label, preview, remove);
    gallery.append(section);
    return field;
  });

  proof.onchange = () => {
    proof.setCustomValidity('');
    if (proof.files.length) skip.checked = false;
  };
  skip.onchange = () => {
    if (skip.checked) { proof.value = ''; proofType.value = ''; }
  };

  async function load(id) {
    const request = ++renderId;
    record = null;
    status.textContent = '';
    proof.value = '';
    proofType.value = '';
    skip.checked = false;
    proofLink.hidden = true;
    proofLink.removeAttribute('href');
    for (const field of fields) {
      if (field.objectUrl) URL.revokeObjectURL(field.objectUrl);
      Object.assign(field, { existing: false, existingUrl: '', removeExisting: false, objectUrl: '' });
      field.input.value = '';
      field.input.setCustomValidity('');
      field.preview.hidden = true;
      field.preview.removeAttribute('src');
      field.remove.hidden = true;
    }
    if (!id) return;
    const [images, verification] = await Promise.all([
      listAcademyImages(client, id),
      client.from('academy_verification').select('submission_mode,document_type').eq('academy_id', id).maybeSingle()
    ]);
    if (request !== renderId) return;
    if (verification.error) throw verification.error;
    record = verification.data;
    if (record?.submission_mode === 'test_skipped') {
      skip.checked = true;
      status.textContent = '테스트 목적 서류 생략으로 제출됨';
    } else if (record) {
      proofType.value = record.document_type;
      status.textContent = '증빙 서류 제출됨';
      proofLink.hidden = false;
      proofLink.onclick = async () => {
        const { data, error } = await client.storage.from(proofBucket).createSignedUrl(`${id}/proof`, 60, { download: true });
        if (error) { status.textContent = '서류를 내려받지 못했습니다.'; return; }
        if (request === renderId) location.assign(data.signedUrl);
      };
    }
    const urls = await imageUrls(client, images.map(slot => `${id}/${slot}`));
    if (request !== renderId) return;
    for (const field of fields) {
      field.existing = images.includes(field.slot);
      field.existingUrl = urls.get(`${id}/${field.slot}`);
      field.remove.hidden = !field.existing && !field.input.files.length;
      if (field.existingUrl && !field.input.files.length && !field.removeExisting) {
        field.preview.src = field.existingUrl;
        field.preview.hidden = false;
      }
    }
  }

  function read(isNew) {
    const file = proof.files[0];
    if (file) {
      validate(file, proofTypes);
      if (!proofType.value) throw new Error('증빙 서류 종류를 선택해 주세요.');
    } else if (!skip.checked && (isNew || record?.submission_mode === 'test_skipped')) {
      throw new Error('증빙 서류를 첨부하거나 테스트 목적 제출 생략을 선택해 주세요.');
    }
    return {
      changes: fields.map(field => ({ slot: field.slot, file: field.input.files[0], remove: field.removeExisting })),
      file, type: proofType.value,
      skip: skip.checked && record?.submission_mode !== 'test_skipped',
      replaceProof: record?.submission_mode === 'document'
    };
  }

  async function save(id, state) {
    if (state.file) {
      const { error: reviewError } = await client.rpc('begin_verification_review', { p_id: id });
      if (reviewError) throw reviewError;
      const { error: uploadError } = await client.storage.from(proofBucket).upload(`${id}/proof`, state.file, {
        upsert: true, contentType: state.file.type
      });
      if (uploadError) throw uploadError;
      const { error } = await client.rpc('submit_verification', { p_id: id, p_mode: 'document', p_type: state.type });
      if (error) throw error;
    } else if (state.skip) {
      if (state.replaceProof) {
        const { error: reviewError } = await client.rpc('begin_verification_review', { p_id: id });
        if (reviewError) throw reviewError;
        const { error } = await client.storage.from(proofBucket).remove([`${id}/proof`]);
        if (error) throw error;
      }
      const { error } = await client.rpc('submit_verification', { p_id: id, p_mode: 'test_skipped', p_type: null });
      if (error) throw error;
    }
    for (const change of state.changes) {
      const key = `${id}/${change.slot}`;
      if (change.file) {
        const { error } = await client.storage.from(imageBucket).upload(key, change.file, { upsert: true, contentType: change.file.type });
        if (error) throw error;
      } else if (change.remove) {
        const { error } = await client.storage.from(imageBucket).remove([key]);
        if (error) throw error;
      }
    }
  }
  function previewImages() {
    return fields.map(field => field.removeExisting ? '' : field.objectUrl || field.existingUrl || '');
  }

  return { load, read, save, previewImages };
}
