const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
const SAVE_KEY = 'boardline:day-plans:v1';
const IST = '+05:30';

export const DAY_BUDGETS = [30, 45, 60, 90, 120, 180];

export function defaultStart(now = Date.now()) {
  const local = new Date(now + 330 * MINUTE);
  const minutes = local.getUTCHours() * 60 + local.getUTCMinutes();
  const start = Math.min(1439, Math.max(18 * 60, Math.ceil(minutes / 15) * 15));
  return [Math.floor(start / 60), start % 60].map((value) => String(value).padStart(2, '0')).join(':');
}

export function revisionStatus(topic, exam, now = Date.now()) {
  if (topic.completedAt == null || exam.startsAt <= now) return '';
  if (topic.revisionFlag) return 'flagged';
  if (topic.revisionSnoozedUntil > now) return '';
  const daysToExam = Math.ceil((exam.startsAt - now) / DAY);
  const intervalDays = daysToExam <= 3 ? 1 : daysToExam <= 14 ? 3 : 7;
  const lastReviewed = Math.max(topic.completedAt, topic.lastReviewedAt ?? 0);
  return now - lastReviewed >= intervalDays * DAY ? 'suggested' : '';
}

export function readDayPlan(date, storage = globalThis.localStorage) {
  try {
    const record = JSON.parse(storage.getItem(SAVE_KEY) ?? '{}')[date];
    return record?.date === date && Array.isArray(record.blocks) ? record : null;
  } catch { return null; }
}

export function saveDayPlan(plan, storage = globalThis.localStorage) {
  let dates;
  try { dates = JSON.parse(storage.getItem(SAVE_KEY) ?? '{}') ?? {}; }
  catch { dates = {}; }
  dates[plan.date] = plan;
  storage.setItem(SAVE_KEY, JSON.stringify(Object.fromEntries(
    Object.entries(dates).sort(([a], [b]) => b.localeCompare(a)).slice(0, 21))));
}

export function buildDefaultSessions(items, budget) {
  const selected = items.slice(0, Math.floor(budget / 5));
  if (!selected.length) return [];
  const breakCount = budget >= 45 && selected.length > 1 ? Math.min(2, selected.length - 1, Math.floor((budget - selected.length * 5) / 5)) : 0;
  const studyBudget = budget - 5 * breakCount;
  let available = studyBudget;
  return selected.map((item, index) => {
    const share = Math.floor(available / (selected.length - index));
    const minutes = Math.max(5, Math.min(item.preferredMinutes, share));
    available -= minutes;
    return { topicId: item.id, minutes, focus: item.kind === 'revision' ?
      'Recall the key ideas from memory and check where you got stuck.' :
      'Work through the core ideas, then try practice questions.' };
  });
}

export function assembleTimetable(date, startTime, budget, items, sessions, oldPlan) {
  const byId = new Map(items.map((topic) => [topic.id, topic]));
  const used = new Set();
  let remaining = budget;
  const blocks = [];
  const makeId = (topicId) => oldPlan?.blocks.find((block) => block.topicId === topicId)?.id ?? crypto.randomUUID();
  for (const session of sessions) {
    const item = byId.get(session.topicId);
    if (!item || used.has(item.id) || !Number.isInteger(session.minutes) || session.minutes < 5 || session.minutes > remaining) continue;
    used.add(item.id);
    remaining -= session.minutes;
    blocks.push({ id: makeId(item.id), topicId: item.id, title: item.title, subject: item.subject,
      kind: item.kind, minutes: session.minutes, focus: session.focus ?? '' });
  }
  const breaks = Math.min(2, Math.max(0, blocks.length - 1), Math.floor(remaining / 5));
  if (budget >= 45 && breaks) {
    for (let index = breaks; index >= 1; index--) {
      const position = Math.ceil(index * blocks.length / (breaks + 1));
      blocks.splice(position, 0, { id: crypto.randomUUID(), title: 'Break', kind: 'break', minutes: 5, focus: '' });
    }
  }
  return { date, startTime, budget, blocks, omitted: items.length - used.size };
}

export function timeBlocks(plan) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(plan.date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(plan.startTime)) {
    throw new Error('Choose a valid start time.');
  }
  let start = Date.parse(plan.date + 'T' + plan.startTime + ':00' + IST);
  const midnight = Date.parse(plan.date + 'T00:00:00' + IST) + DAY;
  return plan.blocks.map((block) => {
    if (!Number.isInteger(block.minutes) || block.minutes < 5 || block.minutes > 180) {
      throw new Error('Each block must be between 5 and 180 minutes.');
    }
    const timed = { ...block, startsAt: start, endsAt: start + block.minutes * MINUTE };
    if (timed.endsAt > midnight) throw new Error('This timetable goes past midnight. Move it earlier or shorten it.');
    start = timed.endsAt;
    return timed;
  });
}
