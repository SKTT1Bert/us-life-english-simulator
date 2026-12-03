const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startApp, navigate, storageKey } = require('./browser-helpers.cjs');

(async () => {
  const app = await startApp();
  try {
    const context = await app.newContext({ viewport: { width: 1440, height: 920 }, timezoneId: 'America/New_York' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    // Dec 2 in UTC, still Dec 1 locally.
    await page.clock.install({ time: new Date('2026-12-02T03:00:00Z') });
    const open = async () => {
      await page.goto(app.url);
      assert.equal(await page.evaluate(() => window.dailyEnglishStudioReady), true);
      await page.locator('#homeWord').waitFor({ state: 'visible' });
    };
    const shot = async (name) => {
      if (!process.env.TEST_SCREENSHOT_DIR) return;
      fs.mkdirSync(process.env.TEST_SCREENSHOT_DIR, { recursive: true });
      await page.evaluate(() => Promise.all([...document.querySelectorAll('#dailyHome img')].map(img => img.decode())));
      await page.screenshot({ path: path.join(process.env.TEST_SCREENSHOT_DIR, name + '.png'), animations: 'disabled' });
    };
    const saved = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), storageKey);
    await open();
    assert.equal(await page.locator('#homeImage').getAttribute('src'), 'assets/cafe.png');
    assert.equal(await page.locator('#homeTitle').innerText(), 'Café');
    assert.equal(await page.locator('#homeWord em').innerText(), 'barista');
    assert.equal(await page.locator('#homeQuote').textContent(), 'For here or to go?');
    assert.equal(await page.locator('#homeDate').getAttribute('datetime'), '2026-12-01');
    assert.equal(await page.locator('[data-home-minutes="10"]').getAttribute('aria-pressed'), 'true');
    assert.ok(await page.locator('#homeTasks button').count() > 0);
    assert.equal(await page.locator('.sidebar').evaluate(el => el.getBoundingClientRect().bottom), 920);
    await shot('today-desktop');
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.locator('#homeMinutes').inputValue(), '10');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await shot('today-mobile');
    await page.evaluate(() => {
      window.homeSpeech = [];
      window.EnglishSpeech.play = text => { window.homeSpeech.push(text); };
    });
    await page.locator('#homeWord').click();
    await page.locator('#homeSpeak').click();
    assert.deepEqual(await page.evaluate(() => window.homeSpeech), ['barista', 'For here or to go?']);
    await page.locator('#homeMinutes').selectOption('5');
    assert.equal((await saved()).learningStudio.preferences.minutes, 5);
    await page.locator('#homeFavorite').click();
    assert.ok((await saved()).favorites.includes('for-here-or-to-go'));
    await open();
    assert.equal(await page.locator('#homeMinutes').inputValue(), '5');
    assert.equal(await page.locator('#homeFavorite').getAttribute('aria-pressed'), 'true');
    await page.locator('#homeStart').click();
    assert.equal(await page.locator('#view-listening').isVisible(), true);
    assert.equal(await page.locator('#listeningLesson').inputValue(), 'ai-a1-cafe-v1');
    await navigate(page, 'today');
    await page.locator('[data-home-place="supermarket"]').click();
    assert.equal(await page.locator('#placeSelect').inputValue(), 'supermarket');
    await navigate(page, 'today');
    console.log('PASS same-day scene, vocabulary, responsive layout, saved preferences, favorites and lesson links');

    // Advance the running clock through local midnight without refreshing the page.
    await page.clock.fastForward('02:00:01');
    assert.equal(await page.locator('#homeDate').getAttribute('datetime'), '2026-12-02');
    assert.equal(await page.locator('#homeImage').getAttribute('src'), 'assets/airport.png');
    assert.equal(await page.locator('#homeTitle').innerText(), 'Airport');
    assert.notEqual(await page.locator('#homeQuote').textContent(), 'For here or to go?');
    await page.locator('#homeStart').click();
    await page.locator('#homeSceneBack').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#view-scenarios').isVisible(), true);
    assert.equal(await page.locator('#placeSelect').inputValue(), 'airport');
    await navigate(page, 'today');
    // A restored tab may have missed several midnight timers.
    await page.clock.setSystemTime(new Date('2026-12-05T17:00:00Z'));
    await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
    assert.equal(await page.locator('#homeDate').getAttribute('datetime'), '2026-12-05');
    assert.equal(await page.locator('#homeImage').getAttribute('src'), 'assets/dmv.webp');
    const rotation = await page.evaluate(() => {
      const scenes = window.PICTURE_LESSONS;
      const sample = (month, day, hour) => DailyHome.sceneForDate(scenes, new Date(2026, month, day, hour)).id;
      return { length: scenes.length, december: scenes.map((_, i) => sample(11, 1 + i, 0)),
        repeat: sample(11, 1 + scenes.length, 23), before: sample(10, 30, 23),
        dst: [sample(2, 7, 23), sample(2, 8, 0), sample(2, 8, 23), sample(2, 9, 0)],
        fallback: [sample(9, 31, 23), sample(10, 1, 0), sample(10, 1, 23), sample(10, 2, 0)] };
    });
    assert.equal(new Set(rotation.december).size, rotation.length);
    assert.equal(rotation.repeat, 'cafe');
    assert.equal(rotation.before, rotation.december.at(-1));
    for (const [before, start, end, next] of [rotation.dst, rotation.fallback]) {
      assert.equal(start, end);
      assert.equal(rotation.december[(rotation.december.indexOf(before) + 1) % rotation.length], start);
      assert.equal(rotation.december[(rotation.december.indexOf(end) + 1) % rotation.length], next);
    }
    await page.setViewportSize({ width: 320, height: 680 });
    const titles = new Set();
    for (let day = 0; day < rotation.length; day++) {
      await page.clock.setSystemTime(new Date(Date.UTC(2026, 11, day + 1, 17)));
      const layout = await page.evaluate(async () => {
        window.dispatchEvent(new Event('pageshow'));
        const img = document.getElementById('homeImage'), word = document.getElementById('homeWord');
        await img.decode();
        await new Promise(resolve => requestAnimationFrame(resolve));
        const label = word.lastElementChild.getBoundingClientRect(), photo = img.getBoundingClientRect();
        return { wordVisible: !word.hidden && label.left >= photo.left - 1 && label.right <= photo.right + 1,
          overflow: document.documentElement.scrollWidth > innerWidth };
      });
      assert.deepEqual(layout, { wordVisible: true, overflow: false }, rotation.december[day]);
      const title = await page.locator('#homeTitle').innerText();
      assert.ok(title && !/^At the /i.test(title), rotation.december[day]);
      titles.add(title);
    }
    assert.equal(titles.size, rotation.length);
    assert.deepEqual(errors, []);
    console.log('PASS local midnight, tab restoration, complete scene rotation and both daylight-saving transitions');
  } finally { await app.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
