const test = require('node:test');
const assert = require('node:assert/strict');
const captions = require('../listeningCaptions.js');

test('SRT and WebVTT keep real cue boundaries and safely separate bilingual lines', () => {
  const vtt = '\uFEFFWEBVTT\r\n\r\nNOTE a comment\r\n\r\nintro\r\n00:01.250 --> 00:02.700 align:start\r\n<i>Tea &amp; coffee?</i>\r\n茶和咖啡？';
  assert.deepEqual(captions.parse(vtt), [{ start: 1.25, end: 2.7, en: 'Tea & coffee?', zh: '茶和咖啡？' }]);
  const srt = '1\n00:00:01,250 --> 00:00:02,700\n茶和咖啡？\nTea &amp;\ncoffee?\n\n2\n00:00:03,000 --> 00:00:04,000\nJust tea.';
  assert.deepEqual(captions.parse(srt), [...captions.parse(vtt), { start: 3, end: 4, en: 'Just tea.', zh: '' }]);
  for (const bad of ['', '1\n00:00:04,000 --> 00:00:03,000\nHello', 'WEBVTT\n\n01:00.000 --> 01:01.000\n你好']) {
    assert.throws(() => captions.parse(bad));
  }
  assert.throws(() => captions.parse(srt.replace('00:00:03,000', '00:00:00,001')), /排列顺序/);
});

test('real recordings retain all original credits, and the two-sentence clip has distinct playback ranges', () => {
  const human = require('../data/humanAudio.js'), sets = captions.recordings(human);
  const cues = sets.flatMap(set => set.cues);
  assert.equal(sets.length, 6);
  assert.equal(new Set(cues.map(c => c.src)).size, human.length);
  assert.ok(cues.every(c => c.en && c.zh && c.clip.sourceUrl && c.clip.speaker));
  const telephone = cues.filter(c => c.clip.id === 'human-951117');
  assert.equal(telephone.length, 2);
  assert.equal(telephone[0].end, telephone[1].start);
  assert.equal(telephone.map(c => c.en).join(' '), telephone[0].clip.text);
});

test('Whisper timing can end at the decoded file duration, never inventing equal-length slices', () => {
  assert.deepEqual(captions.fromTranscription([{ timestamp: [0.32, 1.5], text: ' One.' }, { timestamp: [1.9, null], text: ' Two.' }], 2.7),
    [{ start: 0.32, end: 1.5, en: 'One.', zh: '' }, { start: 1.9, end: 2.7, en: 'Two.', zh: '' }]);
  assert.throws(() => captions.fromTranscription([{ timestamp: [null, null], text: ' No time.' }], 8));
});

test('free translation sends one sentence, omits credentials, and surfaces quota and size failures', async () => {
  const signal = new AbortController().signal;
  const fake = (body, status = 200) => async (url, options) => {
    assert.deepEqual([...url.searchParams.keys()], ['q', 'langpair']);
    assert.equal(url.origin, 'https://api.mymemory.translated.net');
    assert.equal(url.searchParams.get('q'), 'Tea?');
    assert.equal(options.credentials, 'omit'); assert.equal(options.signal, signal);
    return { status, ok: status === 200, json: async () => body };
  };
  assert.equal(await captions.translate('Tea?', signal, fake({ responseStatus: '200', responseData: { translatedText: '茶&#xff1f;' } })), '茶？');
  await assert.rejects(captions.translate('Tea?', signal, fake({ quotaFinished: true, responseStatus: 200 })), /额度/);
  await assert.rejects(captions.translate('Tea?', signal, fake({}, 429)), /额度/);
  await assert.rejects(captions.translate('Tea?', signal, fake({ responseStatus: 200 })), /没有得到译文/);
  await assert.rejects(captions.translate('é'.repeat(251), signal, () => assert.fail('over limit')), /长度限制/);
});
