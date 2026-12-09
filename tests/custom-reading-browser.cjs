const assert = require('node:assert/strict');
const { startApp } = require('./browser-helpers.cjs');

(async () => {
  const app = await startApp();
  try {
    const context = await app.newContext({ viewport: { width: 1180, height: 860 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(app.url);
    await page.locator('[data-nav-group="practice"]').click();
    await page.locator('#practiceNavigation [data-view="custom-reading"]').click();
    assert.equal(await page.locator('#readTitle').isVisible(), true);
    await page.evaluate(() => {
      window.readCalls = [];
      window.EnglishSpeech.play = (lines, options) => {
        window.readCalls.push({ lines, rate: options.rate });
        lines.forEach((_, i) => options.onStart(i));
        options.onEnd();
      };
      Object.defineProperty(window, 'Translator', { configurable: true, value: {
        async create(opts) { if (opts.sourceLanguage !== 'en' || opts.targetLanguage !== 'zh') throw Error('Unexpected pair');
          return { translate: async () => '本机译文测试', destroy() {} }; }
      } });
    });
    await page.locator('#readInput').fill('Read this first. Then say it slowly.\nOne more line');
    await page.locator('#readPrepare').click();
    assert.equal(await page.locator('#readSentenceList li').count(), 3);
    assert.equal(await page.locator('#readCurrent').innerText(), 'Read this first.');
    await page.locator('#readNext').click();
    await page.locator('#readSlow').click();
    await page.locator('#readReadAll').click();
    assert.deepEqual(await page.evaluate(() => window.readCalls), [
      { lines: ['Then say it slowly.'], rate: 0.72 },
      { lines: ['Read this first.', 'Then say it slowly.', 'One more line'], rate: 1 },
    ]);
    assert.equal(await page.locator('#readPosition').innerText(), '第 3 / 3 句');
    await page.locator('#readTranslate').click();
    await page.getByText('本机译文测试', { exact: true }).waitFor();
    await page.evaluate(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        const ctx = new AudioContext();
        await ctx.resume();
        const tone = ctx.createOscillator(), output = ctx.createMediaStreamDestination();
        tone.connect(output); tone.start(); window.testReadingAudioContext = ctx;
        return output.stream;
      };
      window.SkillMedia.request = () => ({ promise: Promise.resolve({ text: 'One more' }), cancel() {} });
    });
    await page.locator('#readRecord').click();
    await page.getByText('正在录音', { exact: false }).waitFor();
    await page.waitForTimeout(420); // The app intentionally rejects practice recordings shorter than 250 ms.
    await page.locator('#readEndRecord').click();
    await page.locator('#readReplay').waitFor();
    await page.locator('#readReadCurrent').click();
    assert.equal(await page.locator('#readReplay').isVisible(), true);
    await page.locator('#readCompare').click();
    await page.getByText('未识别或可能读漏：line', { exact: false }).waitFor();
    await page.evaluate(() => window.testReadingAudioContext.close());

    await page.locator('#readInput').fill('<img src=x onerror="throw Error(123)">. Practice again.');
    assert.equal(await page.locator('#readControls').isVisible(), false);
    await page.locator('#readPrepare').click();
    assert.equal(await page.locator('#readSentenceList img').count(), 0);
    assert.equal(await page.locator('#readTranslation').isVisible(), false);
    await page.evaluate(() => Object.defineProperty(window, 'Translator', { configurable: true, value: undefined }));
    await page.locator('#readTranslate').click();
    assert.match(await page.locator('#readTranslateStatus').innerText(), /没有可用/);
    assert.deepEqual(errors, []);
    await context.close();

    const mobile = await app.newContext({ viewport: { width: 380, height: 790 }, isMobile: true, hasTouch: true });
    const narrow = await mobile.newPage();
    await narrow.goto(app.url + '/?practice=read');
    await narrow.locator('#readTitle').waitFor();
    await narrow.locator('#readDemo').click();
    assert.equal(await narrow.locator('#readSentenceList li').count(), 3);
    assert.equal(await narrow.locator('#readReadAll').isVisible(), true);
    assert.equal(await narrow.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await mobile.close();
  } finally { await app.close(); }
  console.log('Custom reading passes on desktop and mobile.');
})().catch(error => { console.error(error); process.exitCode = 1; });
