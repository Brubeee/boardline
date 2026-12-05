import { DAY_BUDGETS, revisionStatus, timeBlocks } from './boardline-day.mjs';

export function getStudyChoices(dashboard, now = Date.now()) {
  const exams = new Map(dashboard.exams.filter((exam) => exam.startsAt > now).map((exam) => [exam.id, exam]));
  return dashboard.subjects.flatMap((subject) => {
    const exam = exams.get(subject.examId);
    if (!exam) return [];
    return subject.topics.map((topic) => {
      const prepared = topic.completedAt !== null;
      return {
        id: topic.id, examId: exam.id, title: topic.title, subject: exam.subject,
        kind: prepared ? 'revision' : 'study', status: prepared ? revisionStatus(topic, exam, now) : '',
        targetDate: topic.targetDate, preferredMinutes: prepared ? 20 : Math.max(5, Math.min(75, topic.remainingMinutes)),
      };
    });
  });
}

export function suggestedChoices(choices, recommendations, budget = 90) {
  const pending = new Map(choices.filter((topic) => topic.kind === 'study').map((topic) => [topic.id, topic]));
  const urgent = choices.filter((topic) => topic.status === 'flagged' || topic.status === 'suggested');
  const ordered = [...urgent, ...recommendations.map(({ topicId }) => pending.get(topicId)).filter(Boolean),
    ...pending.values(), ...choices.filter((topic) => topic.kind === 'revision')];
  const checked = new Set();
  let estimate = 0;
  for (const item of ordered) {
    if (checked.has(item.id)) continue;
    if (checked.size && estimate + 10 > budget) break;
    checked.add(item.id);
    estimate += item.preferredMinutes + 5;
  }
  return checked;
}

export function plannerView({ state, dash, choices, selected, filter, plan, budget, startTime, busy, escape, button, humanTime }) {
  if (!state.exams.length) return `<section class="planner-card setup-card"><div><h2>Start with your subjects</h2>
    <p>Pick your CBSE papers to get the exam dates and chapter lists. Then tell Boardline what you’ve already prepared.</p></div>
    <div class="action-row">${button('Choose CBSE subjects', 'import', '', 'solid')}${button('Add another subject', 'add-exam')}</div></section>`;
  const waiting = state.exams.some((exam) => !exam.readinessCheckedAt && choices.some((item) => item.examId === exam.id));
  const setup = waiting ? `<div class="planner-strip"><p><strong>What have you already prepared?</strong> Check your chapters to get a more useful plan.</p>
    ${button('Check chapters', 'check-chapters', '', 'outline')}</div>` : '';
  const filtered = choices.filter((item) => filter === 'selected' ? selected.has(item.id) : filter === 'all' || item.kind === filter);
  const groups = new Map();
  for (const item of filtered) {
    if (!groups.has(item.examId)) groups.set(item.examId, []);
    groups.get(item.examId).push(item);
  }
  const list = Array.from(groups.values()).map((group) => `<fieldset class="choice-group"><legend>${escape(group[0].subject)}</legend>
    ${group.map((item) => `<label class="check chapter-choice"><input type="checkbox" name="day-topic" value="${item.id}" ${selected.has(item.id) ? 'checked' : ''}>
      <span>${escape(item.title)}${item.kind === 'revision' ? `<small>${item.status === 'suggested' ? 'Revision suggested' : item.status === 'flagged' ? 'Flagged for revision' : 'Revision'}</small>` : ''}</span></label>`).join('')}</fieldset>`).join('');
  const chooser = choices.length ? `<div class="topic-toolbar"><div class="mode-switch" aria-label="Filter chapters">
    ${[['selected', 'Selected'], ['study', 'To study'], ['revision', 'Revision'], ['all', 'All chapters']].map(([id, label]) =>
      `<button type="button" data-action="filter-chapters" data-id="${id}" aria-pressed="${id === filter}">${label}</button>`).join('')}</div>
    ${button('Suggest chapters', 'suggest-chapters', '', 'quiet')}</div>
    <div class="chapter-choices">${list || '<p class="subtle chapter-empty">No chapters here. Choose another filter.</p>'}</div>` :
    `<p class="subtle">Add chapters to an upcoming subject to start planning.</p><a href="#prep" class="outline">Open subjects</a>`;
  return `${setup}<div class="planning-grid"><section class="planner-card composer" aria-labelledby="compose-title">
      <div class="section-head"><div><h2 id="compose-title">What will you study?</h2><p id="selection-count">${selected.size} chapter${selected.size === 1 ? '' : 's'} selected</p></div></div>
      ${chooser}
      <form id="plan-composer" class="compose-form"><div class="compose-settings">
        <label class="field">Start time <span class="timezone">IST</span><input type="time" id="plan-start" name="start" value="${escape(startTime)}" required></label>
        <label class="field">Time available <select id="plan-budget" name="budget">${DAY_BUDGETS.map((value) =>
          `<option value="${value}" ${value === budget ? 'selected' : ''}>${value >= 60 && value % 60 === 0 ? value / 60 + ' hr' : value + ' min'}</option>`).join('')}</select></label>
      </div><button type="submit" class="solid compose-button" ${busy || !choices.length ? 'disabled' : ''}>${busy ? 'Building timetable…' : 'Build my timetable'} <span aria-hidden="true">↗</span></button></form>
    </section><section class="planner-card timetable-card" id="timetable" aria-labelledby="timetable-title">${timetable(plan, escape, button, humanTime)}</section></div>`;
}

function timetable(plan, escape, button, humanTime) {
  if (!plan?.blocks.length) return `<h2 id="timetable-title">Today’s timetable</h2>
    <p class="subtle">Select chapters and choose how long you have. Your editable study blocks will appear here.</p>`;
  let timed;
  let warning = '';
  try { timed = timeBlocks(plan); }
  catch (error) { timed = plan.blocks; warning = error.message; }
  const total = plan.blocks.reduce((sum, block) => sum + block.minutes, 0);
  if (!warning && total > plan.budget) warning = `This timetable is ${total - plan.budget} min longer than your available time.`;
  return `<div class="section-head"><div><h2 id="timetable-title">Today’s timetable</h2>
    <p>${total} min · ${plan.source === 'ai' ? 'AI-assisted plan' : 'Chapter plan'}</p></div></div>
    ${warning ? `<p role="status" class="plan-warning">${escape(warning)}</p>` : ''}
    ${plan.omitted ? `<p class="subtle">${plan.omitted} selected chapter${plan.omitted === 1 ? ' needs' : 's need'} more time.</p>` : ''}
    <ol class="timetable">${timed.map((block, index) => `<li data-row-id="${block.id}" class="timetable-row ${block.kind === 'break' ? 'break-row' : ''}">
      <div class="block-time">${Number.isFinite(block.startsAt) ? `${humanTime.format(block.startsAt)}–${humanTime.format(block.endsAt)}` : ''}</div>
      <div class="block-copy"><p class="row-title">${escape(block.title)}</p>
      ${block.subject ? `<p class="row-meta">${escape(block.subject)} · ${block.kind === 'revision' ? 'Revision' : 'Study'}${block.finished ? ' · Done' : ''}</p>` : ''}
      ${block.focus ? `<p class="focus-note">${escape(block.focus)}</p>` : ''}</div>
      <div class="action-row block-actions">${button('Edit', 'edit-block', block.id, 'quiet')}
      ${index > 0 ? button('Move up ↑', 'move-block', block.id, 'quiet') : ''}
      ${block.topicId && !block.finished ? button('Study steps', 'session', block.id, 'quiet') + button('Done', 'done-block', block.id, 'outline') : ''}</div></li>`).join('')}</ol>
    <div class="action-row timetable-actions">${button('Add timetable to Google Calendar', 'add-day-calendar', '', 'solid')}
    ${button('Add break', 'add-break', '', 'quiet')}</div>`;
}
