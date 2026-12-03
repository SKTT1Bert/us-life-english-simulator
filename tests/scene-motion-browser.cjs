const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startApp, navigate } = require('./browser-helpers.cjs');

(async () => {
  const app = await startApp();
  try {
    for (const mode of ['desktop', 'phone', 'reduced', 'unsupported']) {
      const phone = mode === 'phone';
      const context = await app.newContext({
        viewport: phone ? { width: 390, height: 844 } : { width: 1360, height: 900 },
        isMobile: phone, hasTouch: phone,
        timezoneId: 'America/New_York',
        reducedMotion: mode === 'reduced' ? 'reduce' : 'no-preference'
      });
      await context.addInitScript(({ unsupported }) => {
        window.motionChecks = [];
        const original = document.startViewTransition?.bind(document);
        if (unsupported) {
          Object.defineProperty(document, 'startViewTransition', { value: undefined });
        } else if (original) {
          document.startViewTransition = callback => {
            const transition = original(callback);
            window.previewMotion = transition;
            transition.ready.then(() => window.motionChecks.push(
              document.getAnimations().some(animation => animation.effect?.pseudoElement?.includes('daily-scene-photo'))
            ), () => window.motionChecks.push(false));
            return transition;
          };
        }
      }, { unsupported: mode === 'unsupported' });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.clock.setFixedTime(new Date('2026-12-02T17:00:00Z'));
      await page.goto(app.url);
      await page.locator('#homeImage').evaluate(img => img.decode());
      assert.equal(await page.locator('#homeTitle').innerText(), 'Airport');
      const shot = async (phase) => {
        const dir = process.env.TEST_SCREENSHOT_DIR;
        if (!dir) return;
        fs.mkdirSync(dir, { recursive: true });
        await page.screenshot({ path: path.join(dir, mode + '-' + phase + '.png') });
      };
      const homeStart = page.locator('#homeStart');
      await homeStart.scrollIntoViewIfNeeded();
      const originalY = await page.evaluate(() => scrollY);
      if (mode === 'phone') await shot('01-home');
      await homeStart.click();
      const back = page.locator('#homeSceneBack');
      await back.waitFor({ state: 'visible' });
      assert.equal(await page.locator('#placeSelect').inputValue(), 'airport');
      const img = page.locator('#picture-panel-words .picture-scene img');
      await img.evaluate(i => i.decode());
      assert.equal(await img.getAttribute('src'), 'assets/airport.png');
      if (mode === 'phone' && process.env.TEST_SCREENSHOT_DIR) {
        await page.evaluate(async () => {
          await window.previewMotion?.ready.catch(() => {});
          document.getAnimations().filter(a => a.effect?.pseudoElement?.startsWith('::view-transition')).forEach(a => { a.pause(); a.currentTime = 140; });
        });
        await shot('02-transition');
        if (process.env.TEST_MOTION_FRAMES === '1') {
          for (const [i, time] of [0, 30, 65, 100, 140, 185, 230, 280, 330, 380, 415].entries()) {
            await page.evaluate(t => document.getAnimations().filter(a => a.effect?.pseudoElement?.startsWith('::view-transition')).forEach(a => { a.currentTime = t; }), time);
            await shot('frame-' + String(i).padStart(2, '0'));
          }
        }
        await page.evaluate(() => document.getAnimations().filter(a => a.effect?.pseudoElement?.startsWith('::view-transition')).forEach(a => a.play()));
      }
      await page.evaluate(() => window.previewMotion?.finished);
      if (mode === 'phone') await shot('03-practice');
      assert.equal(await page.evaluate(() => document.activeElement.id), 'homeSceneBack');
      await back.click();
      await homeStart.waitFor({ state: 'visible' });
      await page.evaluate(() => window.previewMotion?.finished);
      assert.equal(await page.evaluate(() => document.activeElement.id), 'homeStart');
      assert.ok(Math.abs(await page.evaluate(() => scrollY) - originalY) <= 2);
      assert.deepEqual(await page.evaluate(() => window.motionChecks), (phone || mode === 'desktop') ? [true, true] : []);
      assert.equal(await page.locator('.home-scene-motion-photo').count(), 0);
      await navigate(page, 'scenarios');
      assert.equal(await back.isVisible(), false);
      assert.deepEqual(errors, []);
      await context.close();
      console.log('PASS ' + mode + ': Airport entry, return, focus, scroll, fallback and ordinary navigation');
    }
  } finally { await app.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
