const weekdays = ['월', '화', '수', '목', '금', '토', '일'];
const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
const maxSlots = 14;

export function formatSlot(slot) {
  return `${weekdays[slot.day - 1]} ${slot.start}–${slot.end}`;
}

export function programSchedule(program) {
  const slots = program.schedule_slots ?? [];
  return slots.length ? slots.map(formatSlot).join(' · ') : program.schedule?.trim() || '';
}

export function earliestSlot(programs, day) {
  return programs.flatMap(program => program.schedule_slots ?? [])
    .filter(slot => !day || slot.day === day)
    .sort((a, b) => a.start.localeCompare(b.start) || a.day - b.day)[0];
}

export function initScheduleEditor(fieldset, slots = []) {
  const root = fieldset.querySelector('.program-schedule-slots');
  const add = fieldset.querySelector('.add-schedule-slot');

  function append(slot = {}) {
    const row = document.createElement('div');
    row.className = 'schedule-slot';
    const day = document.createElement('select');
    day.setAttribute('aria-label', '수업 요일');
    day.add(new Option('요일', ''));
    weekdays.forEach((name, index) => day.add(new Option(`${name}요일`, index + 1)));
    day.required = true;
    day.value = slot.day ?? '';

    const start = document.createElement('input');
    const end = document.createElement('input');
    for (const [input, label, value] of [[start, '시작 시간', slot.start], [end, '종료 시간', slot.end]]) {
      input.type = 'time';
      input.setAttribute('aria-label', label);
      input.required = true;
      input.value = value ?? '';
    }
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'btn-outline-soft';
    remove.textContent = '삭제';
    remove.setAttribute('aria-label', '이 수업 시간 삭제');
    remove.onclick = () => { row.remove(); add.disabled = false; };
    row.append(day, start, end, remove);
    root.append(row);
    add.disabled = root.children.length >= maxSlots;
  }
  slots.forEach(append);
  add.onclick = () => { if (root.children.length < maxSlots) append(); };
}

export function readScheduleSlots(fieldset) {
  const slots = [...fieldset.querySelectorAll('.schedule-slot')].map(row => {
    const day = Number(row.querySelector('select').value);
    const [start, end] = [...row.querySelectorAll('input')].map(input => input.value);
    if (day < 1 || day > 7 || !timePattern.test(start) || !timePattern.test(end) || start >= end) {
      throw new Error('수업 요일과 시간을 입력해 주세요. 종료 시간은 시작 시간보다 늦어야 합니다.');
    }
    return { day, start, end };
  });
  if (new Set(slots.map(slot => formatSlot(slot))).size !== slots.length) {
    throw new Error('같은 수업 시간이 중복되었습니다. 하나를 삭제해 주세요.');
  }
  return slots.sort((a, b) => a.day - b.day || a.start.localeCompare(b.start));
}
