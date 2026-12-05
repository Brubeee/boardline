import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateStudyDraft } from './boardline-ai.mjs';
import {
  CBSE_PRESET, buildCalendarFile, buildStudyCalendarFile, createBoardlineStore,
  deriveDashboard, getStudyResources, scheduleStudyBlocks,
} from './boardline.mjs';

const initialTime = Date.parse('2027-02-16T09:00:00+05:30');

function setup(start = initialTime) {
  const data = new Map();
  const storage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); },
  };
  let now = start;
  const options = { storage, now: () => now };
  const store = createBoardlineStore(options);
  return {
    store, storage, reload: () => createBoardlineStore(options),
    advanceTo: (date) => { now = Date.parse(date); },
    dashboard: () => deriveDashboard(store.getSnapshot(), now),
  };
}

test('exam and milestone edits, topic completion, budget, and deletes survive reload', () => {
  const { store, reload } = setup();
  const updates = [];
  const unsubscribe = store.subscribe(() => updates.push(store.getSnapshot()));
  const examId = store.addExam({ subject: ' History ', date: '2027-02-20', time: '10:30' });
  assert.equal(updates[0].exams[0].subject, 'History');
  const milestone = store.addMilestone({ type: 'admit-card', title: 'Collect card', date: '2027-02-18' });
  const topic = store.addTopic(examId, { title: 'Early history', targetDate: '2027-02-17' });
  store.updateExam(examId, { subject: 'World history' });
  store.updateMilestone(milestone, { time: '14:30' });
  store.updateTopic(topic, { minutes: 35 });
  store.setTopicDone(topic, true);
  store.setDailyBudget(45);
  const saved = reload().getSnapshot();
  assert.equal(saved.exams[0].subject, 'World history');
  assert.equal(saved.milestones[0].time, '14:30');
  assert.equal(saved.topics[0].minutes, 35);
  assert.equal(saved.topics[0].completedAt, initialTime);
  assert.equal(saved.dailyBudgetMinutes, 45);
  unsubscribe();
  const count = updates.length;
  store.removeExam(examId);
  store.removeMilestone(milestone);
  assert.deepEqual(reload().getSnapshot(), { exams: [], milestones: [], topics: [], dailyBudgetMinutes: 45 });
  assert.equal(updates.length, count);
});

test('invalid form data and failed writes preserve the previous snapshot', () => {
  const { store, storage } = setup();
  const before = store.getSnapshot();
  assert.throws(() => store.addExam({ subject: 'Maths', date: '2027-02-29', time: '10:30' }), /valid date/);
  assert.throws(() => store.addExam({ subject: 'Science', date: '2027-02-20', time: '24:00' }), /valid time/);
  assert.throws(() => store.addMilestone({ title: 'Invalid', date: '2027-02-19', type: 'constructor' }), /milestone type/);
  assert.throws(() => store.setDailyBudget(10), /supported/);
  assert.throws(() => store.addTopic('missing', { title: 'Test', targetDate: '2027-02-16' }), /no longer exists/);
  storage.setItem = () => { throw new Error('Storage is full'); };
  assert.throws(() => store.setDailyBudget(60), /Storage is full/);
  assert.equal(store.getSnapshot(), before);
});

test('the verified preset has five papers and repeated imports preserve edits and topics', () => {
  const { store, reload } = setup();
  assert.deepEqual(CBSE_PRESET.map(({ code, date, time }) => [code, date, time]), [
    ['041', '2027-02-17', '10:30'], ['241', '2027-02-17', '10:30'], ['086', '2027-02-22', '10:30'],
    ['184', '2027-02-26', '10:30'], ['087', '2027-03-08', '10:30'],
  ]);
  const [id] = store.importCbsePapers(['041', '041']);
  store.updateExam(id, { subject: 'Maths' });
  store.addTopic(id, { title: 'Triangles', targetDate: '2027-02-16' });
  assert.deepEqual(store.importCbsePapers(['041']), []);
  assert.throws(() => store.importCbsePapers(['086', 'unknown']), /Unknown CBSE paper/);
  assert.equal(store.getSnapshot().exams.length, 1);
  assert.equal(reload().getSnapshot().exams[0].subject, 'Maths');
  assert.equal(reload().getSnapshot().topics[0].examId, id);
});

test('countdown and rollover follow IST while milestones sort chronologically', () => {
  const { store, dashboard, advanceTo } = setup();
  const [math, science] = store.importCbsePapers(['041', '086']);
  store.addTopic(math, { title: 'Fractions', targetDate: '2027-02-17' });
  const result = store.addMilestone({ type: 'result', title: 'Result', date: '2027-05-01' });
  const practical = store.addMilestone({ type: 'practical', title: 'Lab', date: '2027-02-17', time: '11:30' });
  assert.deepEqual(dashboard().nextExam.countdown, { days: 1, hours: 1, minutes: 30 });
  assert.deepEqual(dashboard().milestones.map((item) => item.id), [practical, result]);
  advanceTo('2027-02-17T00:01:00+05:30');
  assert.equal(dashboard().today, '2027-02-17');
  assert.equal(dashboard().recommendations[0].reason, 'Target is today');
  advanceTo('2027-02-17T10:30:00+05:30');
  assert.equal(dashboard().exams[0].status, 'started');
  assert.equal(dashboard().nextExam.id, science);
  assert.equal(dashboard().pendingTopicCount, 0);
});

test('Today fits the budget, promotes pending work, and supports reopening', () => {
  const { store, dashboard, advanceTo } = setup();
  const [math, science] = store.importCbsePapers(['041', '086']);
  const a = store.addTopic(math, { title: 'Polynomials', targetDate: '2027-02-15', minutes: 30 });
  const b = store.addTopic(math, { title: 'Triangles', targetDate: '2027-02-16', minutes: 30 });
  const c = store.addTopic(science, { title: 'Electricity', targetDate: '2027-02-17', minutes: 50 });
  assert.deepEqual(dashboard().recommendations.map((item) => item.topicId), [a, b]);
  assert.equal(dashboard().warnings.some((item) => item.type === 'overdue-topic'), true);
  store.setTopicDone(a, true);
  assert.equal(dashboard().subjects[0].progressPercent, 50);
  assert.equal(dashboard().recommendations[0].topicId, b);
  assert.equal(dashboard().completedTodayMinutes, 30);
  store.setTopicDone(a, false);
  assert.equal(dashboard().subjects[0].progressPercent, 0);
  assert.equal(dashboard().completedTodayMinutes, 0);
  store.setDailyBudget(30);
  store.setTopicDone(a, true);
  assert.equal(dashboard().recommendations.length, 0);
  advanceTo('2027-02-17T08:00:00+05:30');
  assert.equal(dashboard().completedTodayMinutes, 0);
  store.setTopicDone(b, true);
  store.setDailyBudget(60);
  assert.deepEqual(dashboard().recommendations.map(({ topicId, minutes, partial }) => [topicId, minutes, partial]), [[c, 30, true]]);
});

test('warnings detect exactly 72 hours and combined workload without double counting completed time', () => {
  const { store, dashboard } = setup();
  const math = store.addExam({ subject: 'Maths', date: '2027-02-16', time: '09:45' });
  const science = store.addExam({ subject: 'Science', date: '2027-02-19', time: '09:45' });
  const english = store.addExam({ subject: 'English', date: '2027-02-22', time: '09:46' });
  const done = store.addTopic(math, { title: 'Done', targetDate: '2027-02-16', minutes: 60 });
  store.setTopicDone(done, true);
  const soon = store.addTopic(math, { title: 'One more', targetDate: '2027-02-16', minutes: 30 });
  store.addTopic(science, { title: 'Large backlog', targetDate: '2027-02-17', minutes: 300 });
  assert.deepEqual(dashboard().warnings.filter((item) => item.type === 'close-exams').map((item) => item.examIds), [[math, science]]);
  assert.equal(dashboard().warnings.find((item) => item.type === 'workload').examIds[0], science);
  assert.equal(dashboard().recommendations[0].topicId, soon);
  assert.equal(dashboard().subjects.find((item) => item.examId === english).progressPercent, null);
});

test('resource links match the paper variant and manual subjects receive a labeled search', () => {
  for (const paper of CBSE_PRESET) {
    const resources = getStudyResources({ ...paper, presetCode: paper.code });
    assert.ok(resources.some((item) => item.type === 'video'));
    assert.ok(resources.some((item) => item.url.endsWith('-SQP.pdf')));
    assert.ok(resources.some((item) => item.url.endsWith('-MS.pdf')));
    for (const item of resources) assert.equal(new URL(item.url).protocol, 'https:');
  }
  assert.match(getStudyResources({ subject: 'Maths', presetCode: '241' })[1].url, /MathsBasic-SQP/);
  assert.match(getStudyResources({ subject: 'Maths', presetCode: '041' })[1].url, /MathsStandard-SQP/);
  const [search] = getStudyResources({ subject: 'Art & Design' });
  assert.equal(search.type, 'search');
  assert.equal(new URL(search.url).searchParams.get('search_query'), 'Art & Design board exam chapter lessons');
});

test('exam exports preserve IST times, all-day dates, escaping, and UTF-8 folding', () => {
  const { store } = setup();
  store.importCbsePapers(['086']);
  store.addMilestone({ type: 'admit-card', title: 'Collect, file; and check\\sign\nBring ID', date: '2027-02-19' });
  store.addMilestone({ type: 'practical', title: 'परीक्षा'.repeat(20), date: '2027-02-20', time: '14:00' });
  const file = buildCalendarFile(store.getSnapshot(), initialTime);
  assert.match(file, /DTSTART:20270222T050000Z\r\n/);
  assert.match(file, /DTSTART:20270220T083000Z\r\n/);
  assert.match(file, /DTSTART;VALUE=DATE:20270219\r\nDTEND;VALUE=DATE:20270220/);
  assert.ok(file.replaceAll('\r\n ', '').includes('Collect\\, file\\; and check\\\\sign\\nBring ID'));
  assert.ok(file.replaceAll('\r\n ', '').includes('परीक्षा'.repeat(20)));
  for (const line of file.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, line);
});

test('study sessions export consecutive Google events and a matching calendar file', () => {
  const { store, dashboard } = setup();
  const [math] = store.importCbsePapers(['041']);
  store.addTopic(math, { title: 'Real numbers', targetDate: '2027-02-16', minutes: 30 });
  store.addTopic(math, { title: 'Triangles', targetDate: '2027-02-16', minutes: 30 });
  const blocks = scheduleStudyBlocks(dashboard(), { startTime: '17:30', gapMinutes: 5 }, initialTime);
  assert.equal(blocks.length, 2);
  assert.equal(blocks[1].startsAt - blocks[0].endsAt, 5 * 60_000);
  const url = new URL(blocks[0].googleCalendarUrl);
  assert.equal(url.hostname, 'calendar.google.com');
  assert.equal(url.searchParams.get('action'), 'TEMPLATE');
  assert.equal(url.searchParams.get('dates'), '20270216T120000Z/20270216T123000Z');
  assert.equal(url.searchParams.get('stz'), 'Asia/Kolkata');
  const output = buildStudyCalendarFile(blocks, initialTime);
  assert.match(output, /DTSTART:20270216T120000Z\r\nDTEND:20270216T123000Z/);
  assert.match(output, /DTSTART:20270216T123500Z\r\nDTEND:20270216T130500Z/);
  assert.throws(() => scheduleStudyBlocks(dashboard(), { startTime: '08:45' }, initialTime), /passed/);
  assert.throws(() => scheduleStudyBlocks(dashboard(), { startTime: '23:30' }, initialTime), /earlier start/);
  store.updateExam(math, { date: '2027-02-16', time: '10:30' });
  assert.throws(() => scheduleStudyBlocks(dashboard(), { startTime: '10:15' }, initialTime), /earlier start/);
});

test('unfinished time carries forward across reload and midnight without double counting', () => {
  const { store, reload, advanceTo, dashboard } = setup();
  const [examId] = store.importCbsePapers(['041']);
  const topicId = store.addTopic(examId, { title: 'Triangles', targetDate: '2027-02-17', minutes: 60 });
  store.logStudyMinutes(topicId, 30);
  assert.equal(reload().getSnapshot().topics[0].studyLog[0].minutes, 30);
  assert.equal(dashboard().completedTodayMinutes, 30);
  advanceTo('2027-02-17T09:00:00+05:30');
  assert.equal(dashboard().recommendations[0].remainingMinutes, 30);
  assert.equal(dashboard().recommendations[0].resumed, true);
  assert.equal(dashboard().completedTodayMinutes, 0);
  store.logStudyMinutes(topicId, 30);
  assert.equal(dashboard().recommendations[0].remainingMinutes, 15);
  store.setTopicDone(topicId, true);
  assert.equal(dashboard().completedTodayMinutes, 30);
  assert.equal(dashboard().subjects[0].progressPercent, 100);
  store.setTopicDone(topicId, false);
  assert.equal(dashboard().recommendations[0].resumed, true);
});

test('AI syllabus output is review-only and confirmed topics save atomically', async () => {
  const { store } = setup();
  const [examId] = store.importCbsePapers(['041']);
  const input = { mode: 'syllabus', subject: 'Maths', syllabus: 'Triangles\nProbability' };
  const draft = await generateStudyDraft(input, async ({ payload }) => {
    assert.deepEqual(payload, { subject: 'Maths', syllabus: input.syllabus });
    return { topics: [{ title: 'Triangles', minutes: 60 }, { title: 'triangles', minutes: 30 }, { title: 'Probability', minutes: 20 }] };
  });
  assert.equal(draft.topics.length, 2);
  assert.equal(store.getSnapshot().topics.length, 0);
  assert.throws(() => store.addTopics(examId, [...draft.topics.map((entry) => ({ ...entry, targetDate: '2027-02-16' })), { title: 'Broken' }]), /valid date/);
  assert.equal(store.getSnapshot().topics.length, 0);
  store.addTopics(examId, draft.topics.map((entry) => ({ ...entry, targetDate: '2027-02-16' })));
  assert.equal(store.getSnapshot().topics.length, 2);
});

test('AI session drafts fit the chosen time and reject invalid provider output', async () => {
  const input = { mode: 'session', subject: 'Maths', topic: 'Triangles', minutes: 25 };
  const steps = [{ title: 'Recall the theorem', minutes: 5 }, { title: 'Solve a proof', minutes: 20 }];
  assert.deepEqual(await generateStudyDraft(input, async () => ({ steps })), { steps });
  await assert.rejects(generateStudyDraft(input, async () => ({ steps: [steps[0]] })), /do not fit/);
  await assert.rejects(generateStudyDraft({ ...input, minutes: 200 }, async () => assert.fail()), /duration/);
});
