const assert = require('node:assert/strict');
const path = require('node:path');
const { startApp, navigate, storageKey, appFile } = require('./browser-helpers.cjs');
const recording = path.resolve(__dirname, '../assets/human-audio/951117.mp3');
const endpoint = 'https://api.mymemory.translated.net/get';
const bilingual = '1\n00:00:00,000 --> 00:00:01,460\nThe line is busy now.\n现在占线。\n\n2\n00:00:01,460 --> 00:00:02,810\nPlease hold the line.';

(async () => {
  const app = await startApp(), base = process.env.INTENSIVE_BASE_URL || app.url;
  const liveTranslation = process.env.INTENSIVE_LIVE_TRANSLATION === '1';
  if (process.env.INTENSIVE_BASE_URL) assert.notEqual(process.env.TEST_OFFLINE_FIXTURE, '1');
  const context = await app.newContext();
  const errors = [], online = [];
  const snapshot = page => page.evaluate(() => JSON.parse(JSON.stringify(progressPayload())));
  const subtitleFile = text => ({ name: 'phone.srt', mimeType: 'application/x-subrip', buffer: Buffer.from(text) });
  await context.route('https://daily-english-private-sync.feyloom36.chatgpt.site/**', route => route.abort());
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', req => { if (req.url().startsWith(endpoint)) online.push(new URL(req.url())); });
  page.on('dialog', d => d.accept());
  let quota = true;
  if (!liveTranslation) await page.route(endpoint + '*', route => route.fulfill({
    headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' },
    body: JSON.stringify(quota ? { responseStatus: 429, quotaFinished: true } : { responseStatus: 200, responseData: { translatedText: '请稍候。' } })
  }));
  await page.addInitScript(() => {
    const AudioClass = window.Audio;
    window.observedStops = [];
    window.Audio = function (...args) {
      const audio = new AudioClass(...args);
      const pause = audio.pause.bind(audio);
      audio.pause = () => { if (audio.currentTime > 0) window.observedStops.push(audio.currentTime); pause(); };
      window.lastRecording = audio;
      return audio;
    };
    window.Audio.prototype = AudioClass.prototype;
  });
  async function open() {
    await navigate(page, 'listening');
    if (!await page.locator('#intensiveAssistant').evaluate(el => el.open)) await page.locator('#intensiveAssistant > summary').click();
  }
  async function importFiles(text) {
    if (!await page.locator('#intensiveFiles').evaluate(el => el.open)) await page.locator('#intensiveFiles > summary').click();
    await page.locator('#intensiveAudioFile').setInputFiles(recording);
    await page.locator('#intensiveSubtitleFile').setInputFiles(text == null ? [] : subtitleFile(text));
    await page.locator('#intensiveLoad').click();
    await page.waitForFunction(() => !document.querySelector('#intensiveLoad').disabled, null, { timeout: 190000 });
  }
  try {
    assert.equal((await page.goto(base)).status(), 200);
    assert.equal(await page.evaluate(() => dailyEnglishStudioReady), true);
    await page.evaluate(() => {
      const p = freshProgressCopy(), id = EXPRESSIONS[0].id;
      p.learned.add(id); p.favorites.add(id); p.quiz = { correct: 2, total: 4 };
      ReviewEngine.noteStudy(p, id);
      const old = CustomExpressions.create(p, { phrase: 'An earlier saved expression.', meaning_cn: '之前存过的一句。' });
      Object.assign(p, old); ReviewEngine.noteStudy(p, old.customExpressions.at(-1).id);
      if (!persistReplacement(p)) throw Error('Could not seed isolated progress');
    });
    const before = await snapshot(page);
    await open();
    await page.locator('#intensiveMaterial').selectOption('a2');
    assert.equal(await page.locator('#intensiveCues button').count(), 5);
    await page.locator('#intensiveCaptions').selectOption('hidden');
    assert.equal(await page.locator('#intensiveCues [lang=en]:visible').count(), 0);
    await page.locator('#intensiveCaptions').selectOption('english');
    assert.equal(await page.locator('#intensiveCues [lang=zh-CN]:visible').count(), 0);
    await page.locator('#intensiveCaptions').selectOption('both');
    await page.locator('#intensiveCues button').nth(3).click();
    await page.waitForFunction(() => document.querySelector('#intensiveStop').disabled && observedStops.length);
    const end = await page.evaluate(() => observedStops.at(-1));
    assert.ok(end > 1.35 && end < 1.85, `first sentence stopped at ${end}s`);
    await page.locator('#intensiveSequence').click();
    await page.waitForFunction(() => document.querySelector('#intensivePosition').textContent.includes('5 / 5') && !lastRecording.paused && lastRecording.currentTime >= 1.45);
    await page.locator('#intensiveStop').click();
    assert.deepEqual(await snapshot(page), before);
    console.log('PASS bilingual modes and timed original-recording replay/sequence preserve prior learning');

    await importFiles(bilingual);
    assert.equal(await page.locator('#intensiveMaterial').inputValue(), 'local');
    assert.equal(await page.locator('#intensiveCues button').count(), 2);
    await importFiles(bilingual.replace('00:00:02,810', '00:00:42,810'));
    assert.match(await page.locator('#intensiveImportStatus').textContent(), /超出/);
    assert.equal(await page.locator('#intensiveCues button').count(), 2);
    await page.locator('#intensiveFiles > summary').click();
    await page.locator('#intensiveCues button').nth(1).click();
    await page.waitForFunction(() => !lastRecording.paused && lastRecording.src.startsWith('blob:') && lastRecording.currentTime >= 1.46);
    assert.equal(online.length, 0);
    await page.locator('#intensiveTranslate').click();
    if (!liveTranslation) {
      await page.waitForFunction(() => document.querySelector('#intensiveStatus').textContent.includes('额度'));
      assert.equal(await page.locator('#intensiveSave').isEnabled(), true);
      quota = false; await page.locator('#intensiveTranslate').click();
    }
    await page.waitForFunction(() => document.querySelector('#intensiveStatus').textContent.includes('来自 MyMemory'));
    const translated = await page.locator('#intensiveCues [lang=zh-CN]').nth(1).textContent();
    assert.match(translated, /\p{Script=Han}/u);
    assert.ok(online.length && online.every(u => u.searchParams.get('q') === 'Please hold the line.' && [...u.searchParams].length === 2));
    console.log(`PASS local file plus subtitles, accurate second cue, rejected mismatched file; ${liveTranslation ? 'live MyMemory' : 'fixture quota and recovery'}`);

    await page.locator('#intensiveSave').click();
    assert.equal(await page.locator('#customPhrase').inputValue(), 'Please hold the line.');
    assert.equal(await page.locator('#customMeaning').inputValue(), translated);
    await page.locator('#cancelExpressionBtn').click();
    assert.deepEqual(await snapshot(page), before);
    await page.locator('#intensiveSave').click();
    await page.locator('#customConfirmed').check();
    await page.evaluate(key => {
      window.originalSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) { if (k === key) throw Error('quota'); return originalSetItem.call(this, k, v); };
    }, storageKey);
    await page.locator('#expressionForm [type=submit]').click();
    assert.match(await page.locator('#expressionError').textContent(), /保存失败/);
    assert.deepEqual(await snapshot(page), before);
    await page.evaluate(() => { Storage.prototype.setItem = originalSetItem; });
    await page.locator('#expressionForm [type=submit]').click();
    await page.locator('#expressionDialog').waitFor({ state: 'hidden' });
    const after = await snapshot(page), saved = after.customExpressions.at(-1);
    assert.equal(saved.provenance, 'model-assisted');
    assert.deepEqual(after.customExpressions.slice(0,-1), before.customExpressions);
    const { [saved.id]: entry, ...oldSchedule } = after.reviewSchedule;
    assert.ok(Date.parse(entry.nextDueAt) <= Date.now());
    assert.deepEqual(oldSchedule, before.reviewSchedule);
    for (const key of Object.keys(before).filter(k => !['customExpressions','reviewSchedule'].includes(k))) assert.deepEqual(after[key], before[key], key);
    assert.equal(await page.locator('#intensiveSave').isDisabled(), true);
    await page.locator('#intensiveReview').click();
    assert.ok((await page.locator('#recallPrompt').textContent()).includes(translated));
    await page.reload(); await page.evaluate(() => dailyEnglishStudioReady);
    assert.deepEqual(await snapshot(page), after);
    console.log('PASS confirmation, quota failure, retry, duplicate guard, actual review prompt and reload with every prior field retained');

    await page.setViewportSize({ width: 360, height: 800 });
    await open();
    await importFiles(null);
    assert.equal(await page.locator('#intensiveMaterial').inputValue(), 'local', await page.locator('#intensiveImportStatus').textContent());
    assert.match(await page.locator('#intensiveCues').innerText(), /line/i);
    assert.match(await page.locator('#intensiveCredit').textContent(), /本机转写/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await page.locator('#intensiveReplay').click();
    await navigate(page,'library');
    assert.equal(await page.evaluate(() => EnglishSpeech.isActive()), false);
    assert.deepEqual(await snapshot(page), after);
    assert.deepEqual(errors, []);
    console.log('PASS local Whisper timed captions from real audio, mobile layout and playback cancellation');
    if (!process.env.INTENSIVE_BASE_URL) {
      const cached = await app.newContext();
      try {
        const oldPage = await cached.newPage();
        const html = appFile('/').body.toString().replace(/(<section id="view-listening"[^>]*>)[\s\S]*?<\/section>/, '$1</section>');
        await oldPage.route(app.url + '/', route => route.fulfill({ contentType: 'text/html', body: html }));
        await oldPage.goto(app.url);
        assert.equal(await oldPage.evaluate(() => dailyEnglishStudioReady), true);
        await navigate(oldPage, 'listening'); assert.equal(await oldPage.locator('#listeningSource').isVisible(), true);
        await oldPage.close();
        const partial = await cached.newPage();
        await partial.route('**/listeningCaptions.js', route => route.abort());
        await partial.goto(app.url); assert.equal(await partial.evaluate(() => dailyEnglishStudioReady), true);
        await navigate(partial, 'listening'); assert.equal(await partial.locator('#intensiveAssistant').isHidden(), true);
        assert.equal(await partial.locator('#listeningSource').isVisible(), true);
      } finally { await cached.close(); }
      console.log('PASS previous HTML and missing optional captions script both retain the original studio');
    }
  } finally { await context.close(); await app.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
