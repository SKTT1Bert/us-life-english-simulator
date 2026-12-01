import { CaptionError, googleCaptions, MAX_WAV_BYTES, wavDuration } from '../../geminiCaptions.mjs';

const ORIGIN = 'https://sktt1bert.github.io';
const STATUSES = { unavailable: 503, audio: 422, quota: 429, empty: 422, invalid: 502, blocked: 422, network: 502, timeout: 504 };

function reply(status, data, origin) {
  const headers = { 'Cache-Control': 'no-store', Vary: 'Origin', 'X-Content-Type-Options': 'nosniff' };
  if (origin === ORIGIN) Object.assign(headers, { 'Access-Control-Allow-Origin': ORIGIN,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' });
  return data == null ? new Response(null, { status, headers }) : Response.json(data, { status, headers });
}

async function readAudio(request) {
  if (request.headers.get('Content-Type')?.toLowerCase() !== 'audio/wav' || !request.body ||
      Number(request.headers.get('Content-Length')) > MAX_WAV_BYTES) throw new CaptionError('audio');
  const reader = request.body.getReader(), chunks = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_WAV_BYTES) { await reader.cancel(); throw new CaptionError('audio'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const wav = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { wav.set(chunk, offset); offset += chunk.length; }
  wavDuration(wav);
  return wav;
}

// Two fixed counters. D1 serializes this conditional update even across isolates.
async function reserve(db, period, span, max, now) {
  const expires = (Math.floor(now / span) + 1) * span;
  const row = await db.prepare(`INSERT INTO sync_rate_limits (bucket, requests, expires_at) VALUES (?, 1, ?)
    ON CONFLICT(bucket) DO UPDATE SET
      requests = CASE WHEN expires_at <= ? THEN 1 ELSE requests + 1 END, expires_at = excluded.expires_at
    WHERE expires_at <= ? OR requests < ? RETURNING requests`).bind('captions:' + period, expires, now, now, max).first();
  if (!row) throw new CaptionError('quota');
}

export async function handleCaptions(request, env, send = fetch) {
  const origin = request.headers.get('Origin');
  if (origin !== ORIGIN) return reply(403, { error: 'origin' }, null);
  if (request.method === 'OPTIONS') return reply(204, null, origin);
  const enabled = Boolean(env.DAILY_ENGLISH_GEMINI_API_KEY && env.DB);
  if (request.method === 'GET') return reply(200, { available: enabled }, origin);
  if (request.method !== 'POST') return reply(405, { error: 'method' }, origin);
  if (!enabled) return reply(503, { error: 'unavailable' }, origin);
  let timeout, abort;
  try {
    const wav = await readAudio(request);
    const now = Date.now();
    await reserve(env.DB, 'minute', 60000, 3, now);
    await reserve(env.DB, 'day', 86400000, 20, now);
    const controller = new AbortController();
    abort = () => controller.abort();
    request.signal.addEventListener('abort', abort, { once: true });
    if (request.signal.aborted) abort();
    timeout = setTimeout(abort, 95000);
    const cues = await googleCaptions(wav, env.DAILY_ENGLISH_GEMINI_API_KEY, controller.signal, send);
    return reply(200, { cues }, origin);
  } catch (error) {
    const code = error?.name === 'AbortError' ? 'timeout'
      : error instanceof CaptionError && Object.hasOwn(STATUSES, error.code) ? error.code
      : error instanceof TypeError ? 'network' : 'unavailable';
    return reply(STATUSES[code], { error: code }, origin);
  } finally {
    clearTimeout(timeout);
    if (abort) request.signal.removeEventListener('abort', abort);
  }
}
