const assert = require('node:assert/strict');
const { startApp } = require('./browser-helpers.cjs');

(async () => {
  const app = await startApp();
  try {
    for (const mode of process.env.LOOP_RECORD_DIR ? ['phone'] : ['phone', 'desktop', 'reduced']) {
      const phone = mode === 'phone';
      const recording = process.env.LOOP_RECORD_DIR;
      const viewport = phone ? { width: 390, height: 844 } : { width: 1280, height: 900 };
      const context = await app.newContext({
        viewport, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone,
        timezoneId: 'America/New_York',
        reducedMotion: mode === 'reduced' ? 'reduce' : 'no-preference',
        ...(recording ? { recordVideo: { dir: recording, size: viewport } } : {})
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.clock.setFixedTime(new Date('2026-12-19T17:00Z'));
      await page.goto(app.url);
      const { day, photos } = await page.evaluate(() => {
        const lessons = window.PICTURE_LESSONS;
        const dates = lessons.map((_, i) => new Date(Date.UTC(2026, 11, i + 1, 17)));
        const start = dates.find(date => window.DailyHome.sceneForDate(lessons, date) === lessons.at(-1));
        return { day: start.toISOString(), photos: [lessons[0].image, lessons.at(-1).image] };
      });
      await page.clock.setFixedTime(new Date(day));
      await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
      const photo = page.locator('#homeImage');
      const last = photos[1], first = photos[0];
      const waitPhoto = async expected => {
        await page.waitForFunction(src => document.getElementById('homeImage').getAttribute('src') === src, expected);
        await page.locator('.home-adjacent-scene').waitFor({ state: 'detached' });
        await photo.evaluate(img => img.decode());
      };
      await waitPhoto(last);
      const previous = page.getByRole('button', { name: '上一个场景', exact: true });
      const next = page.getByRole('button', { name: '下一个场景', exact: true });
      const [left, right, card] = await Promise.all([previous.boundingBox(), next.boundingBox(), page.locator('.home-lesson').boundingBox()]);
      assert.ok(left.x - card.x < 12 && card.x + card.width - right.x - right.width < 12);
      assert.ok(left.width >= 44 && right.height >= 44 && left.y === right.y);
      for (const arrow of [previous, next]) {
        const art = await arrow.evaluate(el => {
          const svg = el.querySelector('svg');
          return {
            button: getComputedStyle(el).backgroundColor,
            background: getComputedStyle(svg).backgroundColor,
            outline: getComputedStyle(svg).borderTopWidth,
            stroke: getComputedStyle(svg).stroke,
            visibleHeight: svg.querySelector('path').getBBox().height * svg.getBoundingClientRect().height / 24
          };
        });
        assert.deepEqual([art.button, art.background, art.outline, art.stroke],
          ['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)', '0px', 'rgb(255, 255, 255)']);
        assert.ok(art.visibleHeight >= 18);
      }
      assert.equal(await page.locator('#homeSceneNumber').count(), 0);
      assert.equal(await page.locator('.home-scene-pager').innerText(), '');
      if (recording) {
        await page.evaluate(() => {
          const marker = document.createElement('i');
          marker.setAttribute('aria-hidden','true');
          marker.style.cssText = 'position:fixed;z-index:9999;display:none;pointer-events:none;width:25px;height:25px;border:2px solid white;background:#78a79688;border-radius:50%;box-shadow:0 1px 6px #082b24;transform:translate(-50%,-50%)';
          document.body.append(marker);
          document.addEventListener('pointerdown', e => {
            marker.style.display='block'; marker.style.left=e.clientX+'px'; marker.style.top=e.clientY+'px';
            clearTimeout(window.markerEnd); window.markerEnd=setTimeout(() => marker.style.display='none', 230);
          }, true);
        });
        await page.waitForTimeout(700);
      }
      if (phone) await next.tap();
      else await next.press('Enter');
      await waitPhoto(first);
      if (recording) await page.waitForTimeout(720);
      if (phone) await previous.tap();
      else await previous.press('Space');
      await waitPhoto(last);
      if (recording) await page.waitForTimeout(720);
      if (phone && !recording) {
        const session = await context.newCDPSession(page);
        const touch = (type, x, y) => session.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
        for (const direction of [1, -1]) {
          const x = direction > 0 ? 280 : 105, y = card.y + card.height * .23;
          await touch('touchStart', x, y);
          for (const distance of [25, 55, 95, 139]) await touch('touchMove', x - direction * distance, y);
          const expected = direction > 0 ? first : last;
          assert.equal(await page.locator('.home-adjacent-image').getAttribute('src'), expected);
          await touch('touchEnd');
          await waitPhoto(expected);
        }
      }
      assert.deepEqual(errors, []);
      const video = page.video();
      await context.close();
      if (video) console.log('VIDEO ' + await video.path());
      console.log('PASS ' + mode + ': separate arrows and last ↔ first (' + last + ' ↔ ' + first + ')');
    }
  } finally { await app.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
