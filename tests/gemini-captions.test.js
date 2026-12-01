const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const api = import('../geminiCaptions.mjs');
const service = import('../services/captions/handler.mjs');
const rows = [{ startMs: 120, endMs: 950, en: 'Good morning.', zh: '早上好。' }];
const completed = (cues = rows) => ({ candidates: [{ finishReason: 'STOP', content: {
  parts: [{ text: 'internal thought', thought: true }, { text: JSON.stringify(cues) }] } }] });
const origin = 'https://sktt1bert.github.io';
const url = 'https://example.test/api/captions';

test('captures only 16 kHz mono PCM, with a real duration and no file metadata', async () => {
  const { encodeWav, wavDuration, MAX_SECONDS, SAMPLE_RATE } = await api;
  const wav = encodeWav(Float32Array.of(-1, 1, 0, 0.5));
  assert.equal(wav.byteLength, 52);
  const v = new DataView(wav.buffer);
  assert.deepEqual([44, 46, 48, 50].map(i => v.getInt16(i, true)), [-32768,32767,0,16384]);
  assert.equal(wavDuration(encodeWav(new Float32Array(MAX_SECONDS * SAMPLE_RATE))), 300000);
  assert.throws(() => encodeWav(new Float32Array(MAX_SECONDS * SAMPLE_RATE + 1)), { code: 'audio' });
  for (const offset of [0, 4, 8, 12, 16, 20, 22, 24, 28, 32, 34, 36, 40]) {
    const invalid = wav.slice(); invalid[offset] ^= 1;
    assert.throws(() => wavDuration(invalid), { code: 'audio' });
  }
});

test('accepts actual bilingual timed sentences and rejects malformed, overlapping or truncated responses', async () => {
  const { validateCues, googleCaptions, encodeWav } = await api;
  assert.deepEqual(validateCues([{...rows[0], endMs: 1100}], 1000), [{...rows[0], endMs: 1000}]);
  for (const bad of [null, {cues: rows}, [...rows,...rows], [{...rows[0], startMs: -3}],
    [{...rows[0], startMs: 5.5}], [{...rows[0], endMs: 1251}], [{...rows[0], en: null}], [{...rows[0], zh: 'English'}]]) {
    assert.throws(() => validateCues(bad, 1000), { code: 'invalid' });
  }
  const wav = encodeWav(new Float32Array(16000));
  await assert.rejects(googleCaptions(wav, 'fixture', undefined, () => Response.json(completed([]))), { code: 'empty' });
  for (const [payload, code] of [[{ candidates: [{ finishReason: 'MAX_TOKENS' }] }, 'invalid'],
    [{ promptFeedback: { blockReason: 'SAFETY' } }, 'blocked'], [{candidates:[{finishReason:'STOP'}]}, 'invalid']]) {
    await assert.rejects(googleCaptions(wav, 'fixture', undefined, () => Response.json(payload)), { code });
  }
  for (const [status,code] of [[302,'network'],[403,'key'],[429,'quota'],[503,'network']]) {
    await assert.rejects(googleCaptions(wav, 'fixture', undefined, () => new Response(null,{status})), { code });
  }
});

test('relay checks origin, configuration and WAV before contacting Google, enforces its fixed quota and never reads learning records', async () => {
  const { encodeWav } = await api, { handleCaptions } = await service;
  const wav = encodeWav(new Float32Array(16000));
  const sql = new DatabaseSync(':memory:');
  sql.exec('CREATE TABLE sync_rate_limits(bucket TEXT PRIMARY KEY, requests INTEGER, expires_at INTEGER)');
  const env = { DAILY_ENGLISH_GEMINI_API_KEY: 'dedicated-test-key',
    DB: { prepare(statement) { return { bind(...params) { return { first: () => sql.prepare(statement).get(...params) }; } }; } } };
  let calls = 0;
  async function provider(target, init) {
    calls++;
    assert.equal(target, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
    assert.equal(init.headers['x-goog-api-key'], 'dedicated-test-key');
    assert.equal(init.redirect, 'manual');
    const body = JSON.parse(init.body);
    assert.deepEqual(Object.keys(body).sort(), ['contents','generationConfig']);
    assert.deepEqual(Buffer.from(body.contents[0].parts[1].inlineData.data,'base64'), Buffer.from(wav));
    return Response.json(completed());
  }
  const make = (method, payload, from = origin) => new Request(url, { method, headers: { Origin: from, 'Content-Type': 'audio/wav' }, body: payload });
  try {
    const preflight = await handleCaptions(make('OPTIONS'), env, provider);
    assert.equal(preflight.status, 204); assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), origin);
    assert.deepEqual(await (await handleCaptions(make('GET'), {}, provider)).json(), { available: false });
    assert.equal((await handleCaptions(make('POST', wav), {}, provider)).status, 503);
    assert.equal((await handleCaptions(make('POST', wav, 'https://another.test'), env, provider)).status, 403);
    assert.equal((await handleCaptions(make('POST', 'not audio'), env, provider)).status, 422);
    assert.equal(calls, 0);
    const admitted = await Promise.all(Array.from({length: 5}, () => handleCaptions(make('POST', wav), env, provider)));
    assert.deepEqual(admitted.map(x => x.status).sort(), [200,200,200,429,429]);
    assert.deepEqual(await admitted.find(x => x.ok).json(), { cues: rows });
    sql.exec("UPDATE sync_rate_limits SET requests = CASE WHEN bucket='captions:day' THEN 20 ELSE 0 END");
    assert.equal((await handleCaptions(make('POST', wav), env, provider)).status, 429);
    assert.equal(calls, 3);
    sql.exec('UPDATE sync_rate_limits SET expires_at=0');
    assert.equal((await handleCaptions(make('POST', wav), env, provider)).status, 200);
  } finally { sql.close(); }
});
