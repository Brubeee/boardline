import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateStudyDraft } from './boardline-ai.mjs';
import { assembleTimetable, buildDefaultSessions, readDayPlan, revisionStatus, saveDayPlan, timeBlocks } from './boardline-day.mjs';
import { CBSE_PAPERS, createBoardlineStore } from './boardline.mjs';
import { syllabusDraft } from './boardline-syllabus.mjs';

const date = '2026-12-05';
const now = Date.parse(date + 'T15:00:00+05:30');
const sample = [
  { id: 'a', title: 'Light', subject: 'Science', kind: 'study', preferredMinutes: 35, targetDate: '2027-02-20' },
  { id: 'b', title: 'Matrices', subject: 'Mathematics', kind: 'revision', preferredMinutes: 20, targetDate: '2027-03-06' },
];

function storage() {
  const map = new Map();
  return { getItem: (key) => map.get(key) ?? null, setItem: (key, value) => map.set(key, value) };
}

test('both CBSE classes have dated papers, distinct codes, and a chapter checklist for every preset', () => {
  assert.equal(new Set(CBSE_PAPERS.map((paper) => paper.code)).size, CBSE_PAPERS.length);
  assert.ok(CBSE_PAPERS.filter((paper) => paper.grade === 10).length > 10);
  assert.ok(CBSE_PAPERS.filter((paper) => paper.grade === 12).length > 15);
  for (const paper of CBSE_PAPERS) {
    assert.match(paper.date, /^2027-0[234]-\d{2}$/);
    const chapters = syllabusDraft({ ...paper, presetCode: paper.code, id: 'exam' }, date);
    assert.ok(chapters.length >= 3, paper.subject);
    assert.ok(chapters.every(({ targetDate }) => targetDate < paper.date));
  }
});

test('checklist marks prior preparation without logging time and revisions can be flagged, dismissed and recorded', () => {
  let clock = now;
  const store = createBoardlineStore({ storage: storage(), now: () => clock });
  const [examId] = store.importCbsePapers(['12:041']);
  const topicId = store.addTopic(examId, { title: 'Matrices', targetDate: '2027-02-01' });
  store.setPreparedTopics(examId, [topicId]);
  assert.equal(store.getSnapshot().topics[0].completionMinutes, 0);
  assert.equal(store.getSnapshot().exams[0].readinessCheckedAt, clock);
  const exam = { startsAt: Date.parse('2027-03-09T10:30:00+05:30') };
  clock += 8 * 86_400_000;
  assert.equal(revisionStatus(store.getSnapshot().topics[0], exam, clock), 'suggested');
  store.snoozeRevision(topicId);
  assert.equal(revisionStatus(store.getSnapshot().topics[0], exam, clock), '');
  store.setRevisionFlag(topicId);
  assert.equal(revisionStatus(store.getSnapshot().topics[0], exam, clock), 'flagged');
  store.recordRevision(topicId);
  assert.equal(revisionStatus(store.getSnapshot().topics[0], exam, clock), '');
});

test('a timetable fits the selected minutes, saves locally, and keeps event identities when regenerated', () => {
  const sessions = buildDefaultSessions(sample, 45);
  const plan = assembleTimetable(date, '18:00', 45, sample, sessions);
  assert.equal(plan.omitted, 0);
  assert.equal(plan.blocks.filter(({ kind }) => kind === 'break').length, 1);
  assert.equal(plan.blocks.reduce((total, block) => total + block.minutes, 0), 45);
  const times = timeBlocks(plan);
  assert.equal(times[0].startsAt, Date.parse(date + 'T18:00:00+05:30'));
  assert.equal(times.at(-1).endsAt, Date.parse(date + 'T18:45:00+05:30'));
  assert.throws(() => timeBlocks({ ...plan, startTime: '23:45' }), /past midnight/);
  const local = storage();
  saveDayPlan(plan, local);
  assert.deepEqual(readDayPlan(date, local), plan);
  const changed = assembleTimetable(date, '19:00', 45, sample, sessions, plan);
  for (const block of plan.blocks.filter(({ topicId }) => topicId)) {
    assert.equal(changed.blocks.find(({ topicId }) => topicId === block.topicId).id, block.id);
  }
});

test('AI timetable validation limits study time and prevents invented topics', async () => {
  const input = { mode: 'day-plan', budget: 30, topics: sample };
  const valid = { sessions: [{ topicId: 'a', minutes: 15, focus: 'Draw a ray diagram' }, { topicId: 'b', minutes: 15, focus: 'Multiply two matrices' }] };
  assert.deepEqual(await generateStudyDraft(input, async () => valid), valid);
  await assert.rejects(generateStudyDraft(input, async () => ({
    sessions: [{ topicId: 'c', minutes: 15, focus: 'Other topic' }],
  })), /unknown/);
  await assert.rejects(generateStudyDraft(input, async () => ({
    sessions: [{ topicId: 'a', minutes: 32, focus: 'Draw diagrams' }],
  })), /exceeded/);
});
