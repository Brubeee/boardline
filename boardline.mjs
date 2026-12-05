import { CBSE_DOCUMENTS, EXTRA_CBSE_PAPERS } from './boardline-cbse.mjs';

const DAY = 86_400_000;
const MINUTE = 60_000;
const IST_OFFSET = 330 * MINUTE;
const STORAGE_KEY = 'boardline:v1';
const BUDGETS = [30, 45, 60, 90, 120];
const MILESTONE_TYPES = {
  practical: 'Practical',
  'admit-card': 'Admit card release',
  'pre-board': 'Pre-board',
  result: 'Result day',
};

export const CBSE_PRESET = Object.freeze([
  ['041', 'Mathematics Standard', '2027-02-17'],
  ['241', 'Mathematics Basic', '2027-02-17'],
  ['086', 'Science', '2027-02-22'],
  ['184', 'English Language and Literature', '2027-02-26'],
  ['087', 'Social Science', '2027-03-08'],
].map(([code, subject, date]) => Object.freeze({ code, subject, date, time: '10:30' })));

export const CBSE_DATE_SHEET =
  'https://www.cbse.gov.in/cbsenew/documents/Datesheet_ClassX%20_XII_2027_Main_06112026.pdf#page=4';

export const CBSE_PAPERS = Object.freeze([
  ...CBSE_PRESET.map((paper) => Object.freeze({
    ...paper, paperCode: paper.code, grade: 10,
    group: paper.code === '184' ? 'Languages' : 'Core subjects',
  })),
  ...EXTRA_CBSE_PAPERS,
]);

const CBSE_RESOURCES = 'https://cbseacademic.nic.in/web_material/SQP/ClassX_2026_27/';
const MAGNET_BRAINS = 'https://www.magnetbrains.com/course/';
const MATH_VIDEOS = ['Class 10 Maths lessons', 'Khan Academy', 'https://www.khanacademy.org/math/ka-math-class-10'];
const RESOURCE_PAPERS = {
  '041': ['MathsStandard', [MATH_VIDEOS]],
  '241': ['MathsBasic', [MATH_VIDEOS]],
  '086': ['Science', [['Class 10 Science lessons', 'Khan Academy', 'https://www.khanacademy.org/science/ncert-science-10']]],
  '184': ['EnglishL', [
    ['First Flight lessons', 'Magnet Brains', MAGNET_BRAINS + 'class-10th-english-first-flight-book-ncert-full-video-course/'],
    ['Footprints Without Feet lessons', 'Magnet Brains', MAGNET_BRAINS + 'class-10th-english-footprints-without-feet-book-ncert-full-video-course/'],
  ]],
  '087': ['SocialScience', [
    ['Contemporary History lessons', 'Magnet Brains', MAGNET_BRAINS + 'class-10th-history-india-and-the-contemporary-world-ii-book-ncert-full-video-course-digraj-singh-rajput/'],
    ['Geography lessons', 'Magnet Brains', MAGNET_BRAINS + 'class-10th-geography-ncert-contemporary-india-ii-cbse-updated-course/'],
    ['Civics lessons', 'Magnet Brains', MAGNET_BRAINS + 'class-10th-civics-democratic-politics-ii-book-ncert-full-video-course-riya/'],
    ['Economics lessons in Hindi', 'Magnet Brains', MAGNET_BRAINS + 'class-10th-economics-ncert-updated-course-magnet-brains-hindi-medium/'],
  ]],
};

export function getStudyResources(exam) {
  const extended = EXTRA_CBSE_PAPERS.find((paper) => paper.code === exam.presetCode);
  if (extended) {
    return [CBSE_DOCUMENTS[1], CBSE_DOCUMENTS[extended.grade === 12 ? 3 : 2], CBSE_DOCUMENTS[4], CBSE_DOCUMENTS[6]]
      .map(({ title, url }) => ({ type: 'material', provider: 'CBSE / NCERT', title, url }));
  }
  const paper = Object.hasOwn(RESOURCE_PAPERS, exam.presetCode) ? RESOURCE_PAPERS[exam.presetCode] : null;
  if (!paper) {
    const query = exam.subject + ' board exam chapter lessons';
    return [
      { type: 'search', title: 'Find video lessons', provider: 'YouTube', url: 'https://www.youtube.com/results?' + new URLSearchParams({ search_query: query }) },
      { type: 'material', title: 'Textbooks by class and subject', provider: 'NCERT', url: 'https://ncert.nic.in/textbook.php' },
    ];
  }
  const [file, videos] = paper;
  return [
    ...videos.map(([title, provider, url]) => ({ type: 'video', title, provider, url })),
    { type: 'material', title: '2026–27 sample paper', provider: 'CBSE', url: CBSE_RESOURCES + file + '-SQP.pdf' },
    { type: 'material', title: '2026–27 marking scheme', provider: 'CBSE', url: CBSE_RESOURCES + file + '-MS.pdf' },
    { type: 'material', title: 'Class 10 syllabus', provider: 'CBSE', url: 'https://cbseacademic.nic.in/curriculum_2027.html' },
  ];
}

const dateStart = (date) => Date.parse(date + 'T00:00:00+05:30');
const timestamp = ({ date, time }) => Date.parse(date + 'T' + (time || '00:00') + ':00+05:30');
const istDate = (time) => new Date(time + IST_OFFSET).toISOString().slice(0, 10);

function readDate(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isFinite(dateStart(date)) || istDate(dateStart(date)) !== date) {
    throw new RangeError('Enter a valid date.');
  }
  return date;
}

function readTime(time) {
  if (typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    throw new RangeError('Enter a valid time.');
  }
  return time;
}

function readLabel(value, field) {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError(field + ' is required.');
  return value.trim();
}

function examFields(input) {
  return {
    subject: readLabel(input.subject, 'Subject'),
    date: readDate(input.date),
    time: readTime(input.time),
  };
}

function milestoneFields(input) {
  if (!Object.hasOwn(MILESTONE_TYPES, input.type)) throw new RangeError('Select a milestone type.');
  return {
    title: readLabel(input.title, 'Milestone title'),
    type: input.type,
    date: readDate(input.date),
    time: input.time == null || input.time === '' ? null : readTime(input.time),
  };
}

function topicFields(input) {
  const minutes = input.minutes ?? 30;
  if (!Number.isSafeInteger(minutes) || minutes < 1) {
    throw new RangeError('Enter estimated study time in whole minutes.');
  }
  return {
    title: readLabel(input.title, 'Topic title'),
    targetDate: readDate(input.targetDate),
    minutes,
  };
}

function loggedMinutes(topic) {
  return (topic.studyLog ?? []).reduce((sum, entry) => sum + entry.minutes, 0);
}

function remainingMinutes(topic) {
  const outstanding = topic.minutes - loggedMinutes(topic);
  return topic.completedAt !== null ? 0 : outstanding > 0 ? outstanding : 15;
}

function initialState(storage) {
  const raw = storage.getItem(STORAGE_KEY);
  if (raw !== null) {
    const saved = JSON.parse(raw);
    if (!saved || !BUDGETS.includes(saved.dailyBudgetMinutes) ||
        !Array.isArray(saved.exams) || !Array.isArray(saved.milestones) || !Array.isArray(saved.topics)) {
      throw new Error('Boardline could not read the saved planner.');
    }
    return saved;
  }
  return { dailyBudgetMinutes: 90, exams: [], milestones: [], topics: [] };
}

function freezeState(state) {
  for (const collection of [state.exams, state.milestones, state.topics]) {
    for (const record of collection) {
      if (record.studyLog) {
        record.studyLog.forEach(Object.freeze);
        Object.freeze(record.studyLog);
      }
    }
    collection.forEach(Object.freeze);
    Object.freeze(collection);
  }
  return Object.freeze(state);
}

function findRecord(records, id) {
  const record = records.find((item) => item.id === id);
  if (!record) throw new RangeError('This item no longer exists.');
  return record;
}

export function createBoardlineStore({ storage = globalThis.localStorage, now = Date.now } = {}) {
  const listeners = new Set();
  let state = freezeState(initialState(storage));

  function commit(next) {
    const snapshot = freezeState(next);
    storage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
    state = snapshot;
    listeners.forEach((listener) => listener());
  }

  function add(collection, fields) {
    const record = { id: globalThis.crypto.randomUUID(), ...fields };
    commit({ ...state, [collection]: [...state[collection], record] });
    return record.id;
  }

  function edit(collection, id, fields) {
    commit({
      ...state,
      [collection]: state[collection].map((item) => item.id === id ? { ...item, ...fields } : item),
    });
  }

  function remove(collection, id) {
    findRecord(state[collection], id);
    commit({ ...state, [collection]: state[collection].filter((item) => item.id !== id) });
  }

  return {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    addExam: (input) => add('exams', examFields(input)),
    updateExam(id, patch) {
      edit('exams', id, examFields({ ...findRecord(state.exams, id), ...patch }));
    },
    removeExam(id) {
      findRecord(state.exams, id);
      commit({
        ...state,
        exams: state.exams.filter((item) => item.id !== id),
        topics: state.topics.filter((item) => item.examId !== id),
      });
    },
    addMilestone: (input) => add('milestones', milestoneFields(input)),
    updateMilestone(id, patch) {
      edit('milestones', id, milestoneFields({ ...findRecord(state.milestones, id), ...patch }));
    },
    removeMilestone: (id) => remove('milestones', id),
    addTopic(examId, input) {
      findRecord(state.exams, examId);
      return add('topics', { examId, ...topicFields(input), completedAt: null, studyLog: [] });
    },
    addTopics(examId, inputs) {
      findRecord(state.exams, examId);
      const added = inputs.map((input) => ({
        id: globalThis.crypto.randomUUID(), examId, ...topicFields(input), completedAt: null, studyLog: [],
      }));
      if (added.length) commit({ ...state, topics: [...state.topics, ...added] });
      return added.map((topic) => topic.id);
    },
    logStudyMinutes(id, minutes) {
      const topic = findRecord(state.topics, id);
      if (topic.completedAt !== null) throw new RangeError('Reopen this topic before logging more study time.');
      if (!Number.isSafeInteger(minutes) || minutes < 1 || minutes > 1440) {
        throw new RangeError('Enter study time from 1 to 1440 whole minutes.');
      }
      edit('topics', id, { studyLog: [...(topic.studyLog ?? []), { date: istDate(now()), minutes }] });
    },
    updateTopic(id, patch) {
      edit('topics', id, topicFields({ ...findRecord(state.topics, id), ...patch }));
    },
    setTopicDone(id, done) {
      const topic = findRecord(state.topics, id);
      if ((topic.completedAt !== null) !== done) {
        edit('topics', id, {
          completedAt: done ? now() : null,
          completionMinutes: done ? Math.max(0, topic.minutes - loggedMinutes(topic)) : null,
          ...(done ? {} : { revisionFlag: false, lastReviewedAt: null, revisionSnoozedUntil: null }),
        });
      }
    },
    setPreparedTopics(examId, completedIds) {
      findRecord(state.exams, examId);
      const selection = new Set(completedIds);
      const timestamp = now();
      commit({
        ...state,
        exams: state.exams.map((exam) => exam.id === examId ? { ...exam, readinessCheckedAt: timestamp } : exam),
        topics: state.topics.map((topic) => {
          if (topic.examId !== examId || selection.has(topic.id) === (topic.completedAt !== null)) return topic;
          return selection.has(topic.id)
            ? { ...topic, completedAt: timestamp, completionMinutes: 0 }
            : { ...topic, completedAt: null, completionMinutes: null, revisionFlag: false, lastReviewedAt: null, revisionSnoozedUntil: null };
        }),
      });
    },
    setRevisionFlag(id) {
      const topic = findRecord(state.topics, id);
      if (topic.completedAt === null) throw new RangeError('Mark this chapter prepared before flagging it for revision.');
      edit('topics', id, { revisionFlag: true, revisionSnoozedUntil: null });
    },
    snoozeRevision(id) {
      findRecord(state.topics, id);
      edit('topics', id, { revisionFlag: false, revisionSnoozedUntil: now() + 3 * DAY });
    },
    recordRevision(id) {
      const topic = findRecord(state.topics, id);
      if (topic.completedAt === null) throw new RangeError('Mark this chapter prepared first.');
      edit('topics', id, { revisionFlag: false, revisionSnoozedUntil: null, lastReviewedAt: now() });
    },
    removeTopic: (id) => remove('topics', id),
    setDailyBudget(minutes) {
      if (!BUDGETS.includes(minutes)) throw new RangeError('Select a supported daily study budget.');
      if (minutes !== state.dailyBudgetMinutes) commit({ ...state, dailyBudgetMinutes: minutes });
    },
    importCbsePapers(codes) {
      const selected = [...new Set(codes)];
      const currentCodes = new Set(state.exams.map((exam) => exam.presetCode));
      const papers = selected.map((code) => {
        const paper = CBSE_PAPERS.find((candidate) => candidate.code === code);
        if (!paper) throw new RangeError('Unknown CBSE paper code.');
        return paper;
      });
      const added = papers.filter((paper) => !currentCodes.has(paper.code)).map((paper) => ({
        id: globalThis.crypto.randomUUID(),
        ...examFields(paper),
        presetCode: paper.code,
      }));
      if (added.length) commit({ ...state, exams: [...state.exams, ...added] });
      return added.map((exam) => exam.id);
    },
  };
}

function countdown(startsAt, now) {
  const total = Math.max(0, Math.floor((startsAt - now) / MINUTE));
  return { days: Math.floor(total / 1440), hours: Math.floor(total / 60) % 24, minutes: total % 60 };
}

function availableMinutes(now, nowDay, exam, budget, availableToday) {
  const examDay = dateStart(exam.date);
  if (nowDay === examDay) return Math.min(availableToday, Math.floor((exam.startsAt - now) / MINUTE));
  const today = Math.min(availableToday, Math.floor((nowDay + DAY - now) / MINUTE));
  const wholeDays = (examDay - nowDay) / DAY - 1;
  const examMorning = Math.min(budget, (exam.startsAt - examDay) / MINUTE);
  return today + wholeDays * budget + examMorning;
}

export function deriveDashboard(state, now = Date.now()) {
  const today = istDate(now);
  const todayStart = dateStart(today);
  const exams = state.exams.map((exam) => {
    const startsAt = timestamp(exam);
    return { ...exam, startsAt, status: startsAt > now ? 'upcoming' : 'started', countdown: countdown(startsAt, now) };
  }).sort((a, b) => a.startsAt - b.startsAt);
  const upcoming = exams.filter((exam) => exam.status === 'upcoming');
  const topicsByExam = new Map(exams.map((exam) => [exam.id, []]));
  state.topics.forEach((topic) => topicsByExam.get(topic.examId)?.push(topic));
  const subjects = exams.map((exam) => {
    const topics = topicsByExam.get(exam.id).map((topic) => ({
      ...topic, minutesStudied: loggedMinutes(topic), remainingMinutes: remainingMinutes(topic),
    })).sort((a, b) => a.targetDate.localeCompare(b.targetDate));
    const pending = topics.filter((topic) => topic.completedAt === null);
    const completedCount = topics.length - pending.length;
    return {
      examId: exam.id,
      subject: exam.subject,
      topics,
      completedCount,
      totalCount: topics.length,
      progressPercent: topics.length ? Math.round(100 * completedCount / topics.length) : null,
      pendingMinutes: pending.reduce((sum, topic) => sum + topic.remainingMinutes, 0),
    };
  });
  const minutesByExam = new Map(subjects.map((subject) => [subject.examId, subject.pendingMinutes]));
  const loggedTodayMinutes = state.topics.reduce((sum, topic) =>
    sum + (topic.studyLog ?? []).filter((entry) => entry.date === today)
      .reduce((total, entry) => total + entry.minutes, 0), 0);
  const completedTodayMinutes = state.topics
    .filter((topic) => topic.completedAt !== null && istDate(topic.completedAt) === today)
    .reduce((sum, topic) => sum + (topic.completionMinutes ?? topic.minutes), loggedTodayMinutes);
  const budget = state.dailyBudgetMinutes;
  const availableBudget = Math.max(0, budget - completedTodayMinutes);
  const warnings = [];
  const candidates = [];
  let cumulativePending = 0;
  for (const [index, exam] of upcoming.entries()) {
    const next = upcoming[index + 1];
    if (next && next.startsAt - exam.startsAt <= 3 * DAY) {
      warnings.push({
        type: 'close-exams', examIds: [exam.id, next.id],
        message: `${exam.subject} and ${next.subject} start within 72 hours of each other.`,
      });
    }
    const pendingMinutes = minutesByExam.get(exam.id);
    cumulativePending += pendingMinutes;
    const capacity = availableMinutes(now, todayStart, exam, budget, availableBudget);
    if (pendingMinutes && cumulativePending > capacity) {
      warnings.push({
        type: 'workload', examIds: [exam.id], shortfallMinutes: cumulativePending - capacity,
        message: `Your pending topics through ${exam.subject} need ${cumulativePending - capacity} more study minutes before the paper.`,
      });
    }
    const calendarDays = (dateStart(exam.date) - todayStart) / DAY;
    for (const topic of topicsByExam.get(exam.id)) {
      if (topic.completedAt !== null) continue;
      const overdue = topic.targetDate < today;
      if (overdue) {
        warnings.push({
          type: 'overdue-topic', examIds: [exam.id], topicId: topic.id,
          message: `${topic.title} in ${exam.subject} is past its target date.`,
        });
      }
      candidates.push({
        exam, topic,
        deadline: Math.min(dateStart(topic.targetDate) + DAY, exam.startsAt),
        pressure: pendingMinutes / Math.max(1, calendarDays),
        reason: overdue ? 'Overdue target' : topic.targetDate === today ? 'Target is today' :
          calendarDays === 0 ? 'Exam is today' :
          `Exam in ${calendarDays} ${calendarDays === 1 ? 'day' : 'days'}`,
      });
    }
  }
  candidates.sort((a, b) => a.deadline - b.deadline || b.pressure - a.pressure || a.exam.startsAt - b.exam.startsAt);
  const recommendations = [];
  let scheduledMinutes = 0;
  for (const { exam, topic, reason } of candidates) {
    const needed = remainingMinutes(topic);
    const remaining = Math.min(
      availableBudget - scheduledMinutes,
      Math.floor((Math.min(exam.startsAt, todayStart + DAY) - now) / MINUTE) - scheduledMinutes,
    );
    if (remaining <= 0 || (scheduledMinutes > 0 && needed > remaining)) continue;
    const minutes = Math.min(needed, remaining);
    recommendations.push({
      examId: exam.id, subject: exam.subject, topicId: topic.id, title: topic.title,
      minutes, partial: minutes < needed, reason, resumed: loggedMinutes(topic) > 0,
      remainingMinutes: needed,
    });
    scheduledMinutes += minutes;
    if (scheduledMinutes === availableBudget) break;
  }
  return {
    today, exams, nextExam: upcoming[0] ?? null,
    milestones: [...state.milestones].sort((a, b) => timestamp(a) - timestamp(b)),
    subjects, warnings, recommendations, completedTodayMinutes, loggedTodayMinutes,
    pendingTopicCount: candidates.length, scheduledMinutes,
  };
}

const icsDate = (date) => date.replaceAll('-', '');
const icsTime = (time) => new Date(time).toISOString().replace(/[-:]|\.\d{3}/g, '');
const icsText = (text) => text.replaceAll('\\', '\\\\').replace(/\r\n|[\r\n]/g, '\\n')
  .replaceAll(',', '\\,').replaceAll(';', '\\;');

function foldLine(line) {
  const encoder = new TextEncoder();
  let folded = '';
  let bytes = 0;
  for (const char of line) {
    const width = encoder.encode(char).length;
    if (bytes + width > 75) {
      folded += '\r\n ';
      bytes = 1;
    }
    folded += char;
    bytes += width;
  }
  return folded;
}

function calendarFile(events, now) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Boardline//Board Exam Planner//EN', 'CALSCALE:GREGORIAN'];
  for (const event of events) {
    lines.push('BEGIN:VEVENT', 'UID:' + event.id + '@boardline', 'DTSTAMP:' + icsTime(now));
    if (event.startsAt !== undefined) {
      lines.push('DTSTART:' + icsTime(event.startsAt));
      if (event.endsAt !== undefined) lines.push('DTEND:' + icsTime(event.endsAt));
    } else {
      lines.push('DTSTART;VALUE=DATE:' + icsDate(event.date));
      lines.push('DTEND;VALUE=DATE:' + icsDate(istDate(dateStart(event.date) + DAY)));
    }
    lines.push('SUMMARY:' + icsText(event.summary));
    if (event.description) lines.push('DESCRIPTION:' + icsText(event.description));
    lines.push('END:VEVENT');
  }
  return lines.concat('END:VCALENDAR').map(foldLine).join('\r\n') + '\r\n';
}

export function buildCalendarFile(state, now = Date.now()) {
  const schedule = [
    ...state.exams.map((exam) => ({ ...exam, summary: exam.subject + ' exam' })),
    ...state.milestones.map((event) => ({ ...event, summary: MILESTONE_TYPES[event.type] + ' – ' + event.title })),
  ].sort((a, b) => timestamp(a) - timestamp(b));
  return calendarFile(schedule.map((event) =>
    event.time ? { ...event, startsAt: timestamp(event) } : event), now);
}

export function scheduleStudyBlocks(dashboard, { startTime, gapMinutes = 0 }, now = Date.now()) {
  if (!Number.isSafeInteger(gapMinutes) || gapMinutes < 0 || gapMinutes >= 1440) {
    throw new RangeError('Enter a valid break duration in minutes.');
  }
  const today = readDate(dashboard.today);
  let startsAt = timestamp({ date: today, time: readTime(startTime) });
  if (startsAt < Math.floor(now / MINUTE) * MINUTE) {
    throw new RangeError('Choose a study start time that has not passed.');
  }
  const examsById = new Map(dashboard.exams.map((exam) => [exam.id, exam]));
  return dashboard.recommendations.map((block) => {
    const endsAt = startsAt + block.minutes * MINUTE;
    const exam = examsById.get(block.examId);
    if (endsAt > Math.min(exam.startsAt, dateStart(today) + DAY)) {
      throw new RangeError('Choose an earlier start time or shorter breaks so the plan fits today before the exams.');
    }
    const summary = (block.resumed ? 'Continue ' : block.partial ? 'Start ' : 'Study ') + block.title + ' · ' + block.subject;
    const description = block.partial ? 'Partial study session from Boardline.' : 'Study session from Boardline.';
    const params = new URLSearchParams({
      action: 'TEMPLATE',
      text: summary,
      dates: icsTime(startsAt) + '/' + icsTime(endsAt),
      stz: 'Asia/Kolkata',
      etz: 'Asia/Kolkata',
      details: description,
    });
    const event = {
      ...block, id: 'study-' + today + '-' + block.topicId, startsAt, endsAt,
      summary, description,
      googleCalendarUrl: 'https://calendar.google.com/calendar/r/eventedit?' + params,
    };
    startsAt = endsAt + gapMinutes * MINUTE;
    return event;
  });
}

export function buildStudyCalendarFile(blocks, now = Date.now()) {
  return calendarFile(blocks, now);
}
