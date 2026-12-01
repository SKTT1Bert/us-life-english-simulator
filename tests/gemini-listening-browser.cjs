const assert = require('node:assert/strict');
const fs = require('node:fs');
const { isDeepStrictEqual } = require('node:util');
const path = require('node:path');
const { startApp, navigate, storageKey } = require('./browser-helpers.cjs');

const recording = path.resolve(__dirname, '../assets/human-audio/951117.mp3');
const cues = [{ startMs: 0, endMs: 1410, en: 'The line is busy now.', zh: '现在占线。' },
  { startMs: 1460, endMs: 2780, en: 'Please hold the line.', zh: '请别挂电话。' }];
const live = process.env.GEMINI_LIVE_MODE;
const backup = process.env.GEMINI_OFFLINE_BACKUP;
const shared = 'https://daily-english-private-sync.feyloom36.chatgpt.site/api/captions';
const google = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent';
const candidate = { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(cues) }] } }] };

(async () => {
  assert.ok(!live || ['shared','personal'].includes(live));
  if (live === 'personal') assert.ok(process.env.DAILY_ENGLISH_GEMINI_API_KEY, 'Configure the dedicated test key first.');
  if (backup) assert.ok(!live && !process.env.GEMINI_BASE_URL && process.env.TEST_OFFLINE_FIXTURE === '1', 'Historical progress requires an isolated offline run.');
  const app = await startApp(), base = process.env.GEMINI_BASE_URL || app.url;
  const { wavDuration } = await import('../geminiCaptions.mjs');
  const snapshot = page => page.evaluate(() => JSON.parse(JSON.stringify(progressPayload())));
  async function run(mobile) {
    const context = await app.newContext(mobile ? { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true } : {});
    try {
      const page = await context.newPage(), errors = [];
      let posts = 0, failure = false, entered, release;
      const mode = live || (mobile ? 'personal' : 'shared');
      const key = live === 'personal' ? process.env.DAILY_ENGLISH_GEMINI_API_KEY : 'personal-key-fixture';
      page.on('pageerror', e => errors.push(e.message));
      if (backup) await page.route('**/*', route => new URL(route.request().url()).origin === new URL(base).origin
        ? route.fallback() : route.abort());
      // No test uses a real sync pairing or sends a learning record out of the browser.
      await page.route('**/api/sync/**', route => route.abort());
      if (!live) {
        const headers = { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' };
        await page.route(shared, async route => {
          if (route.request().method() === 'GET') return route.fulfill({headers, json:{available: mode === 'shared'}});
          assert.equal(mode, 'shared');
          const bytes = route.request().postDataBuffer();
          assert.ok(wavDuration(bytes) > 2400 && wavDuration(bytes) < 3150);
          assert.equal(route.request().headers()['x-goog-api-key'], undefined);
          const fail = failure; posts++;
          if (entered) { entered(); await new Promise(resolve => { release = resolve; }); }
          await route.fulfill({status:fail ? 429 : 200, headers, json:fail ? {error:'quota'} : {cues}}).catch(() => {});
        });
        await page.route(google, async route => {
          assert.equal(mode, 'personal');
          assert.equal(route.request().headers()['x-goog-api-key'], key);
          const payload = route.request().postDataJSON();
          assert.deepEqual(Object.keys(payload).sort(), ['contents','generationConfig']);
          const bytes = Buffer.from(payload.contents[0].parts[1].inlineData.data, 'base64');
          assert.ok(wavDuration(bytes) > 2400 && wavDuration(bytes) < 3150); posts++;
          await route.fulfill({ status: failure ? 429 : 200, headers, json: failure ? {} : candidate });
        });
      } else page.on('request', req => { if ((req.url() === shared || req.url() === google) && req.method() === 'POST') posts++; });
      await page.addInitScript(() => {
        const NativeAudio = window.Audio;
        window.Audio = function (...args) {
          const element = new NativeAudio(...args);
          element.addEventListener('playing', () => { window.lastClip = element; });
          return element;
        };
        window.Audio.prototype = NativeAudio.prototype;
      });
      assert.equal((await page.goto(base)).status(), 200);
      await page.evaluate(() => dailyEnglishStudioReady);
      if (backup) {
        const legacy = JSON.parse(fs.readFileSync(backup,'utf8'));
        if (legacy.dailyPlan?.date) await page.clock.setFixedTime(new Date(legacy.dailyPlan.date + 'T12:00:00Z'));
        await page.evaluate(({key,value}) => localStorage.setItem(key, JSON.stringify(value)), {key: storageKey, value: legacy});
        await page.reload(); await page.evaluate(() => dailyEnglishStudioReady);
        const restored = await snapshot(page);
        for (const field of Object.keys(legacy).filter(k => !['app','exportedAt','version','schemaVersion'].includes(k) && Object.hasOwn(restored,k))) {
          assert.ok(isDeepStrictEqual(restored[field], legacy[field]), 'historical ' + field);
        }
      } else await page.evaluate(() => {
        const p = freshProgressCopy(), id = EXPRESSIONS[0].id;
        p.learned.add(id); p.favorites.add(id); p.quiz = {correct: 3,total: 7}; ReviewEngine.noteStudy(p,id);
        Object.assign(p, CustomExpressions.create(p,{phrase:'An older saved phrase.',meaning_cn:'以前保存的表达。'}));
        ReviewEngine.noteStudy(p,p.customExpressions.at(-1).id);
        if (!persistReplacement(p)) throw Error('isolated seed failed');
      });
      const before = await snapshot(page);
      await navigate(page,'listening');
      await page.locator('#intensiveAssistant > summary').click();
      const files = page.locator('#intensiveFiles');
      await files.locator('> summary').click();
      await page.locator('#intensiveAudioFile').setInputFiles(recording);
      if (mode === 'personal') {
        const settings = page.locator('#intensiveGeminiSettings');
        if (!live) {
          await page.waitForFunction(() => document.querySelector('#intensiveGeminiAccess').value === 'personal'
            && document.querySelector('#intensiveGeminiSettings').open);
        } else {
          await settings.evaluate(el => { el.open = true; });
          await page.locator('#intensiveGeminiAccess').selectOption('personal');
        }
        await page.locator('#intensiveGeminiKey').fill(key);
      }
      assert.equal(posts, 0, 'choosing audio never uploads it');
      const clickGenerate = async () => {
        await page.locator('#intensiveGemini').click();
        await page.waitForFunction(() => !document.querySelector('#intensiveGemini').disabled, null, {timeout:125000});
      };
      await clickGenerate();
      assert.equal(await page.locator('#intensiveMaterial').inputValue(), 'local', await page.locator('#intensiveImportStatus').textContent());
      assert.match(await page.locator('#intensiveCredit').innerText(), /Gemini/);
      assert.equal(posts,1);
      const english = await page.locator('#intensiveCues [lang=en]').allTextContents();
      assert.ok(english.length >= 2 && /line/i.test(english.join(' ')), 'expected both sentences from the public phone recording');
      assert.match((await page.locator('#intensiveCues [lang=zh-CN]').allTextContents()).join(' '), /\p{Script=Han}/u);
      await page.locator('#intensiveCues button').nth(1).click();
      await page.waitForFunction(() => window.lastClip?.src.startsWith('blob:') && lastClip.currentTime > 0.9);
      await page.waitForFunction(() => document.querySelector('#intensiveStop').disabled && lastClip.paused);
      assert.deepEqual(await snapshot(page),before);
      if (!live) {
        await files.locator('> summary').click();
        failure = true; await clickGenerate();
        assert.match(await page.locator('#intensiveImportStatus').textContent(), /额度/);
        assert.deepEqual(await page.locator('#intensiveCues [lang=en]').allTextContents(), english);
        if (mode === 'shared') {
          failure = false;
          const waiting = new Promise(resolve => { entered = resolve; });
          await page.locator('#intensiveGemini').click(); await waiting;
          await page.locator('#intensiveCancel').click(); release();
          assert.match(await page.locator('#intensiveImportStatus').textContent(), /取消/);
          assert.deepEqual(await page.locator('#intensiveCues [lang=en]').allTextContents(), english);
        }
        await files.locator('> summary').click();
        assert.deepEqual(await snapshot(page),before);
      }
      await page.locator('#intensiveSave').click();
      assert.equal(await page.locator('#customPhrase').inputValue(), english[1]);
      const meaning = await page.locator('#customMeaning').inputValue();
      await page.locator('#customConfirmed').check();
      await page.locator('#expressionForm [type=submit]').click();
      await page.locator('#expressionDialog').waitFor({state:'hidden'});
      const after = await snapshot(page), saved = after.customExpressions.at(-1);
      assert.equal(saved.provenance, 'model-assisted'); assert.match(saved.source,/Gemini/);
      assert.deepEqual(after.customExpressions.slice(0,-1), before.customExpressions);
      const { [saved.id]: added, ...old } = after.reviewSchedule;
      assert.ok(added.nextDueAt); assert.deepEqual(old,before.reviewSchedule);
      for (const field of Object.keys(before).filter(k => !['customExpressions','reviewSchedule'].includes(k))) assert.deepEqual(after[field], before[field], field);
      await page.locator('#intensiveReview').click();
      assert.ok((await page.locator('#recallPrompt').textContent()).includes(meaning));
      await page.reload(); await page.evaluate(() => dailyEnglishStudioReady);
      assert.deepEqual(await snapshot(page), after);
      assert.equal(await page.locator('#intensiveGeminiKey').inputValue(), '');
      assert.ok(!await page.evaluate(() => JSON.stringify(localStorage).includes('personal-key-fixture')));
      assert.deepEqual(errors, []);
      if (mobile) assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      console.log(`PASS ${mobile?'mobile viewport':'desktop'} / ${mode} / ${live?'live Google Gemini':'provider fixture'}: audio, ${english.length} bilingual cues, replay, save, review and reload; all previous fields preserved`);
    } finally { await context.close(); }
  }
  try { await run(false); await run(true); } finally { await app.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
