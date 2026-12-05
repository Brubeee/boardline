import { generateStudyDraft } from './boardline-ai.mjs';

const KEY = 'boardline:gemini-byok-tab';
try { sessionStorage.removeItem('boardline:gemini-tab'); } catch { /* Storage may be blocked. */ }
const CACHE = 'boardline:ai-drafts:v2';
const SYLLABUS = 'boardline:syllabus-inputs:v1';
const AGE_LIMIT = 30 * 86_400_000;
const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent';
let volatileKey = '';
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

export function geminiKey() {
  try { return sessionStorage.getItem(KEY) || volatileKey; }
  catch { return volatileKey; }
}

export function setGeminiKey(key) {
  volatileKey = key.trim();
  try {
    if (volatileKey) sessionStorage.setItem(KEY, volatileKey);
    else sessionStorage.removeItem(KEY);
  } catch { /* Keep the key in memory for this page. */ }
}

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

async function talkToGemini(key, { instructions, payload }) {
  const response = await fetch(GEMINI, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: instructions }] },
      contents: [{ role: 'user', parts: [{ text: JSON.stringify(payload) }] }],
      generationConfig: { responseMimeType: 'application/json', maxOutputTokens: 3200 },
    }),
    signal: AbortSignal.timeout(15_000),
    cache: 'no-store',
    referrerPolicy: 'strict-origin',
    redirect: 'error',
  });
  if (response.status === 429) throw new Error('Gemini’s request limit was reached. Use the standard study tools or try again later.');
  if (response.status === 401 || response.status === 403) throw new Error('Gemini did not accept this key. Check your Free tier key in AI Studio.');
  if (!response.ok) throw new Error('Gemini couldn’t complete the request. Try again.');
  const data = await response.json();
  const parts = data.candidates?.[0]?.content?.parts ?? [];
  return JSON.parse(parts.filter((part) => !part.thought).map((part) => part.text ?? '').join(''));
}

export async function validateGeminiKey(value) {
  const key = String(value ?? '').trim();
  if (!/^[A-Za-z0-9_.-]{20,256}$/.test(key)) throw new Error('Enter the full Gemini API key from Google AI Studio.');
  // Verify the actual model with a synthetic input; do not send the user’s planner data or store a rejected key.
  await generateStudyDraft({ mode: 'session', subject: 'Math', topic: 'Adding fractions', minutes: 5 },
    (prompt) => talkToGemini(key, prompt));
  return key;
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
  const key = geminiKey();
  if (key) return generateStudyDraft(input, (prompt) => talkToGemini(key, prompt));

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
