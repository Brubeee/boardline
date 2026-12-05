import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { generateStudyDraft } from './boardline-ai.mjs';

const port = Number(process.env.BOARDLINE_PORT || 4174);
const origin = `http://127.0.0.1:${port}`;
const key = process.env.GEMINI_API_KEY?.trim();
const model = 'gemini-3.5-flash-lite';
const files = new Set([
  'index.html', 'privacy.html', 'boardline.css', 'boardline-ui.mjs', 'boardline-motion.mjs',
  'boardline.mjs', 'boardline-ai.mjs', 'boardline-browser-ai.mjs', 'boardline-syllabus.mjs', 'sw.js',
  'boardline-cbse.mjs', 'boardline-calendar.mjs', 'boardline-day.mjs', 'boardline-planner-view.mjs',
]);
const mime = { html: 'text/html', css: 'text/css', mjs: 'text/javascript', js: 'text/javascript' };

async function gemini({ instructions, payload }) {
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    signal: AbortSignal.timeout(10_000),
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: instructions }] },
      contents: [{ role: 'user', parts: [{ text: JSON.stringify(payload) }] }],
      generationConfig: { responseMimeType: 'application/json', maxOutputTokens: 3200 },
    }),
  });
  if (!response.ok) throw new Error('Gemini request failed.');
  const output = await response.json();
  const parts = output.candidates?.[0]?.content?.parts ?? [];
  return JSON.parse(parts.filter((part) => !part.thought).map((part) => part.text ?? '').join(''));
}

createServer(async (request, response) => {
  const pathname = new URL(request.url, origin).pathname;
  if (pathname === '/api/boardline-ai') {
    if (request.method !== 'POST' || request.headers.origin !== origin ||
        !request.headers['content-type']?.startsWith('application/json')) {
      response.writeHead(403).end();
      return;
    }
    if (!key) {
      response.writeHead(503).end();
      return;
    }
    try {
      let body = '';
      for await (const chunk of request) {
        body += chunk.toString();
        if (Buffer.byteLength(body) > 60_000) {
          response.writeHead(413).end();
          return;
        }
      }
      const draft = await generateStudyDraft(JSON.parse(body), gemini);
      response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(draft));
    } catch {
      response.writeHead(502, { 'content-type': 'application/json' }).end('{"error":"Could not generate a study draft."}');
    }
    return;
  }
  const file = pathname === '/' ? 'index.html' : pathname.slice(1);
  if (request.method !== 'GET' || !files.has(file)) {
    response.writeHead(404).end();
    return;
  }
  try {
    let content = await readFile(new URL(file, import.meta.url), 'utf8');
    if (key && file === 'index.html') {
      content = content.replace('</head>', '<meta name="boardline-ai-endpoint" content="/api/boardline-ai">\n</head>');
    }
    response.writeHead(200, { 'content-type': mime[file.split('.').at(-1)] + '; charset=utf-8' }).end(content);
  } catch {
    response.writeHead(500).end();
  }
}).listen(port, '127.0.0.1', () => console.log(`Boardline is running at ${origin}/`));
