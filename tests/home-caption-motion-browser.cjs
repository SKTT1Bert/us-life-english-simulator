const assert = require('node:assert/strict');
const path = require('node:path');
const { startApp } = require('./browser-helpers.cjs');

(async () => {
  const app = await startApp();
  try {
    const recording = process.env.COPY_RECORD_DIR;
    for (const mode of recording ? ['before', 'after'] : ['motion', 'reduced']) {
      const context = await app.newContext({
        viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true,
        timezoneId: 'America/New_York', reducedMotion: mode === 'reduced' ? 'reduce' : 'no-preference',
        ...(recording ? { recordVideo: { dir: recording, size: { width: 390, height: 844 } } } : {})
      });
      if (mode === 'before') {
        await context.route('**/dailyHome.js', route => route.fulfill({
          path: path.resolve(process.env.COPY_BEFORE_JS), contentType: 'application/javascript'
        }));
      }
      await context.addInitScript(() => {
        const animate = Element.prototype.animate;
        window.labelMotions = [];
        Element.prototype.animate = function(frames, options) {
          if (this.id === 'homeTitle' || this.id === 'homeSubtitle' || this.id === 'homeStart' || this.id === 'homeFocus') {
            window.labelMotions.push({ id: this.id, text: this.textContent, frames, options });
          }
          return animate.call(this, frames, options);
        };
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.clock.setFixedTime(new Date('2026-12-02T17:00Z'));
      await page.goto(app.url);
      await page.locator('#homeImage').evaluate(img => img.decode());
      await page.evaluate(async () => {
        const hotel = window.PICTURE_LESSONS.find(x => x.id === 'hotel');
        const img = new Image();
        img.sizes = document.getElementById('homeImage').sizes;
        img.srcset = hotel.thumbnail + ' 384w, ' + hotel.image + ' 1536w';
        img.src = hotel.image;
        await img.decode();
      });
      const title = page.locator('#homeTitle');
      const start = page.locator('#homeStart');
      const original = await start.boundingBox();
      assert.equal(await title.innerText(), 'Airport');

      if (recording) await page.waitForTimeout(650);
      if (mode === 'motion') {
        const session = await context.newCDPSession(page);
        const touch = (type, x) => session.send('Input.dispatchTouchEvent', {
          type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: 250 }]
        });
        await touch('touchStart', 220);
        for (const x of [207, 199, 196]) await touch('touchMove', x);
        assert.equal(await title.innerText(), 'Airport');
        assert.deepEqual(await page.evaluate(() => window.labelMotions), []);
        await touch('touchEnd');
        await page.locator('.home-adjacent-scene').waitFor({ state: 'detached' });
        assert.equal(await title.innerText(), 'Airport');
        assert.deepEqual(await page.evaluate(() => window.labelMotions), []);
      }
      await page.locator('#homeSceneNext').tap();
      await page.waitForFunction(() => document.getElementById('homeTitle').textContent === 'Hotel');
      await page.locator('.home-adjacent-scene').waitFor({ state: 'detached' });
      await title.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
      assert.equal(await title.evaluate(el => getComputedStyle(el).fontStyle), 'italic');
      const after = await start.boundingBox();
      assert.equal(after.x, original.x);
      assert.equal(after.y, original.y);
      assert.equal(after.width, original.width);
      if (mode === 'motion') {
        const labels = await page.evaluate(() => window.labelMotions);
        const titles = labels.filter(x => x.id === 'homeTitle');
        assert.deepEqual(titles.map(x => [x.text, ...x.frames.map(frame => frame.opacity)]), [['Airport', 1, 0], ['Hotel', 0, 1]]);
        const nextSubtitle = labels.find(x => x.id === 'homeSubtitle' && x.text === '酒店');
        assert.ok(nextSubtitle.options.delay > titles.at(-1).options.delay);
        assert.equal(labels.some(x => x.id === 'homeStart'), false);
        assert.equal(await page.locator('#homeTitle').count(), 1);
      }
      if (mode === 'reduced') assert.deepEqual(await page.evaluate(() => window.labelMotions), []);
      assert.deepEqual(errors, []);
      if (recording) await page.waitForTimeout(780);
      const video = page.video();
      await context.close();
      if (video) console.log('VIDEO ' + mode + ' ' + await video.path());
      console.log('PASS ' + mode + ': Airport → Hotel, original italic font and stable practice button');
    }
  } finally { await app.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
