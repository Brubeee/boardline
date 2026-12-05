import { generateStudyDraft } from './boardline-ai.mjs';

const CACHE = 'boardline:ai-drafts:v1';
const SYLLABUS = 'boardline:syllabus-inputs:v1';
const AGE_LIMIT = 30 * 86_400_000;
const inFlight = new Map();

function readLocal(name, fallback) {
  try { return JSON.parse(localStorage.getItem(name)) ?? fallback; }
  catch { return fallback; }
}

function writeLocal(name, value) {
  try { localStorage.setItem(name, JSON.stringify(value)); }
  catch { /* A full or restricted browser cache should never block a study draft. */ }
}

function readCache() {
  const value = readLocal(CACHE, []);
  return Array.isArray(value) ? value : [];
}

try { sessionStorage.removeItem('boardline:gemini-tab'); }
catch { /* Older tabs may have stored a key. Do not require browser storage. */ }

export function readSyllabusInput(examId) {
  const drafts = readLocal(SYLLABUS, {});
  return Object.hasOwn(drafts, examId) && typeof drafts[examId] === 'string' ? drafts[examId] : '';
}

export function saveSyllabusInput(examId, input) {
  const drafts = readLocal(SYLLABUS, {});
  delete drafts[examId];
  if (input) drafts[examId] = input.slice(0, 12_000);
  writeLocal(SYLLABUS, Object.fromEntries(Object.entries(drafts).slice(-24)));
}

async function cacheId(input) {
  const data = new TextEncoder().encode(JSON.stringify(input));
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function requestDraft(input) {
  const endpoint = document.querySelector('meta[name="boardline-ai-endpoint"]')?.content;
  if (endpoint) {
    return generateStudyDraft(input, async () => {
      const response = await fetch(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
        signal: AbortSignal.timeout(12_000),
      });
      if (!response.ok) throw new Error('Couldn’t generate a draft. Try again.');
      return response.json();
    });
  }
  const model = globalThis.LanguageModel;
  if (!model || await model.availability() !== 'available') return null;
  return generateStudyDraft(input, async ({ instructions, payload }) => {
    const session = await model.create({ initialPrompts: [{ role: 'system', content: instructions }] });
    try {
      const output = await session.prompt(JSON.stringify(payload), { signal: AbortSignal.timeout(12_000) });
      return JSON.parse(output.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''));
    } finally { session.destroy(); }
  });
}

export async function requestStudyDraft(input) {
  const id = await cacheId(input);
  const saved = readCache();
  const cached = saved.find((item) => item.id === id && Date.now() - item.savedAt < AGE_LIMIT);
  if (cached) {
    try { return await generateStudyDraft(input, () => cached.draft); }
    catch { /* Ignore an outdated or malformed cache entry. */ }
  }
  if (inFlight.has(id)) return inFlight.get(id);
  const task = requestDraft(input).then((draft) => {
    if (draft) {
      const savedAt = Date.now();
      const current = readCache().filter((item) => item.id !== id && savedAt - item.savedAt < AGE_LIMIT);
      writeLocal(CACHE, [...current, { id, draft, savedAt }].slice(-32));
    }
    return draft;
  });
  inFlight.set(id, task);
  try { return await task; }
  finally { inFlight.delete(id); }
}
