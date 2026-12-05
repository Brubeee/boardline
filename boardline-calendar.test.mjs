import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCalendarClient } from './boardline-calendar.mjs';

const BLOCK_1_ID = '550e8400-e29b-41d4-a716-446655440000';
const BLOCK_2_ID = '123e4567-e89b-12d3-a456-426614174000';
const BREAK_ID = '999e8400-e29b-41d4-a716-446655440999';

const START_MS = Date.parse('2027-02-16T18:00:00+05:30');
const END_MS = Date.parse('2027-02-16T18:45:00+05:30');
const NEXT_START_MS = Date.parse('2027-02-16T19:00:00+05:30');
const NEXT_END_MS = Date.parse('2027-02-16T19:30:00+05:30');

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

function createMockGis(outcomes = [{ access_token: 'mem-token-1', expires_in: 3600 }]) {
  const initCalls = [];
  const tokenRequests = [];
  let cursor = 0;

  const google = {
    accounts: {
      oauth2: {
        initTokenClient(config) {
          initCalls.push(config);
          return {
            requestAccessToken(options) {
              tokenRequests.push(options);
              const next = outcomes[Math.min(cursor, outcomes.length - 1)];
              cursor += 1;
              if (next.popupError) {
                config.error_callback(next.popupError);
              } else {
                config.callback(next);
              }
            },
          };
        },
      },
    },
  };

  return {
    google,
    initCalls,
    tokenRequests,
    loadIdentity: async () => google,
  };
}

function makeBlock(overrides = {}) {
  return {
    id: BLOCK_1_ID,
    title: 'Quadratic equations',
    subject: 'Mathematics Standard',
    startsAt: START_MS,
    endsAt: END_MS,
    kind: 'study',
    ...overrides,
  };
}

test('isConfigured checks OAuth client ID and addPlan fails clearly when missing without calling GIS or fetch', async () => {
  const unconfigured = createCalendarClient();
  assert.equal(unconfigured.isConfigured(), false);
  assert.equal(createCalendarClient({ clientId: '   ' }).isConfigured(), false);
  assert.equal(createCalendarClient({ clientId: 'client-123.apps.googleusercontent.com' }).isConfigured(), true);

  let gisLoaded = 0;
  let fetchCalled = 0;
  const client = createCalendarClient({
    clientId: '',
    loadIdentity: () => {
      gisLoaded += 1;
      return {};
    },
    fetchImpl: async () => {
      fetchCalled += 1;
      return jsonResponse(200, {});
    },
  });

  await assert.rejects(() => client.addPlan([makeBlock()]), /missing OAuth client ID/i);
  assert.equal(gisLoaded, 0);
  assert.equal(fetchCalled, 0);
});

test('does not request authorization on creation, on validation failure, or when only breaks exist', async () => {
  const gis = createMockGis();
  let loadCalls = 0;
  let fetchCalls = 0;
  const client = createCalendarClient({
    clientId: 'client-123.apps.googleusercontent.com',
    loadIdentity: () => {
      loadCalls += 1;
      return gis.loadIdentity();
    },
    fetchImpl: async () => {
      fetchCalls += 1;
      return jsonResponse(200, {});
    },
  });

  assert.equal(loadCalls, 0);
  assert.equal(gis.tokenRequests.length, 0);

  await assert.rejects(() => client.addPlan('not-an-array'), /array/i);
  await assert.rejects(() => client.addPlan([makeBlock({ id: 'not-a-uuid' })]), /UUID/i);
  await assert.rejects(() => client.addPlan([makeBlock({ kind: 'nap' })]), /kind/i);
  await assert.rejects(() => client.addPlan([makeBlock({ endsAt: START_MS })]), /after startsAt/i);
  await assert.rejects(() => client.addPlan([makeBlock({ title: '   ' })]), /title/i);
  await assert.rejects(() => client.addPlan([makeBlock(), makeBlock()]), /Duplicate/i);

  const emptyResult = await client.addPlan([
    { id: BREAK_ID, title: 'Water break', subject: 'Break', startsAt: END_MS, endsAt: NEXT_START_MS, kind: 'break' },
  ]);
  assert.deepEqual(emptyResult, { added: 0, updated: 0, failed: [], links: [] });
  assert.equal(loadCalls, 0);
  assert.equal(gis.tokenRequests.length, 0);
  assert.equal(fetchCalls, 0);
});

test('adds study and revision events with stable base32hex IDs, Asia/Kolkata RFC3339 times, and skips breaks', async () => {
  const gis = createMockGis([{ access_token: 'secret-token-abc', expires_in: 3600 }]);
  const requests = [];
  const consoleOutput = [];
  const originalLog = console.log;
  const originalWarn = console.warn;
  const originalError = console.error;
  console.log = (...args) => consoleOutput.push(args.join(' '));
  console.warn = (...args) => consoleOutput.push(args.join(' '));
  console.error = (...args) => consoleOutput.push(args.join(' '));

  try {
    const client = createCalendarClient({
      clientId: 'client-123.apps.googleusercontent.com',
      loadIdentity: gis.loadIdentity,
      fetchImpl: async (url, init) => {
        requests.push({ url, method: init.method, headers: init.headers, body: JSON.parse(init.body) });
        const body = JSON.parse(init.body);
        return jsonResponse(200, {
          id: body.id,
          htmlLink: `https://www.google.com/calendar/event?eid=${body.id}`,
        });
      },
    });

    const result = await client.addPlan([
      makeBlock({ focus: 'NCERT Exercise 4.3' }),
      { id: BREAK_ID, title: 'Short break', subject: 'Rest', startsAt: END_MS, endsAt: NEXT_START_MS, kind: 'break' },
      makeBlock({
        id: BLOCK_2_ID.toUpperCase(),
        title: 'Trigonometry formulas',
        subject: 'Mathematics Standard',
        startsAt: NEXT_START_MS,
        endsAt: NEXT_END_MS,
        kind: 'revision',
      }),
    ]);

    assert.equal(gis.initCalls.length, 1);
    assert.equal(gis.initCalls[0].client_id, 'client-123.apps.googleusercontent.com');
    assert.equal(gis.initCalls[0].scope, 'https://www.googleapis.com/auth/calendar.events.owned');
    assert.equal(gis.tokenRequests.length, 1);

    assert.equal(requests.length, 2);
    assert.equal(requests[0].url, 'https://www.googleapis.com/calendar/v3/calendars/primary/events');
    assert.equal(requests[0].method, 'POST');
    assert.equal(requests[0].headers.Authorization, 'Bearer secret-token-abc');
    assert.equal(requests[0].body.id, 'boardline550e8400e29b41d4a716446655440000');
    assert.match(requests[0].body.id, /^[0-9a-v]+$/);
    assert.deepEqual(requests[0].body.start, {
      dateTime: '2027-02-16T18:00:00+05:30',
      timeZone: 'Asia/Kolkata',
    });
    assert.deepEqual(requests[0].body.end, {
      dateTime: '2027-02-16T18:45:00+05:30',
      timeZone: 'Asia/Kolkata',
    });
    assert.match(requests[0].body.description, /Focus: NCERT Exercise 4\.3/);

    assert.equal(requests[1].body.id, 'boardline123e4567e89b12d3a456426614174000');
    assert.match(requests[1].body.summary, /^Revision: Trigonometry formulas/);

    assert.deepEqual(result, {
      added: 2,
      updated: 0,
      failed: [],
      links: [
        { id: BLOCK_1_ID, url: 'https://www.google.com/calendar/event?eid=boardline550e8400e29b41d4a716446655440000' },
        { id: BLOCK_2_ID.toUpperCase(), url: 'https://www.google.com/calendar/event?eid=boardline123e4567e89b12d3a456426614174000' },
      ],
    });
    assert.equal(consoleOutput.join('\n').includes('secret-token-abc'), false);
    assert.equal(consoleOutput.length, 0);
  } finally {
    console.log = originalLog;
    console.warn = originalWarn;
    console.error = originalError;
  }
});

test('edits existing event via PATCH excluding id when POST returns 409', async () => {
  const gis = createMockGis();
  const requests = [];
  const client = createCalendarClient({
    clientId: 'client-123.apps.googleusercontent.com',
    loadIdentity: gis.loadIdentity,
    fetchImpl: async (url, init) => {
      const body = JSON.parse(init.body);
      requests.push({ url, method: init.method, body });
      if (init.method === 'POST') {
        return jsonResponse(409, { error: { code: 409, message: 'The requested identifier already exists.' } });
      }
      return jsonResponse(200, {
        id: 'boardline550e8400e29b41d4a716446655440000',
        htmlLink: 'https://www.google.com/calendar/event?eid=updated',
      });
    },
  });

  const result = await client.addPlan([
    makeBlock({ title: 'Quadratic equations — updated', focus: 'Sample paper Qs' }),
  ]);

  assert.equal(requests.length, 2);
  assert.equal(requests[0].method, 'POST');
  assert.equal(requests[0].body.id, 'boardline550e8400e29b41d4a716446655440000');

  assert.equal(requests[1].method, 'PATCH');
  assert.equal(
    requests[1].url,
    'https://www.googleapis.com/calendar/v3/calendars/primary/events/boardline550e8400e29b41d4a716446655440000',
  );
  assert.equal(Object.hasOwn(requests[1].body, 'id'), false);
  assert.equal(requests[1].body.summary, 'Quadratic equations — updated · Mathematics Standard');
  assert.match(requests[1].body.description, /Focus: Sample paper Qs/);

  assert.deepEqual(result, {
    added: 0,
    updated: 1,
    failed: [],
    links: [{ id: BLOCK_1_ID, url: 'https://www.google.com/calendar/event?eid=updated' }],
  });
});

test('reports partial failures and supports safe retry without duplicating events or re-prompting', async () => {
  const gis = createMockGis([{ access_token: 'session-token-xyz', expires_in: 3600 }]);
  const events = new Map();
  let failSecondBlock = true;
  const calls = [];

  const client = createCalendarClient({
    clientId: 'client-123.apps.googleusercontent.com',
    loadIdentity: gis.loadIdentity,
    fetchImpl: async (url, init) => {
      const body = JSON.parse(init.body);
      calls.push(`${init.method} ${url}`);

      if (init.method === 'POST') {
        if (failSecondBlock && body.id.endsWith('426614174000')) {
          return jsonResponse(503, { error: { message: 'Calendar backend temporarily unavailable.' } });
        }
        if (events.has(body.id)) {
          return jsonResponse(409, { error: { message: 'Duplicate id' } });
        }
        events.set(body.id, body);
        return jsonResponse(200, { id: body.id, htmlLink: `https://cal.example/${body.id}` });
      }

      if (init.method === 'PATCH') {
        const eventId = url.split('/').pop();
        assert.equal(Object.hasOwn(body, 'id'), false);
        events.set(eventId, { id: eventId, ...body });
        return jsonResponse(200, { id: eventId, htmlLink: `https://cal.example/${eventId}` });
      }

      return jsonResponse(405, {});
    },
  });

  const plan = [
    makeBlock(),
    makeBlock({ id: BLOCK_2_ID, title: 'Acids and bases', subject: 'Science', startsAt: NEXT_START_MS, endsAt: NEXT_END_MS }),
  ];

  const firstAttempt = await client.addPlan(plan);
  assert.deepEqual(firstAttempt, {
    added: 1,
    updated: 0,
    failed: [{ id: BLOCK_2_ID, message: 'Calendar backend temporarily unavailable.' }],
    links: [{ id: BLOCK_1_ID, url: 'https://cal.example/boardline550e8400e29b41d4a716446655440000' }],
  });

  failSecondBlock = false;
  const retryAttempt = await client.addPlan(plan);
  assert.equal(gis.tokenRequests.length, 1);
  assert.equal(events.size, 2);
  assert.deepEqual(retryAttempt, {
    added: 1,
    updated: 1,
    failed: [],
    links: [
      { id: BLOCK_1_ID, url: 'https://cal.example/boardline550e8400e29b41d4a716446655440000' },
      { id: BLOCK_2_ID, url: 'https://cal.example/boardline123e4567e89b12d3a456426614174000' },
    ],
  });
  assert.deepEqual(calls, [
    'POST https://www.googleapis.com/calendar/v3/calendars/primary/events',
    'POST https://www.googleapis.com/calendar/v3/calendars/primary/events',
    'POST https://www.googleapis.com/calendar/v3/calendars/primary/events',
    'PATCH https://www.googleapis.com/calendar/v3/calendars/primary/events/boardline550e8400e29b41d4a716446655440000',
    'POST https://www.googleapis.com/calendar/v3/calendars/primary/events',
  ]);
});

test('handles popup closed, popup blocked, and access denied errors', async () => {
  for (const [outcome, expectedMessage] of [
    [{ popupError: { type: 'popup_closed' } }, /popup was closed/i],
    [{ popupError: { type: 'popup_failed_to_open' } }, /blocked or failed to open/i],
    [{ error: 'access_denied' }, /access was denied/i],
  ]) {
    const gis = createMockGis([outcome]);
    let fetchCalled = false;
    const client = createCalendarClient({
      clientId: 'client-123.apps.googleusercontent.com',
      loadIdentity: gis.loadIdentity,
      fetchImpl: async () => {
        fetchCalled = true;
        return jsonResponse(200, {});
      },
    });
    await assert.rejects(() => client.addPlan([makeBlock()]), expectedMessage);
    assert.equal(fetchCalled, false);
  }
});

test('refreshes token after local expiry and on HTTP 401 without exposing tokens', async () => {
  let currentTime = 1_000_000;
  const gis = createMockGis([
    { access_token: 'short-lived-token', expires_in: 120 },
    { access_token: 'refreshed-token-2', expires_in: 3600 },
    { access_token: 'reauthed-token-3', expires_in: 3600 },
  ]);
  const seenTokens = [];
  let force401Once = false;

  const client = createCalendarClient({
    clientId: 'client-123.apps.googleusercontent.com',
    loadIdentity: gis.loadIdentity,
    now: () => currentTime,
    fetchImpl: async (_url, init) => {
      seenTokens.push(init.headers.Authorization);
      if (force401Once) {
        force401Once = false;
        return jsonResponse(401, { error: { message: 'Invalid Credentials' } });
      }
      return jsonResponse(200, { id: 'ok', htmlLink: 'https://cal.example/ok' });
    },
  });

  await client.addPlan([makeBlock()]);
  assert.equal(gis.tokenRequests.length, 1);

  currentTime += 60_000;
  await client.addPlan([makeBlock()]);
  assert.equal(gis.tokenRequests.length, 1);

  currentTime += 40_000;
  await client.addPlan([makeBlock()]);
  assert.equal(gis.tokenRequests.length, 2);

  force401Once = true;
  const after401 = await client.addPlan([makeBlock()]);
  assert.equal(gis.tokenRequests.length, 3);
  assert.equal(after401.added, 1);

  assert.deepEqual(seenTokens, [
    'Bearer short-lived-token',
    'Bearer short-lived-token',
    'Bearer refreshed-token-2',
    'Bearer refreshed-token-2',
    'Bearer reauthed-token-3',
  ]);
});

test('default loadIdentity uses preloaded GIS or dynamically loads the GIS script in browser', async () => {
  const originalGoogle = globalThis.google;
  const originalDocument = globalThis.document;

  try {
    const preloadedGis = createMockGis([{ access_token: 'preloaded-token', expires_in: 3600 }]);
    globalThis.google = preloadedGis.google;
    const preloadedClient = createCalendarClient({
      clientId: 'client-123.apps.googleusercontent.com',
      fetchImpl: async () => jsonResponse(200, { htmlLink: 'https://cal.example/preloaded' }),
    });
    const preloadedResult = await preloadedClient.addPlan([makeBlock()]);
    assert.equal(preloadedResult.added, 1);

    delete globalThis.google;
    const appendedScripts = [];
    const dynamicGis = createMockGis([{ access_token: 'dynamic-token', expires_in: 3600 }]);

    globalThis.document = {
      querySelector: () => null,
      createElement(tag) {
        assert.equal(tag, 'script');
        const listeners = new Map();
        return {
          src: '',
          async: false,
          defer: false,
          addEventListener(type, fn) {
            listeners.set(type, fn);
          },
          removeEventListener(type) {
            listeners.delete(type);
          },
          triggerLoad() {
            globalThis.google = dynamicGis.google;
            listeners.get('load')?.();
          },
        };
      },
      head: {
        appendChild(script) {
          appendedScripts.push(script);
          queueMicrotask(() => script.triggerLoad());
        },
      },
    };

    const dynamicClient = createCalendarClient({
      clientId: 'client-123.apps.googleusercontent.com',
      fetchImpl: async (_url, init) => {
        assert.equal(init.headers.Authorization, 'Bearer dynamic-token');
        return jsonResponse(200, { htmlLink: 'https://cal.example/dynamic' });
      },
    });
    const dynamicResult = await dynamicClient.addPlan([makeBlock()]);
    assert.equal(dynamicResult.added, 1);
    assert.equal(appendedScripts.length, 1);
    assert.equal(appendedScripts[0].src, 'https://accounts.google.com/gsi/client');
    assert.equal(appendedScripts[0].async, true);
    assert.equal(appendedScripts[0].defer, true);
  } finally {
    if (originalGoogle === undefined) delete globalThis.google;
    else globalThis.google = originalGoogle;
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  }
});
