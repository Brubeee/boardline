import {
  buildCalendarFile, buildStudyCalendarFile, CBSE_DATE_SHEET, CBSE_PRESET, createBoardlineStore,
  deriveDashboard, getStudyResources, scheduleStudyBlocks,
} from './boardline.mjs';
import { geminiKey, readSyllabusInput, requestStudyDraft, saveSyllabusInput, setGeminiKey } from './boardline-browser-ai.mjs';
import { createMotion, sweepScene } from './boardline-motion.mjs';
import { syllabusDraft } from './boardline-syllabus.mjs';

const $ = (id) => document.getElementById(id);
const budgetOptions = [30, 45, 60, 90, 120];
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
const currentView = () => ['today','schedule','prep'].find((name) => location.hash === '#' + name) ?? 'today';
const countdown = ({ days, hours, minutes }) => `${days}d ${hours}h ${minutes}m`;
const viewTitle = { today: 'Today', schedule: 'Schedule', prep: 'Preparation' };
let state;
let dash;
let noticeTimer;
let activeForm;
let dialogSource;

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
  let content;
  if (view === 'today' && !dash.nextExam) {
    content = `<h1 id="hero-title">Get ready<br>for boards.</h1><p>Put your exam dates, chapters and next study session in one place.</p>
      <div class="hero-actions">${button('Import CBSE Class 10', 'import', '', 'invert')}
      ${button('Add exam', 'add-exam', '', 'quiet')}</div>`;
  } else if (view === 'today') {
    const exam = dash.nextExam;
    content = `<p class="exam-eyebrow">Next exam</p><h1 id="hero-title" class="next-name">${escape(exam.subject)}</h1>
      <div class="hero-clock" aria-label="Time until the next exam">${['days','hours','minutes'].map((unit) =>
        `<span><b data-clock="${unit}">${exam.countdown[unit]}</b><small>${unit}</small></span>`).join('')}</div>
      <p>${dateText(exam.date, exam.time)}</p>
      <div class="hero-actions"><a class="invert" href="#workspace">See today’s plan ↓</a></div>`;
  } else {
    const subjectCount = dash.subjects.length;
    const count = view === 'schedule' ? dash.exams.filter((exam) => exam.status === 'upcoming').length : subjectCount;
    const unit = view === 'schedule' ? 'upcoming exam' : 'subject';
    content = `<h1 id="hero-title">${viewTitle[view]}.</h1><p>${count ? `${count} ${unit}${count === 1 ? '' : 's'}` :
      view === 'schedule' ? 'Keep exams and school dates together.' : 'Build a chapter-by-chapter plan.'}</p>
      <div class="hero-actions"><a class="invert" href="#workspace">${view === 'schedule' ? 'View dates' : 'View subjects'} ↓</a></div>`;
  }
  $('hero-content').innerHTML = content;
  $('hero-foot').innerHTML = `<span>${humanDate.format(stamp(dash.today))} · IST</span>
    <a href="#workspace">${view === 'today' ? 'Study plan' : viewTitle[view]} ↓</a>`;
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
  const budget = `<div class="field"><label for="budget">Daily study budget</label><select id="budget">${budgetOptions.map((n) =>
    `<option value="${n}" ${n === state.dailyBudgetMinutes ? 'selected' : ''}>${n} minutes</option>`).join('')}</select></div>`;
  const blocks = dash.recommendations.map((block) => {
    const meta = `${block.subject} · ${block.minutes} min · ${block.reason}${block.partial ? ' · partial session' : ''}`;
    const actions = button('Study steps', 'session', block.topicId, 'quiet') +
      button('Log time', 'log', block.topicId) + button('Mark done', 'complete', block.topicId, 'solid');
    return row((block.resumed ? 'Continue ' : '') + block.title, meta, actions, '', block.topicId);
  }).join('');
  const blanks = !state.exams.length ? empty('Start with an exam', 'Add an exam or select your papers from the official CBSE schedule.',
      button('Add exam', 'add-exam', '', 'solid') + button('Import CBSE Class 10', 'import')) :
    !dash.nextExam ? empty('No upcoming exams', 'Add your next exam to start a study plan.', button('Add exam', 'add-exam', '', 'solid')) :
    dash.pendingTopicCount ? empty('No more blocks fit today', 'Increase the study budget or come back tomorrow.', '') :
    empty('Nothing pending today', 'Add a topic to your upcoming subjects when you have more to cover.', '<a class="outline" href="#prep">Open preparation</a>');
  const warnings = dash.warnings.length ?
    `<div class="panel"><h3>Needs attention</h3><ul class="warnings">${dash.warnings.map((item) => `<li>${escape(item.message)}</li>`).join('')}</ul></div>` : '';
  return heading('Study today', '', dash.recommendations.length ? button('Add to calendar', 'study-calendar') : '') +
    `<div class="split"><div>${blocks || blanks}</div><aside class="flow"><div class="panel flow">${budget}
      ${dash.completedTodayMinutes || dash.scheduledMinutes ? `<p class="subtle">${dash.completedTodayMinutes} min studied · ${dash.scheduledMinutes} min planned</p>` : ''}</div>${warnings}</aside></div>`;
}

function scheduleView() {
  const examRows = dash.exams.map((exam) => row(exam.subject, dateText(exam.date, exam.time),
    `<strong class="count-text" data-exam-clock="${exam.id}" ${exam.status === 'started' ? 'data-started' : ''}>${exam.status === 'started' ? 'Started' : countdown(exam.countdown)}</strong>` +
    button('Edit', 'edit-exam', exam.id, 'quiet') + button('Delete', 'delete-exam', exam.id, 'quiet'), 'exam-row', exam.id)).join('');
  const milestones = dash.milestones.map((item) => row(item.title, types[item.type] + ' · ' + dateText(item.date, item.time),
    button('Edit', 'edit-milestone', item.id, 'quiet') + button('Delete', 'delete-milestone', item.id, 'quiet'), '', item.id)).join('');
  return heading('Exam schedule', '', button('Import CBSE', 'import') + button('Add exam', 'add-exam', '', 'solid') +
    (state.exams.length || state.milestones.length ? button('Export .ics', 'export') : '')) +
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
      const meta = `Target ${dateText(topic.targetDate)} · ${done ? 'Done' : `${topic.remainingMinutes} min left`}`;
      return row(topic.title, meta,
        (!done ? button('Log time', 'log', topic.id, 'quiet') : '') +
        button(done ? 'Reopen' : 'Mark done', done ? 'reopen' : 'complete', topic.id) +
        button('Edit', 'edit-topic', topic.id, 'quiet') + button('Delete', 'delete-topic', topic.id, 'quiet'), '', topic.id);
    }).join('');
    return `<article class="subject"><div class="subject-head"><div><h3>${escape(subject.subject)}</h3>
      <p class="subtle">${subject.totalCount ? `${subject.completedCount} of ${subject.totalCount} topics done · ${subject.progressPercent}%` : 'No topics yet'}</p></div>
      <div class="action-row">${syllabusDraft(exam, dash.today, state.topics).length ? button('Load CBSE syllabus', 'load-syllabus', exam.id) : ''}${button('Paste syllabus', 'syllabus', exam.id)}${button('Add topic', 'add-topic', exam.id, 'solid')}</div></div>
      ${subject.totalCount ? `<progress value="${subject.progressPercent}" max="100" data-subject-id="${exam.id}" aria-label="${escape(subject.subject)} progress"></progress>` : ''}
      ${topics}<details><summary>Study resources</summary><div class="links">${resources}</div></details></article>`;
  }).join('');
  return heading('Subject preparation', '') + (subjects ||
    empty('Add a subject', 'Add an exam to start tracking its chapters and target dates.', button('Add exam', 'add-exam', '', 'solid')));
}

function updateData() {
  state = store.getSnapshot();
  dash = deriveDashboard(state);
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
    sweepScene($('scene-transition'), view === 'schedule' ? '#1100ee' : '#f4f3ff');
  }
  hero.dataset.view = view;
  updateData();
  morph(view);
  document.querySelectorAll('[data-view]').forEach((link) => {
    if (link.dataset.view === view) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  renderHero(view);
  $('workspace').innerHTML = ({ today: todayView, schedule: scheduleView, prep: prepView })[view]();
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

function download(data, name) {
  const url = URL.createObjectURL(new Blob([data], { type: 'text/calendar;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function calendar() {
  dialog('Schedule study time', field('Start time (IST)', 'startTime', 'time', '', 'required') +
    field('Break between sessions (minutes)', 'gap', 'number', 5, 'required min="0" max="120"'), (data) => {
    const blocks = scheduleStudyBlocks(deriveDashboard(store.getSnapshot()), { startTime: data.get('startTime'), gapMinutes: Number(data.get('gap')) });
    dialog('Add study sessions', `<div class="dialog-list">${blocks.map((block) => row(block.title,
      `${humanTime.format(block.startsAt)} – ${humanTime.format(block.endsAt)} IST`,
      `<a class="outline" href="${escape(block.googleCalendarUrl)}" target="_blank" rel="noopener noreferrer">Google Calendar ↗</a>`)).join('')}</div>
      <div class="action-row">${button('Download whole plan', 'save-study', '', 'solid')}</div>`);
    $('dialog').studyCalendar = buildStudyCalendarFile(blocks);
    return false;
  }, 'Preview sessions');
}

function aiAccess() {
  const connected = Boolean(geminiKey());
  dialog('AI access', `<p class="subtle">${connected ? 'A Gemini key is connected in this tab.' :
    'Connect your own Gemini Developer API key to draft topics and study steps on this device.'}</p>
    ${field('Gemini API key', 'gemini-key', 'password', '', 'required autocomplete="off" spellcheck="false" maxlength="256"')}
    <label class="check"><input type="checkbox" name="free-tier" required><span>I checked that this project is on the <a href="https://aistudio.google.com/usage" target="_blank" rel="noopener noreferrer">Gemini API Free tier</a>.</span></label>
    <p class="subtle">Gemini receives only the syllabus or study topic you ask it to generate. Your key stays in this tab.</p>
    ${connected ? button('Disconnect key', 'disconnect-ai', '', 'quiet') : ''}`, (data) => {
    const key = String(data.get('gemini-key')).trim();
    if (!/^[A-Za-z0-9_.-]{20,256}$/.test(key)) throw new Error('Paste the complete API key.');
    setGeminiKey(key);
  }, connected ? 'Replace key' : 'Connect Gemini');
}

function syllabus(exam) {
  dialog('Draft study topics', `<div class="field"><label for="syllabus-text">Paste your syllabus or chapter list</label>
    <textarea id="syllabus-text" data-exam-id="${escape(exam.id)}" name="syllabus" required maxlength="12000" placeholder="Paste one chapter or topic per line">${escape(readSyllabusInput(exam.id))}</textarea></div>`, async (data) => {
    const sourceForm = $('active-form');
    const syllabusText = data.get('syllabus');
    const generated = await requestStudyDraft({ mode: 'syllabus', subject: exam.subject, syllabus: syllabusText.trim() });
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
    'disconnect-ai': () => { setGeminiKey(''); $('dialog').close(); message('Gemini key disconnected.'); },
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
    reopen: () => store.setTopicDone(id, false),
    log: () => dialog('Log study time', field('Minutes studied', 'minutes', 'number', '', 'required min="1" max="1440"'),
      (data) => store.logStudyMinutes(id, Number(data.get('minutes'))), 'Log time'),
    syllabus: () => syllabus(exam),
    'load-syllabus': () => {
      const topics = syllabusDraft(exam, dash.today, state.topics);
      store.addTopics(id, topics);
      message(`${topics.length} topics added to ${exam.subject}.`);
    },
    session: () => sessionSteps(dash.recommendations.find((block) => block.topicId === id)),
    'study-calendar': calendar,
    'save-study': () => download($('dialog').studyCalendar, 'boardline-study-plan.ics'),
    export: () => download(buildCalendarFile(state), 'boardline-exam-schedule.ics'),
    import: () => dialog('Import CBSE Class 10', `<a href="${CBSE_DATE_SHEET}" target="_blank" rel="noopener noreferrer">Official 2027 date sheet ↗</a>
      <div>${CBSE_PRESET.map((paper) => {
        const added = state.exams.some((item) => item.presetCode === paper.code);
        return `<label class="check"><input type="checkbox" name="paper" value="${paper.code}" ${added ? 'checked disabled' : ''}>
        <span><strong>${paper.subject}</strong><br><span class="subtle">${dateText(paper.date, paper.time)}${added ? ' · Added' : ''}</span></span></label>`;
      }).join('')}</div><label class="check"><input type="checkbox" name="syllabus" checked> Load syllabus topics and target dates</label>`, (data) => {
        const codes = data.getAll('paper');
        if (!codes.length) throw new Error('Select at least one paper.');
        const ids = store.importCbsePapers(codes);
        if (data.has('syllabus')) {
          for (const item of store.getSnapshot().exams.filter((entry) => ids.includes(entry.id))) {
            store.addTopics(item.id, syllabusDraft(item, dash.today, store.getSnapshot().topics));
          }
        }
      }, 'Add selected papers'),
  };
  try { actions[action]?.(); }
  catch (error) { message(error.message); }
});

document.addEventListener('submit', async (event) => {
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
  if (event.target.id === 'budget') {
    try { store.setDailyBudget(Number(event.target.value)); }
    catch (error) { message(error.message); }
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
