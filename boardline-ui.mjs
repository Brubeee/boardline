import {
  CBSE_DATE_SHEET, CBSE_PAPERS, createBoardlineStore, deriveDashboard, getStudyResources,
} from './boardline.mjs';
import { CBSE_DOCUMENTS } from './boardline-cbse.mjs';
import { createCalendarClient } from './boardline-calendar.mjs';
import { assembleTimetable, buildDefaultSessions, defaultStart, readDayPlan, revisionStatus, saveDayPlan, timeBlocks } from './boardline-day.mjs';
import { getStudyChoices, plannerView, suggestedChoices } from './boardline-planner-view.mjs';
import { geminiKey, readSyllabusInput, requestStudyDraft, saveSyllabusInput, setGeminiKey, validateGeminiKey } from './boardline-browser-ai.mjs?v=byok-1';
import { createMotion, sweepScene } from './boardline-motion.mjs';
import { syllabusDraft } from './boardline-syllabus.mjs';

const $ = (id) => document.getElementById(id);
const types = { practical: 'Practical', 'admit-card': 'Admit card release', 'pre-board': 'Pre-board', result: 'Result day' };
const store = createBoardlineStore();
const morph = createMotion($('particles'));
const timeZone = 'Asia/Kolkata';
const humanDate = new Intl.DateTimeFormat('en-IN', { timeZone, day: 'numeric', month: 'short', year: 'numeric' });
const humanTime = new Intl.DateTimeFormat('en-IN', { timeZone, hour: 'numeric', minute: '2-digit' });
const stamp = (date, time = '00:00') => Date.parse(date + 'T' + time + ':00+05:30');
const dateText = (date, time) => {
  const dateTime = stamp(date, time || '00:00');
  return humanDate.format(dateTime) + (time ? ' · ' + humanTime.format(dateTime) + ' IST' : '');
};
const escape = (value = '') => String(value).replace(/[&<>"']/g, (char) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[char]);
const currentView = () => ['today','schedule','prep','references'].find((name) => location.hash === '#' + name) ?? 'today';
const countdown = ({ days, hours, minutes }) => `${days}d ${hours}h ${minutes}m`;
const pages = {
  today: ['Make a plan<br>for today.', 'Choose what to study. Turn your chapters into a timetable you can actually follow.'],
  schedule: ['Exam dates.', 'Track papers, practicals and other school dates together.'],
  prep: ['Know what’s<br>left to study.', 'Check off prepared chapters and decide what needs another look.'],
  references: ['Before the<br>exam hall.', 'Official CBSE dates, syllabuses, sample papers and notices.'],
};
let state;
let dash;
let noticeTimer;
let activeForm;
let dialogSource;
let composer;
const calendarClient = createCalendarClient({ clientId: document.querySelector('meta[name="google-calendar-client-id"]')?.content });
if (calendarClient.isConfigured()) calendarClient.preload().catch(() => {});

function button(text, action, id = '', variant = 'outline') {
  if (/^(edit|delete)-/.test(action)) {
    const path = action.startsWith('edit')
      ? '<path d="m13.5 5.5 5 5M5 19l4.5-1 10-10a1.4 1.4 0 0 0 0-2l-1.5-1.5a1.4 1.4 0 0 0-2 0l-10 10L5 19Z"/>'
      : '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v6m4-6v6"/>';
    return `<button type="button" class="icon-button" data-action="${action}" data-id="${escape(id)}" aria-label="${text}" title="${text}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg></button>`;
  }
  return `<button type="button" class="${variant}" data-action="${action}" data-id="${escape(id)}">${escape(text)}</button>`;
}

function message(text) {
  const notice = $('notice');
  notice.textContent = text;
  notice.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { notice.hidden = true; }, 3500);
}

function renderHero(view) {
  const [title, description] = pages[view];
  $('hero-content').innerHTML = `<h1 id="hero-title">${title}</h1><p>${description}</p>`;
  $('hero-foot').innerHTML = view === 'today' ? `<span>${humanDate.format(stamp(dash.today))} · IST</span>
    <a href="#workspace">Study planner ↓</a>` : '';
}

function row(title, meta, actions = '', variant = '', key = '') {
  return `<div class="row ${variant}" ${key ? `data-row-id="${escape(key)}"` : ''}><div><p class="row-title">${escape(title)}</p><p class="row-meta">${escape(meta)}</p></div>
    <div class="action-row row-actions">${actions}</div></div>`;
}

function empty(title, text, actions) {
  return `<div class="empty"><h3>${title}</h3><p>${text}</p>${actions ? `<div class="action-row">${actions}</div>` : ''}</div>`;
}

function heading(title, text, actions = '') {
  return `<div class="section-head"><div><h2>${title}</h2>${text ? `<p>${text}</p>` : ''}</div><div class="action-row">${actions}</div></div>`;
}

function todayView() {
  const choices = getStudyChoices(dash);
  const selection = composer.selected ?? suggestedChoices(choices, dash.recommendations, composer.budget);
  const selected = new Set(choices.map(({ id }) => id).filter((id) => selection.has(id)));
  return plannerView({ state, dash, choices, selected, filter: composer.filter, plan: composer.plan,
    budget: composer.budget, startTime: composer.startTime, busy: composer.busy, escape, button, humanTime }) +
    `<div class="planner-strip resource-shortcut"><p>Looking for a sample paper, syllabus or admit card notice?</p><a class="outline" href="#references">Official CBSE resources ↗</a></div>`;
}

function scheduleView() {
  const examRows = dash.exams.map((exam) => row(exam.subject, dateText(exam.date, exam.time),
    `<strong class="count-text" data-exam-clock="${exam.id}" ${exam.status === 'started' ? 'data-started' : ''}>${exam.status === 'started' ? 'Started' : countdown(exam.countdown)}</strong>` +
    button('Edit', 'edit-exam', exam.id, 'quiet') + button('Delete', 'delete-exam', exam.id, 'quiet'), 'exam-row', exam.id)).join('');
  const milestones = dash.milestones.map((item) => row(item.title, types[item.type] + ' · ' + dateText(item.date, item.time),
    button('Edit', 'edit-milestone', item.id, 'quiet') + button('Delete', 'delete-milestone', item.id, 'quiet'), '', item.id)).join('');
  return heading('Your papers', '', button('Choose CBSE subjects', 'import') + button('Add exam', 'add-exam', '', 'solid')) +
    (examRows || empty('No exams yet', 'Add your subjects and exam dates to see a countdown for each paper.', '')) +
    `<section class="group"><div class="section-head"><h3>Important dates</h3>${button('Add date', 'add-milestone')}</div>
      ${milestones || '<p class="empty-line">No practicals, admit card dates, pre-boards or results added yet.</p>'}</section>`;
}

function prepView() {
  const subjects = dash.subjects.map((subject) => {
    const exam = state.exams.find((candidate) => candidate.id === subject.examId);
    const resources = getStudyResources(exam).map((item) =>
      `<a href="${escape(item.url)}" target="_blank" rel="noopener noreferrer">${escape(item.title)} ↗</a>`).join('');
    const topics = subject.topics.map((topic) => {
      const done = topic.completedAt !== null;
      const review = revisionStatus(topic, dash.exams.find((item) => item.id === exam.id));
      const meta = done ? (review === 'flagged' ? 'Flagged for revision' : review === 'suggested' ? 'Revision suggested' : 'Prepared') :
        `Target ${dateText(topic.targetDate)} · ${topic.remainingMinutes} min left`;
      return row(topic.title, meta,
        (!done ? button('Log time', 'log', topic.id, 'quiet') : '') +
        (done ? button(review ? 'Mark revised' : 'Flag for revision', review ? 'record-revision' : 'flag-revision', topic.id) +
          (review ? button('Dismiss', 'snooze-revision', topic.id, 'quiet') : '') :
          button('Mark prepared', 'complete', topic.id)) +
        button('Edit', 'edit-topic', topic.id, 'quiet') + button('Delete', 'delete-topic', topic.id, 'quiet'), '', topic.id);
    }).join('');
    return `<article class="subject"><div class="subject-head"><div><h3>${escape(subject.subject)}</h3>
      <p class="subtle">${subject.totalCount ? `${subject.completedCount} of ${subject.totalCount} topics done · ${subject.progressPercent}%` : 'No topics yet'}</p></div>
      <div class="action-row">${subject.totalCount ? button('Check prepared chapters', 'check-chapters', exam.id) : ''}${syllabusDraft(exam, dash.today, state.topics).length ? button('Load CBSE syllabus', 'load-syllabus', exam.id) : ''}${button('Add topic', 'add-topic', exam.id, 'quiet')}</div></div>
      ${subject.totalCount ? `<progress value="${subject.progressPercent}" max="100" data-subject-id="${exam.id}" aria-label="${escape(subject.subject)} progress"></progress>` : ''}
      <details><summary>View ${subject.totalCount} chapters and revision</summary>${topics}</details><details><summary>Study resources</summary><div class="links">${resources}</div></details></article>`;
  }).join('');
  return heading('Your subjects', '', button('Choose CBSE subjects', 'import', '', 'solid')) + (subjects ||
    empty('Start with your papers', 'Choose CBSE subjects to load the chapter lists automatically.', button('Choose CBSE subjects', 'import', '', 'solid')));
}

function referencesView() {
  return heading('Official documents', '') + `<div class="reference-grid">${CBSE_DOCUMENTS.map(({ title, detail, url }) =>
    `<a class="reference-link" href="${escape(url)}" target="_blank" rel="noopener noreferrer"><div>
      <h3>${escape(title)}</h3><p>${escape(detail)}</p></div><span aria-hidden="true">↗</span></a>`).join('')}</div>`;
}

function updateData() {
  state = store.getSnapshot();
  dash = deriveDashboard(state);
  if (composer?.date !== dash.today) {
    const plan = readDayPlan(dash.today);
    composer = { date: dash.today, plan, filter: 'selected', selected: plan?.selectedIds ? new Set(plan.selectedIds) : null,
      startTime: plan?.startTime ?? defaultStart(), budget: plan?.budget ?? state.dailyBudgetMinutes };
  }
}

function render() {
  const view = currentView();
  const hero = $('particles').parentElement;
  const changedView = hero.dataset.view !== view;
  const animate = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const positions = new Map();
  const progress = new Map();
  if (animate && !changedView) {
    $('workspace').querySelectorAll('[data-row-id]').forEach((item) => {
      positions.set(item.dataset.rowId, item.getBoundingClientRect().top);
    });
    $('workspace').querySelectorAll('progress[data-subject-id]').forEach((item) => {
      progress.set(item.dataset.subjectId, item.value);
    });
  }
  if (hero.dataset.view && changedView && animate) {
    sweepScene($('scene-transition'), view === 'today' || view === 'prep' ? '#f4f3ff' : '#3929ff');
  }
  hero.dataset.view = view;
  updateData();
  morph(view);
  document.querySelectorAll('[data-view]').forEach((link) => {
    if (link.dataset.view === view) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  renderHero(view);
  $('workspace').innerHTML = ({ today: todayView, schedule: scheduleView, prep: prepView, references: referencesView })[view]();
  if (animate) {
    const animated = $('workspace').querySelectorAll(changedView ? '.section-head, .row, .subject, .panel' : '[data-row-id]');
    Array.from(animated).slice(0, 16).forEach((item, index) => {
      const previous = positions.get(item.dataset.rowId);
      const offset = previous === undefined ? 12 : previous - item.getBoundingClientRect().top;
      if (!changedView && previous !== undefined && Math.abs(offset) < 2) return;
      item.animate(
        [{ opacity: previous === undefined ? .48 : 1, transform: `translateY(${offset}px)` },
          { opacity: 1, transform: 'none' }],
        { duration: 420, delay: changedView ? Math.min(index * 25, 145) : 0, easing: 'cubic-bezier(.2,.9,.3,1)', fill: 'backwards' });
    });
    $('workspace').querySelectorAll('progress[data-subject-id]').forEach((item) => {
      const previous = progress.get(item.dataset.subjectId);
      const final = item.value;
      if (previous === undefined || previous === final) return;
      item.value = previous;
      requestAnimationFrame(() => requestAnimationFrame(() => { if (item.isConnected) item.value = final; }));
    });
    if (changedView) {
      $('hero-content').animate([
        { opacity: 0, transform: 'translateY(22px)', clipPath: 'inset(14% 0 0 0)' },
        { opacity: 1, transform: 'none', clipPath: 'inset(0 0 0 0)' },
      ], { duration: 720, easing: 'cubic-bezier(.18,.75,.2,1)', fill: 'backwards' });
    }
  }
}

const field = (label, name, type, value = '', attrs = '') => `<div class="field"><label for="field-${name}">${label}</label>
  <input id="field-${name}" name="${name}" type="${type}" value="${escape(value ?? '')}" ${attrs}></div>`;

function dialog(title, content, submit, label = 'Save') {
  const modal = $('dialog');
  const replacing = modal.open;
  if (!modal.open) dialogSource = document.activeElement;
  activeForm = submit;
  $('dialog-body').innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${title}</h2>
    <button class="close" type="button" data-action="close" aria-label="Close">×</button></div>
    ${submit ? `<form id="active-form">${content}<p class="error" id="form-error" role="alert" hidden></p>
       <button type="submit" class="solid">${label}</button></form>` : content}`;
  if (!modal.open) modal.showModal();
  else if (replacing && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    $('dialog-body').animate([{ opacity: .45, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }],
      { duration: 250, easing: 'ease-out' });
  }
}

function examForm(exam) {
  dialog(exam ? 'Edit exam' : 'Add exam',
    field('Subject', 'subject', 'text', exam?.subject, 'required maxlength="120"') +
    `<div class="time-inputs">${field('Date', 'date', 'date', exam?.date || dash.today, 'required')}${field('Time (IST)', 'time', 'time', exam?.time || '10:30', 'required')}</div>`,
    (data) => exam ? store.updateExam(exam.id, Object.fromEntries(data)) : store.addExam(Object.fromEntries(data)));
}

function milestoneForm(item) {
  dialog(item ? 'Edit date' : 'Add important date',
    field('Title', 'title', 'text', item?.title, 'required maxlength="120"') +
    `<div class="field"><label for="milestone-kind">Type</label><select name="type" id="milestone-kind">
    ${Object.entries(types).map(([key, value]) => `<option value="${key}" ${item?.type === key ? 'selected' : ''}>${value}</option>`).join('')}</select></div>
    <div class="time-inputs">${field('Date', 'date', 'date', item?.date || dash.today, 'required')}${field('Time (IST), optional', 'time', 'time', item?.time)}</div>`,
    (data) => item ? store.updateMilestone(item.id, Object.fromEntries(data)) : store.addMilestone(Object.fromEntries(data)));
}

function topicForm(examId, topic) {
  dialog(topic ? 'Edit topic' : 'Add topic',
    field('Topic', 'title', 'text', topic?.title, 'required maxlength="180"') +
    `<div class="time-inputs">${field('Target date', 'targetDate', 'date', topic?.targetDate || dash.today, 'required')}
    ${field('Estimated minutes', 'minutes', 'number', topic?.minutes ?? 30, 'required min="1" max="1440"')}</div>`,
    (data) => {
      const topicInput = { ...Object.fromEntries(data), minutes: Number(data.get('minutes')) };
      return topic ? store.updateTopic(topic.id, topicInput) : store.addTopic(examId, topicInput);
    });
}

let pickedPapers = new Set();

function chooseSubjects(grade = 10) {
  const groups = new Map();
  for (const paper of CBSE_PAPERS.filter((paper) => paper.grade === grade)) {
    if (!groups.has(paper.group)) groups.set(paper.group, []);
    groups.get(paper.group).push(paper);
  }
  const groupsMarkup = Array.from(groups, ([name, papers]) => `<fieldset class="choice-group"><legend>${escape(name)}</legend>
    ${papers.map((paper) => {
      const added = state.exams.some((item) => item.presetCode === paper.code);
      return `<label class="check"><input type="checkbox" name="paper" value="${paper.code}" ${added || pickedPapers.has(paper.code) ? 'checked' : ''} ${added ? 'disabled' : ''}>
        <span><strong>${escape(paper.subject)}</strong><br><small>${paper.paperCode} · ${dateText(paper.date)}${added ? ' · Added' : ''}</small></span></label>`;
    }).join('')}</fieldset>`).join('');
  dialog('Choose your subjects', `<div class="mode-switch" aria-label="Choose a CBSE class">
      <button type="button" data-action="choose-class" data-id="10" aria-pressed="${grade === 10}">Class 10</button>
      <button type="button" data-action="choose-class" data-id="12" aria-pressed="${grade === 12}">Class 12</button></div>
      <div class="dialog-list catalog-list">${groupsMarkup}</div>
      <div class="action-row"><a href="${CBSE_DATE_SHEET.replace('#page=4', grade === 12 ? '#page=8' : '#page=4')}" target="_blank" rel="noopener noreferrer">Official date sheet ↗</a>
      ${button('Add a different subject', 'add-exam', '', 'quiet')}</div>`, () => {
    if (!pickedPapers.size) throw new Error('Select at least one subject.');
    const ids = store.importCbsePapers([...pickedPapers]);
    pickedPapers.clear();
    for (const item of store.getSnapshot().exams.filter((entry) => ids.includes(entry.id))) {
      store.addTopics(item.id, syllabusDraft(item, dash.today, store.getSnapshot().topics));
    }
    composer.selected = null;
    if (ids.length) {
      readinessDialog(ids);
      return false;
    }
  }, 'Add subjects and chapters');
}

function readinessDialog(examIds) {
  const data = store.getSnapshot();
  const subjects = data.exams.filter((exam) => (!examIds || examIds.includes(exam.id)) &&
    data.topics.some((topic) => topic.examId === exam.id));
  if (!subjects.length) {
    dialog('Prepared chapters', '<p>Add chapters to a subject before checking them off.</p><a class="outline" href="#prep" data-action="close">Open subjects</a>');
    return;
  }
  dialog('What have you already prepared?', `<p class="subtle">Check the chapters you’ve prepared. Leave the rest unchecked to study later.</p>
    <div class="dialog-list readiness-list">${subjects.map((exam, index) => `<details ${index === 0 ? 'open' : ''}>
      <summary>${escape(exam.subject)}</summary>
      <div class="action-row">${button('Select all', 'ready-all', '', 'quiet')}${button('Clear', 'ready-none', '', 'quiet')}</div>
      ${data.topics.filter((topic) => topic.examId === exam.id).map((topic) =>
        `<label class="check"><input type="checkbox" name="chapter" value="${topic.id}" ${topic.completedAt !== null ? 'checked' : ''}>${escape(topic.title)}</label>`).join('')}
    </details>`).join('')}</div>`, (form) => {
    const selected = form.getAll('chapter');
    for (const exam of subjects) store.setPreparedTopics(exam.id, selected);
    composer.selected = null;
    render();
  }, 'Save preparation checklist');
}

function saveTimetable(next) {
  if (next.blocks.length) timeBlocks(next);
  saveDayPlan(next);
  composer.plan = next;
  render();
}

async function generateTimetable(form) {
  if (composer.busy) return;
  const draft = composer;
  const choices = getStudyChoices(dash);
  const picked = draft.selected ?? suggestedChoices(choices, dash.recommendations, draft.budget);
  const items = choices.filter((item) => picked.has(item.id));
  if (!items.length) throw new Error('Choose at least one chapter to plan.');
  const data = new FormData(form);
  const startTime = String(data.get('start'));
  const budget = Number(data.get('budget'));
  const startsAt = stamp(dash.today, startTime);
  const dayEnd = stamp(dash.today) + 86_400_000;
  if (!Number.isFinite(startsAt) || startsAt < Math.floor(Date.now() / 60_000) * 60_000) throw new Error('Choose a start time later today.');
  if (startsAt + budget * 60_000 > dayEnd) throw new Error('Choose an earlier start or a shorter study window.');
  const feasible = items.filter(({ examId }) => dash.exams.find((exam) => exam.id === examId).startsAt > startsAt);
  if (!feasible.length) throw new Error('These exams start before your study window. Choose a different chapter or time.');
  draft.startTime = startTime;
  draft.budget = budget;
  draft.busy = true;
  render();
  try {
    let result = null;
    try { result = await requestStudyDraft({ mode: 'day-plan', budget, topics: feasible.slice(0, 36) }); }
    catch { message('AI is unavailable. Your timetable was built from the selected chapters.'); }
    if (composer !== draft) return;
    const sessions = result?.sessions ?? buildDefaultSessions(feasible, budget);
    const plan = assembleTimetable(draft.date, startTime, budget, feasible, sessions, draft.plan);
    plan.omitted += items.length - feasible.length;
    plan.source = result ? 'ai' : 'chapters';
    plan.selectedIds = items.map(({ id }) => id);
    saveTimetable(plan);
    if (currentView() === 'today' && matchMedia('(max-width: 800px)').matches) $('timetable')?.scrollIntoView({ block: 'start' });
  } finally {
    draft.busy = false;
    if (composer === draft) render();
  }
}

function editPlanBlock(id) {
  const plan = composer.plan;
  const block = plan.blocks.find((entry) => entry.id === id);
  dialog('Edit study block', field('Minutes', 'duration', 'number', block.minutes, 'required min="5" max="180"') +
    (block.topicId ? field('What to do in this block', 'focus', 'text', block.focus, 'maxlength="200"') : '') +
    button('Remove block', 'remove-block', id, 'quiet'), (data) => {
    const minutes = Number(data.get('duration'));
    saveTimetable({ ...plan, blocks: plan.blocks.map((entry) => entry.id === id ?
      { ...entry, minutes, focus: data.get('focus') ?? entry.focus } : entry) });
  });
}

function finishPlanBlock(id) {
  const block = composer.plan.blocks.find((entry) => entry.id === id);
  const finish = () => saveTimetable({ ...composer.plan, blocks: composer.plan.blocks.map((entry) =>
    entry.id === id ? { ...entry, finished: true } : entry) });
  if (block.kind === 'revision') {
    store.recordRevision(block.topicId);
    finish();
    message('Revision recorded.');
  } else {
    dialog('Finish study block', field('Minutes studied', 'duration', 'number', block.minutes, 'required min="1" max="180"') +
      '<label class="check"><input type="checkbox" name="prepared"> I’m ready to mark this chapter prepared</label>', (data) => {
      if (store.getSnapshot().topics.find((topic) => topic.id === block.topicId)?.completedAt === null) {
        store.logStudyMinutes(block.topicId, Number(data.get('duration')));
        if (data.has('prepared')) store.setTopicDone(block.topicId, true);
      }
      finish();
    }, 'Record study');
  }
}

function calendarPreviewLink(block) {
  const date = (timestamp) => new Date(timestamp).toISOString().replace(/[-:]|\.\d{3}/g, '');
  return 'https://calendar.google.com/calendar/r/eventedit?' + new URLSearchParams({
    action: 'TEMPLATE', text: `${block.title} · ${block.subject}`, details: block.focus,
    dates: date(block.startsAt) + '/' + date(block.endsAt), stz: timeZone, etz: timeZone,
  });
}

async function addDayCalendar() {
  const plan = composer.plan;
  const blocks = timeBlocks(plan).filter((block) => block.kind !== 'break');
  if (!blocks.length) throw new Error('Add a study block to your timetable first.');
  if (!calendarClient?.isConfigured()) {
    dialog('Google Calendar', '<p>Direct calendar connection is awaiting Google setup. You can still open individual study blocks in Google Calendar.</p>' +
      `<div class="dialog-list">${blocks.map((block) => row(block.title, `${humanTime.format(block.startsAt)} IST`,
        `<a class="outline" href="${escape(calendarPreviewLink(block))}" target="_blank" rel="noopener noreferrer">Open in Calendar ↗</a>`)).join('')}</div>`);
    return;
  }
  dialog('Google Calendar', '<p>Connecting to Google and adding your study blocks…</p>');
  try {
    const result = await calendarClient.addPlan(blocks);
    if (!$('dialog').open) return;
    const problems = result.failed.map(({ message }) => `<li>${escape(message)}</li>`).join('');
    dialog('Google Calendar', `<p>${result.added} added · ${result.updated} updated${result.failed.length ? ` · ${result.failed.length} failed` : ''}</p>
      ${problems ? `<ul>${problems}</ul>${button('Retry timetable', 'add-day-calendar', '', 'outline')}` : ''}
      <a class="solid" href="https://calendar.google.com/calendar/" target="_blank" rel="noopener noreferrer">Open Google Calendar ↗</a>`);
  } catch (error) {
    if ($('dialog').open) dialog('Google Calendar', `<p class="error">${escape(error.message)}</p>${button('Try again', 'add-day-calendar')}`);
  }
}

function updateAIControl() {
  const control = $('ai-access-button');
  if (control) control.textContent = geminiKey() ? 'AI connected' : 'Enable AI';
}

function aiAccess() {
  const connected = Boolean(geminiKey());
  dialog('Optional AI features', `<p>${connected ? 'Gemini is connected for this tab.' : 'Connect your own Gemini key to enable AI-assisted timetables, syllabus drafting and study steps.'}</p>
    <p class="subtle">The planner works without a key. If you enable Gemini, it receives the study details needed for the draft you request. Your key stays in this tab and is not saved to GitHub.</p>
    ${field('Your Gemini API key', 'gemini-key', 'password', '', 'required autocomplete="off" spellcheck="false" maxlength="256"')}
    <p class="subtle"><a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">Get a Gemini key in Google AI Studio ↗</a></p>
    <p id="ai-connection-status" role="status"></p>
    ${connected ? button('Disconnect Gemini', 'disconnect-ai', '', 'quiet') : ''}`, async (data) => {
    const form = $('active-form');
    $('ai-connection-status').textContent = 'Testing the connection with a sample question…';
    let key;
    try { key = await validateGeminiKey(data.get('gemini-key')); }
    finally { if (form === $('active-form')) $('ai-connection-status').textContent = ''; }
    if (!$('dialog').open || form !== $('active-form')) return false;
    setGeminiKey(key);
    updateAIControl();
    $('dialog').close();
    message('Gemini connected for this tab.');
    return false;
  }, connected ? 'Test and replace key' : 'Test and connect');
}

updateAIControl();

function syllabus(exam) {
  dialog('Draft study topics', `<div class="field"><label for="syllabus-text">Paste your syllabus or chapter list</label>
    <textarea id="syllabus-text" data-exam-id="${escape(exam.id)}" name="syllabus" required maxlength="12000" placeholder="Paste one chapter or topic per line">${escape(readSyllabusInput(exam.id))}</textarea></div>`, async (data) => {
    const sourceForm = $('active-form');
    const syllabusText = data.get('syllabus');
    const generated = await requestStudyDraft({ mode: 'syllabus', subject: exam.subject, syllabus: syllabusText.trim() }).catch(() => null);
    if (!$('dialog').open || sourceForm !== $('active-form')) return false;
    const known = new Set(state.topics.filter((topic) => topic.examId === exam.id).map((topic) => topic.title.toLowerCase()));
    const entries = generated?.topics ?? syllabusText.split(/\r?\n/).map((line) => ({
      title: line.replace(/^\s*(?:(?:[-*•])|(?:\d+[.)]))\s*/, '').trim().slice(0, 180), minutes: 30,
    }));
    const drafts = entries.filter(({ title }) => {
      const key = title.toLowerCase();
      if (!key || known.has(key)) return false;
      known.add(key);
      return true;
    }).slice(0, 80);
    if (!drafts.length) throw new Error('No new topics found. Add a chapter or topic on each line.');
    const previous = new Date(stamp(exam.date) - 86_400_000 + 19_800_000).toISOString().slice(0, 10);
    const target = exam.date <= dash.today ? exam.date : previous;
    dialog('Review study topics', `<div class="dialog-list">${drafts.map(({ title, minutes }, index) =>
      `<div class="topic-draft"><input name="title" aria-label="Topic ${index + 1}" value="${escape(title)}" maxlength="180">
      <input type="date" name="date" aria-label="Target date" value="${target}" max="${exam.date}" required>
      <input type="number" name="minutes" aria-label="Study minutes" value="${minutes}" min="1" max="1440" required></div>`).join('')}</div>`, (review) => {
      const dates = review.getAll('date');
      const times = review.getAll('minutes');
      const seen = new Set(store.getSnapshot().topics.filter((topic) => topic.examId === exam.id).map((topic) => topic.title.toLowerCase()));
      const topics = review.getAll('title').flatMap((title, i) => {
        const key = title.trim().toLowerCase();
        if (!key || seen.has(key)) return [];
        seen.add(key);
        return [{ title, targetDate: dates[i], minutes: Number(times[i]) }];
      });
      if (!topics.length) throw new Error('Enter at least one new topic.');
      store.addTopics(exam.id, topics);
    }, 'Save topics');
    return false;
  }, 'Draft topics');
}

async function sessionSteps(block) {
  dialog('Study steps', '<p>Preparing this study session…</p>');
  try {
    const result = await requestStudyDraft({ mode: 'session', subject: block.subject, topic: block.title, minutes: block.minutes });
    const recall = Math.floor(block.minutes * .2);
    const review = Math.floor(block.minutes * .2);
    const steps = result?.steps ?? [
      { title: 'Recall the main ideas from memory', minutes: recall },
      { title: 'Work through practice questions on ' + block.title, minutes: block.minutes - recall - review },
      { title: 'Review what you missed and note what to revisit', minutes: review },
    ].filter(({ minutes }) => minutes);
    if ($('dialog').open && $('dialog-title').textContent === 'Study steps') {
      dialog('Study steps', `<div class="dialog-list">${steps.map(({ title, minutes }) => row(title, `${minutes} min`)).join('')}</div>`);
    }
  } catch (error) {
    if ($('dialog').open && $('dialog-title').textContent === 'Study steps') dialog('Study steps', `<p class="error">${escape(error.message)}</p>`);
  }
}

function confirmRemove(label, remove) {
  dialog('Delete ' + label + '?', `<p>${label === 'exam' ? 'Its preparation topics will also be removed.' : 'This item will be removed from your plan.'}</p>`,
    remove, 'Delete');
}

document.addEventListener('click', (event) => {
  const target = event.target.closest('[data-action]');
  if (!target) return;
  const { action, id } = target.dataset;
  const exam = state.exams.find((entry) => entry.id === id);
  const milestone = state.milestones.find((entry) => entry.id === id);
  const topic = state.topics.find((entry) => entry.id === id);
  const actions = {
    close: () => $('dialog').close(),
    'ai-access': aiAccess,
    'disconnect-ai': () => { setGeminiKey(''); updateAIControl(); $('dialog').close(); message('Gemini disconnected from this tab.'); },
    'add-exam': () => examForm(),
    'edit-exam': () => examForm(exam),
    'delete-exam': () => confirmRemove('exam', () => {
      store.removeExam(id);
      saveSyllabusInput(id, '');
    }),
    'add-milestone': () => milestoneForm(),
    'edit-milestone': () => milestoneForm(milestone),
    'delete-milestone': () => confirmRemove('date', () => store.removeMilestone(id)),
    'add-topic': () => topicForm(id),
    'edit-topic': () => topicForm(topic.examId, topic),
    'delete-topic': () => confirmRemove('topic', () => store.removeTopic(id)),
    complete: () => { store.setTopicDone(id, true); message('Topic marked done.'); },
    'flag-revision': () => store.setRevisionFlag(id),
    'snooze-revision': () => store.snoozeRevision(id),
    'record-revision': () => store.recordRevision(id),
    'check-chapters': () => readinessDialog(id ? [id] : undefined),
    'choose-class': () => chooseSubjects(Number(id)),
    'ready-all': () => target.closest('details').querySelectorAll('[name="chapter"]').forEach((input) => { input.checked = true; }),
    'ready-none': () => target.closest('details').querySelectorAll('[name="chapter"]').forEach((input) => { input.checked = false; }),
    'filter-chapters': () => { composer.filter = id; render(); },
    'suggest-chapters': () => { composer.selected = null; composer.filter = 'selected'; render(); },
    'edit-block': () => editPlanBlock(id),
    'remove-block': () => {
      saveTimetable({ ...composer.plan, blocks: composer.plan.blocks.filter((block) => block.id !== id) });
      $('dialog').close();
    },
    'move-block': () => {
      const blocks = [...composer.plan.blocks];
      const index = blocks.findIndex((block) => block.id === id);
      if (index > 0) {
        [blocks[index - 1], blocks[index]] = [blocks[index], blocks[index - 1]];
        saveTimetable({ ...composer.plan, blocks });
      }
    },
    'done-block': () => finishPlanBlock(id),
    'add-break': () => saveTimetable({ ...composer.plan, blocks: [...composer.plan.blocks, {
      id: crypto.randomUUID(), kind: 'break', title: 'Break', minutes: 5, focus: '',
    }] }),
    'add-day-calendar': () => addDayCalendar().catch((error) => message(error.message)),
    log: () => dialog('Log study time', field('Minutes studied', 'minutes', 'number', '', 'required min="1" max="1440"'),
      (data) => store.logStudyMinutes(id, Number(data.get('minutes'))), 'Log time'),
    syllabus: () => syllabus(exam),
    'load-syllabus': () => {
      const topics = syllabusDraft(exam, dash.today, state.topics);
      store.addTopics(id, topics);
      message(`${topics.length} topics added to ${exam.subject}.`);
    },
    session: () => sessionSteps(composer.plan.blocks.find((block) => block.id === id)),
    import: () => { pickedPapers = new Set(); chooseSubjects(state.exams.some((exam) => exam.presetCode?.startsWith('12:')) ? 12 : 10); },
  };
  try { actions[action]?.(); }
  catch (error) { message(error.message); }
});

document.addEventListener('submit', async (event) => {
  if (event.target.id === 'plan-composer') {
    event.preventDefault();
    try { await generateTimetable(event.target); }
    catch (error) { message(error.message); }
    return;
  }
  if (event.target.id !== 'active-form' || !activeForm) return;
  event.preventDefault();
  const form = event.target;
  const submitButton = form.querySelector('[type="submit"]');
  const errorMessage = $('form-error');
  submitButton.disabled = true;
  errorMessage.hidden = true;
  try {
    if (await activeForm(new FormData(form)) !== false && $('dialog').open) {
      $('dialog').close();
      message('Changes saved.');
    }
  } catch (error) {
    errorMessage.textContent = error.message;
    errorMessage.hidden = false;
  } finally { submitButton.disabled = false; }
});

document.addEventListener('change', (event) => {
  const input = event.target;
  if (input.name === 'paper') {
    if (input.checked) pickedPapers.add(input.value);
    else pickedPapers.delete(input.value);
  }
  if (input.name === 'day-topic') {
    composer.selected ??= suggestedChoices(getStudyChoices(dash), dash.recommendations, composer.budget);
    if (input.checked) composer.selected.add(input.value);
    else composer.selected.delete(input.value);
    const count = composer.selected.size;
    $('selection-count').textContent = `${count} chapter${count === 1 ? '' : 's'} selected`;
  }
  if (input.id === 'plan-budget') composer.budget = Number(input.value);
  if (input.id === 'plan-start') {
    const previous = composer.startTime;
    try {
      composer.startTime = input.value;
      if (composer.plan && input.value) saveTimetable({ ...composer.plan, startTime: input.value });
    } catch (error) {
      composer.startTime = previous;
      input.value = previous;
      message(error.message);
    }
  }
});
document.addEventListener('input', (event) => {
  if (event.target.id === 'syllabus-text') saveSyllabusInput(event.target.dataset.examId, event.target.value);
});
$('dialog').addEventListener('close', () => {
  activeForm = null;
  if (dialogSource?.isConnected) dialogSource.focus();
});
window.addEventListener('hashchange', () => {
  if (location.hash === '#workspace' || location.hash === '#main') return;
  render();
  window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
});
document.addEventListener('click', (event) => {
  const link = event.target.closest('a');
  if (!link) return;
  const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
  if (link.hash === '#workspace') {
    event.preventDefault();
    $('workspace').scrollIntoView({ behavior });
  } else if (link.hasAttribute('data-view') || link.classList.contains('wordmark')) {
    if (link.hash === location.hash) window.scrollTo({ top: 0, behavior });
  }
});
store.subscribe(render);
render();
if ('serviceWorker' in navigator && !document.querySelector('meta[name="boardline-ai-endpoint"]')) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
setInterval(() => {
  const before = dash;
  updateData();
  if (dash.today !== before.today || before.nextExam?.id !== dash.nextExam?.id ||
      dash.exams.some((exam, i) => exam.status !== before.exams[i]?.status)) {
    render();
    return;
  }
  document.querySelectorAll('[data-clock]').forEach((node) => {
    const value = String(dash.nextExam.countdown[node.dataset.clock]);
    if (node.textContent === value) return;
    node.textContent = value;
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) node.animate(
      [{ opacity: .2, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }],
      { duration: 250, easing: 'ease-out' });
  });
  document.querySelectorAll('[data-exam-clock]').forEach((node) => {
    const exam = dash.exams.find((entry) => entry.id === node.dataset.examClock);
    node.textContent = exam.status === 'started' ? 'Started' : countdown(exam.countdown);
  });
}, 1000);
