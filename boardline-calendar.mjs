const CALENDAR_EVENTS_URL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const CALENDAR_OWNED_SCOPE = 'https://www.googleapis.com/auth/calendar.events.owned';
const GIS_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';
const EVENT_ID_PREFIX = 'boardline';
const IST_OFFSET_MS = 330 * 60_000;
const REQUEST_TIMEOUT_MS = 15_000;
const DEFAULT_TOKEN_TTL_SEC = 3600;
const EXPIRY_BUFFER_MS = 30_000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_KINDS = new Set(['study', 'revision', 'break']);

class AuthAcquisitionError extends Error {}

let sharedGsiLoadPromise = null;

function getLoadedGsi() {
  const oauth2 = globalThis.google?.accounts?.oauth2;
  return typeof oauth2?.initTokenClient === 'function' ? globalThis.google : null;
}

/**
 * Dynamically loads the Google Identity Services script if not already present.
 * @returns {Promise<typeof globalThis.google>}
 */
function defaultLoadIdentity() {
  const existingGsi = getLoadedGsi();
  if (existingGsi) return Promise.resolve(existingGsi);
  if (sharedGsiLoadPromise) return sharedGsiLoadPromise;
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return Promise.reject(new Error('Google Identity Services cannot be loaded outside a browser environment.'));
  }

  sharedGsiLoadPromise = new Promise((resolve, reject) => {
    const existingScript = document.querySelector?.(`script[src="${GIS_SCRIPT_SRC}"]`);
    const script = existingScript ?? document.createElement('script');

    const cleanup = () => {
      script.removeEventListener?.('load', onLoad);
      script.removeEventListener?.('error', onError);
    };
    const onLoad = () => {
      cleanup();
      sharedGsiLoadPromise = null;
      const loaded = getLoadedGsi();
      if (loaded) {
        resolve(loaded);
      } else {
        reject(new Error('Google Identity Services loaded without OAuth2 token support.'));
      }
    };
    const onError = () => {
      cleanup();
      sharedGsiLoadPromise = null;
      script.remove?.();
      reject(new Error('Failed to load Google Identity Services script.'));
    };

    script.addEventListener('load', onLoad, { once: true });
    script.addEventListener('error', onError, { once: true });

    if (!existingScript) {
      script.src = GIS_SCRIPT_SRC;
      script.async = true;
      script.defer = true;
      const target = document.head ?? document.documentElement ?? document.body;
      if (!target) {
        cleanup();
        sharedGsiLoadPromise = null;
        reject(new Error('Browser document has no container to load Google Identity Services.'));
        return;
      }
      target.appendChild(script);
    } else {
      const loadedAfterListen = getLoadedGsi();
      if (loadedAfterListen) {
        cleanup();
        resolve(loadedAfterListen);
      }
    }
  });

  return sharedGsiLoadPromise;
}

/**
 * Formats epoch milliseconds into an RFC3339 timestamp in Asia/Kolkata (+05:30).
 * @param {number} epochMs
 * @returns {string}
 */
function formatIstRfc3339(epochMs) {
  const shifted = new Date(epochMs + IST_OFFSET_MS);
  const year = String(shifted.getUTCFullYear()).padStart(4, '0');
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  const hour = String(shifted.getUTCHours()).padStart(2, '0');
  const minute = String(shifted.getUTCMinutes()).padStart(2, '0');
  const second = String(shifted.getUTCSeconds()).padStart(2, '0');
  return `${year}-${month}-${day}T${hour}:${minute}:${second}+05:30`;
}

function toStableEventId(uuid) {
  return EVENT_ID_PREFIX + uuid.replaceAll('-', '').toLowerCase();
}

function requireNonEmptyText(value, label) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new RangeError(`Plan block ${label} must be a non-empty string.`);
  }
  return value.trim();
}

function validateAndBuildEntries(blocks) {
  if (!Array.isArray(blocks)) {
    throw new TypeError('Plan blocks must be an array.');
  }
  const seenIds = new Set();
  const entries = [];

  for (const block of blocks) {
    if (!block || typeof block !== 'object') {
      throw new TypeError('Each plan block must be an object.');
    }
    if (!VALID_KINDS.has(block.kind)) {
      throw new RangeError('Each plan block kind must be "study", "revision", or "break".');
    }
    if (block.kind === 'break') {
      continue;
    }
    if (typeof block.id !== 'string' || !UUID_PATTERN.test(block.id)) {
      throw new RangeError('Each study or revision block must have a valid UUID id.');
    }
    const normalizedUuid = block.id.toLowerCase();
    if (seenIds.has(normalizedUuid)) {
      throw new RangeError(`Duplicate plan block id: ${block.id}`);
    }
    seenIds.add(normalizedUuid);

    const title = requireNonEmptyText(block.title, 'title');
    const subject = requireNonEmptyText(block.subject, 'subject');
    if (typeof block.startsAt !== 'number' || !Number.isFinite(block.startsAt)) {
      throw new RangeError('Each plan block must have a valid startsAt epoch millisecond timestamp.');
    }
    if (typeof block.endsAt !== 'number' || !Number.isFinite(block.endsAt) || block.endsAt <= block.startsAt) {
      throw new RangeError('Each plan block endsAt must be a finite timestamp after startsAt.');
    }
    if (block.focus !== undefined && block.focus !== null && typeof block.focus !== 'string') {
      throw new TypeError('Plan block focus must be a string when provided.');
    }

    const focus = typeof block.focus === 'string' ? block.focus.trim() : '';
    const eventId = toStableEventId(normalizedUuid);
    const summary = block.kind === 'revision'
      ? `Revision: ${title} · ${subject}`
      : `${title} · ${subject}`;
    const descriptionLines = [
      `Subject: ${subject}`,
      `Type: ${block.kind === 'revision' ? 'Revision' : 'Study'}`,
    ];
    if (focus) {
      descriptionLines.push(`Focus: ${focus}`);
    }
    descriptionLines.push('Planned with Boardline');

    entries.push({
      blockId: block.id,
      eventId,
      payload: {
        id: eventId,
        summary,
        description: descriptionLines.join('\n'),
        start: { dateTime: formatIstRfc3339(block.startsAt), timeZone: 'Asia/Kolkata' },
        end: { dateTime: formatIstRfc3339(block.endsAt), timeZone: 'Asia/Kolkata' },
      },
    });
  }

  return entries;
}

function mapGisPopupError(err) {
  if (err?.type === 'popup_closed') {
    return new Error('Google sign-in popup was closed before authorization completed.');
  }
  if (err?.type === 'popup_failed_to_open') {
    return new Error('Google sign-in popup was blocked or failed to open.');
  }
  return new Error(err?.message || 'Google Calendar authorization failed.');
}

function mapGisTokenError(response) {
  if (response?.error === 'access_denied') {
    return new Error('Google Calendar access was denied.');
  }
  if (response?.error_description) {
    return new Error(response.error_description);
  }
  return new Error(`Google Calendar authorization failed (${response?.error || 'unknown_error'}).`);
}

async function readJsonSafely(response) {
  if (typeof response?.json !== 'function') return null;
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function extractErrorMessage(response) {
  const data = await readJsonSafely(response);
  const apiMessage = data?.error?.message;
  if (typeof apiMessage === 'string' && apiMessage.trim()) {
    return apiMessage.trim();
  }
  if (response.status === 401) {
    return 'Google Calendar authorization expired or was rejected.';
  }
  if (response.status === 403) {
    return 'Google Calendar permission denied.';
  }
  if (response.status === 429) {
    return 'Google Calendar rate limit reached. Try again later.';
  }
  return `Google Calendar request failed (HTTP ${response.status}).`;
}

function buildRequestInit(method, token, body) {
  const init = {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    cache: 'no-store',
  };
  if (typeof AbortSignal?.timeout === 'function') {
    init.signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  }
  return init;
}

/**
 * Creates a Google Calendar browser client using the GIS token model and REST API.
 * @param {{
 *   clientId?: string,
 *   fetchImpl?: typeof globalThis.fetch,
 *   loadIdentity?: () => Promise<typeof globalThis.google> | typeof globalThis.google,
 *   now?: () => number,
 * }} [options]
 */
export function createCalendarClient({
  clientId,
  fetchImpl = globalThis.fetch,
  loadIdentity = defaultLoadIdentity,
  now = Date.now,
} = {}) {
  const normalizedClientId = typeof clientId === 'string' ? clientId.trim() : '';

  let accessToken = null;
  let tokenExpiresAt = 0;
  let tokenClient = null;
  let tokenClientOAuth2 = null;
  let pendingAuthRequest = null;
  let inFlightAuthPromise = null;

  function isConfigured() {
    return normalizedClientId.length > 0;
  }

  function clearToken() {
    accessToken = null;
    tokenExpiresAt = 0;
  }

  function hasValidToken() {
    return typeof accessToken === 'string' && accessToken.length > 0 && now() < tokenExpiresAt;
  }

  function storeTokenResponse(response) {
    const token = response?.access_token;
    if (typeof token !== 'string' || !token) {
      throw new Error('Google Identity Services did not return an access token.');
    }
    const rawExpiry = response.expires_in === undefined || response.expires_in === null
      ? DEFAULT_TOKEN_TTL_SEC
      : Number(response.expires_in);
    const ttlSeconds = Number.isFinite(rawExpiry) && rawExpiry >= 0 ? rawExpiry : DEFAULT_TOKEN_TTL_SEC;
    const ttlMs = ttlSeconds > 60 ? ttlSeconds * 1000 - EXPIRY_BUFFER_MS : ttlSeconds * 1000;
    accessToken = token;
    tokenExpiresAt = now() + ttlMs;
    return accessToken;
  }

  async function ensureTokenClient() {
    if (!isConfigured()) {
      throw new Error('Google Calendar sync is not configured: missing OAuth client ID.');
    }
    if (typeof loadIdentity !== 'function') {
      throw new Error('Google Identity Services loader is not available.');
    }
    const gsi = (await loadIdentity()) ?? globalThis.google;
    const oauth2 = gsi?.accounts?.oauth2;
    if (typeof oauth2?.initTokenClient !== 'function') {
      throw new Error('Google Identity Services OAuth2 token client is unavailable.');
    }
    if (!tokenClient || tokenClientOAuth2 !== oauth2) {
      tokenClientOAuth2 = oauth2;
      tokenClient = oauth2.initTokenClient({
        client_id: normalizedClientId,
        scope: CALENDAR_OWNED_SCOPE,
        callback: (response) => {
          const pending = pendingAuthRequest;
          if (!pending) return;
          pendingAuthRequest = null;
          if (response?.error) {
            clearToken();
            pending.reject(mapGisTokenError(response));
            return;
          }
          try {
            pending.resolve(storeTokenResponse(response));
          } catch (err) {
            clearToken();
            pending.reject(err);
          }
        },
        error_callback: (err) => {
          const pending = pendingAuthRequest;
          if (!pending) return;
          pendingAuthRequest = null;
          clearToken();
          pending.reject(mapGisPopupError(err));
        },
      });
    }
    return tokenClient;
  }

  async function ensureAccessToken({ forceRefresh = false } = {}) {
    if (!forceRefresh && hasValidToken()) {
      return accessToken;
    }
    if (forceRefresh) {
      clearToken();
    }
    if (inFlightAuthPromise) {
      return inFlightAuthPromise;
    }

    inFlightAuthPromise = (async () => {
      try {
        const client = await ensureTokenClient();
        if (!forceRefresh && hasValidToken()) {
          return accessToken;
        }
        return await new Promise((resolve, reject) => {
          pendingAuthRequest = { resolve, reject };
          try {
            client.requestAccessToken({ prompt: '' });
          } catch (err) {
            pendingAuthRequest = null;
            clearToken();
            reject(err instanceof Error ? err : new Error('Failed to request Google Calendar authorization.'));
          }
        });
      } catch (err) {
        const message = err instanceof Error && err.message ? err.message : 'Google Calendar authorization failed.';
        throw new AuthAcquisitionError(message);
      }
    })();

    try {
      return await inFlightAuthPromise;
    } finally {
      inFlightAuthPromise = null;
    }
  }

  async function sendAuthorized(url, method, body, currentToken) {
    let token = currentToken;
    let response = await fetchImpl(url, buildRequestInit(method, token, body));
    if (response.status === 401) {
      token = await ensureAccessToken({ forceRefresh: true });
      response = await fetchImpl(url, buildRequestInit(method, token, body));
    }
    return { response, token };
  }

  async function addPlan(blocks) {
    const entries = validateAndBuildEntries(blocks);
    if (entries.length === 0) {
      return { added: 0, updated: 0, failed: [], links: [] };
    }
    if (typeof fetchImpl !== 'function') {
      throw new Error('A valid fetch implementation is required to sync with Google Calendar.');
    }

    let token = await ensureAccessToken();
    let added = 0;
    let updated = 0;
    const failed = [];
    const links = [];

    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index];
      try {
        if (!hasValidToken()) {
          token = await ensureAccessToken({ forceRefresh: true });
        }
        const postResult = await sendAuthorized(CALENDAR_EVENTS_URL, 'POST', entry.payload, token);
        token = postResult.token;
        let finalResponse = postResult.response;
        let wasUpdate = false;

        if (finalResponse.status === 409) {
          wasUpdate = true;
          const { id: _omittedId, ...patchBody } = entry.payload;
          const patchUrl = `${CALENDAR_EVENTS_URL}/${encodeURIComponent(entry.eventId)}`;
          const patchResult = await sendAuthorized(patchUrl, 'PATCH', patchBody, token);
          token = patchResult.token;
          finalResponse = patchResult.response;
        }

        if (finalResponse.ok) {
          if (wasUpdate) {
            updated += 1;
          } else {
            added += 1;
          }
          const data = await readJsonSafely(finalResponse);
          if (typeof data?.htmlLink === 'string' && data.htmlLink) {
            links.push({ id: entry.blockId, url: data.htmlLink });
          }
        } else {
          failed.push({ id: entry.blockId, message: await extractErrorMessage(finalResponse) });
        }
      } catch (err) {
        const message = err instanceof Error && err.message ? err.message : 'Failed to sync calendar event.';
        if (err instanceof AuthAcquisitionError) {
          for (let rest = index; rest < entries.length; rest += 1) {
            failed.push({ id: entries[rest].blockId, message });
          }
          break;
        }
        failed.push({ id: entry.blockId, message });
      }
    }

    return { added, updated, failed, links };
  }

  return {
    isConfigured,
    preload: ensureTokenClient,
    addPlan,
  };
}
