const assert = require('node:assert/strict');
const { startApp, navigate } = require('./browser-helpers.cjs');

(async () => {
  const app = await startApp();
  try {
    const baseline = process.env.MOTION_BASELINE === '1';
    for (const mode of process.env.MOTION_PHONE_ONLY ? ['phone'] : ['phone', 'desktop', 'reduced']) {
      const phone = mode === 'phone';
      const recording = phone && process.env.MOTION_RECORD_DIR;
      const context = await app.newContext({
        viewport: phone ? { width: 390, height: 844 } : { width: 1360, height: 900 },
        deviceScaleFactor: 1,
        hasTouch: phone,
        isMobile: phone,
        reducedMotion: mode === 'reduced' ? 'reduce' : 'no-preference',
        timezoneId: 'America/New_York',
        ...(recording ? { recordVideo: { dir: recording, size: { width: 390, height: 844 } } } : {})
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.clock.setFixedTime(new Date('2026-12-02T17:00:00Z'));
      await page.goto(app.url);
      await page.locator('#homeImage').evaluate(img => img.decode());
      await page.evaluate(() => {
        window.motionEvents = [];
        const animate = Element.prototype.animate;
        Element.prototype.animate = function(frames, opts) {
          window.motionEvents.push({ id: this.id || this.className, frames, duration: opts.duration });
          return animate.call(this, frames, opts);
        };
      });
      const pause = async (n) => { if (recording) await page.waitForTimeout(n); };
      const title = page.locator('#homeTitle');
      const phrase = await page.locator('#homeQuote').textContent();
      const starting = await title.innerText();
      const anchors = () => page.evaluate(() => [document.querySelector('.home-lesson'), document.querySelector('#homeTitle'), document.querySelector('#homeStart'), document.querySelector('.home-scene-pager')].map(e => {
        const {x,y,width,height} = e.getBoundingClientRect();
        return {x,y,width,height};
      }));
      const resting = await anchors();
      assert.equal(starting, 'Airport');
      await pause(850);
      if (phone) {
        const cdp = await context.newCDPSession(page);
        const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', {
          type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }]
        });
        await page.evaluate(() => {
          window.gestureTrace = [];
          ['pointerdown','pointermove','pointerup','pointercancel','gotpointercapture','lostpointercapture'].forEach(type => document.addEventListener(type, event => {
            window.gestureTrace.push([type, event.target.id || event.target.className, event.pointerId, event.isPrimary, event.clientX, event.clientY]);
          }, true));
        });
        await touch('touchStart', 282, 246);
        for (const x of [267, 245, 225, 205, 185, 157, 130, 108]) {
          await touch('touchMove', x, 247);
          await pause(23);
        }
        if (!baseline) {
          const overlay = await page.evaluate(() => {
            const image = document.querySelector('#homeImage');
            const next = document.querySelector('.home-adjacent-scene');
            return {
              mask: next.style.maskPosition || next.style.clipPath,
              oldTransform: image.style.transform,
              newImage: next.querySelector('img').getAttribute('src'),
              hidden: next.inert, noText: next.textContent === ''
            };
          });
          assert.ok(overlay.mask && overlay.oldTransform && overlay.hidden && overlay.noText && overlay.newImage === 'assets/hotel.png', JSON.stringify(overlay));
          assert.equal(await title.innerText(), starting);
          assert.deepEqual(await anchors(), resting);
        }
        await touch('touchEnd');
        await page.waitForFunction(expected => document.getElementById('homeTitle').textContent !== expected, starting);
        await page.locator('.home-adjacent-scene').waitFor({ state: 'detached' });
        assert.equal(await page.locator('#homeImage').evaluate(el => el.style.transform), '');
      } else {
        await page.locator('#homeSceneNext').click();
        await page.waitForFunction(expected => document.getElementById('homeTitle').textContent !== expected, starting);
        await page.locator('.home-adjacent-scene').waitFor({ state: 'detached' });
      }
      assert.equal(await page.locator('#homeQuote').textContent(), phrase);
      await page.locator('#homeImage').evaluate(img => img.decode());
      await pause(850);
      await page.locator('#homeScenePrevious').click();
      await page.waitForFunction(expected => document.getElementById('homeTitle').textContent === expected, starting);
      await page.locator('.home-adjacent-scene').waitFor({ state: 'detached' });
      await page.locator('#homeImage').evaluate(img => img.decode());
      await pause(720);
      await page.locator('#homeStart').click();
      await page.locator('#homeSceneBack').waitFor({ state: 'visible' });
      assert.equal(await page.locator('#placeSelect').inputValue(), 'airport');
      await page.locator('#picture-panel-words .picture-scene img').evaluate(img => img.decode());
      await pause(850);
      await page.locator('#scene-tab-dialogue').click();
      assert.equal(await page.locator('#scene-tab-dialogue').getAttribute('aria-selected'), 'true');
      await pause(710);
      await page.locator('#scene-tab-dialogue').press('ArrowLeft');
      assert.equal(await page.locator('#scene-tab-picture').getAttribute('aria-selected'), 'true');
      assert.equal(await page.evaluate(() => document.activeElement.id), 'scene-tab-picture');
      await pause(680);
      await page.locator('#homeSceneBack').click();
      await title.waitFor();
      assert.equal(await page.evaluate(() => document.activeElement.id), 'homeStart');
      assert.equal(await title.innerText(), starting);
      await pause(730);
      await navigate(page, 'listening');
      assert.equal(await page.locator('#view-listening').isVisible(), true);
      await pause(800);
      await navigate(page, 'workshop');
      assert.equal(await page.locator('#view-workshop').isVisible(), true);
      await pause(840);
      await navigate(page, 'today');
      await pause(700);
      const seen = await page.evaluate(() => window.motionEvents.map(event => event.id));
      if (mode === 'reduced') assert.deepEqual(seen, []);
      else for (const id of ['scene-panel-dialogue', 'scene-panel-picture', 'view-listening', 'view-workshop', 'view-today', ...(!baseline ? ['home-adjacent-scene'] : [])]) assert.ok(seen.includes(id), id);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      assert.deepEqual(errors, []);
      if (phone && !baseline && !recording) {
        // A short drag should recover the current card, not count as navigation.
        const cdp = await context.newCDPSession(page);
        const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{x,y}] });
        await touch('touchStart', 240, 230);
        await touch('touchMove', 221, 230);
        await touch('touchMove', 212, 229);
        assert.equal(await page.locator('.home-adjacent-scene').count(), 1);
        await touch('touchEnd');
        await page.locator('.home-adjacent-scene').waitFor({ state: 'detached' });
        assert.equal(await title.innerText(), starting);
      }
      const video = page.video();
      await context.close();
      if (video) console.log('VIDEO ' + await video.path());
      console.log('PASS ' + mode + ': card browse, separate daily content, picture/dialogue, return, listening/workshop and accessibility');
    }
  } finally { await app.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
