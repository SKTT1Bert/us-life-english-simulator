(function (root) {
  'use strict';
  const dayMs = 86400000;
  const firstDay = Date.UTC(2026, 11, 1) / dayMs;
  const dayIndex = (date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / dayMs;
  const wrap = (index, length) => ((index % length) + length) % length;

  function sceneForDate(scenes, date) {
    if (!scenes.length) return null;
    const cafe = Math.max(0, scenes.findIndex((item) => item.id === 'cafe'));
    return scenes[wrap(cafe + dayIndex(date) - firstDay, scenes.length)];
  }

  // Links use existing course and expression IDs. Other scenes open their own picture lesson.
  const listeningLinks = {
    cafe: 'ai-a1-cafe-v1', library: 'ai-a1-directions-v1',
    'public-transit': 'ai-a2-travel-v1', 'phone-internet': 'ai-b1-repair-v1'
  };
  const phrases = {
    cafe: 'for-here-or-to-go', restaurant: 'could-we-get-the-check', supermarket: 'is-this-on-sale',
    airport: 'what-documents-do-you-need', hotel: 'i-d-like-to-confirm', clinic: 'i-need-a-doctor',
    dmv: 'what-are-the-next-steps', bank: 'could-you-clarify-that', 'post-office': 'how-long-does-it-take',
    'campus-office': 'could-you-spell-that', library: 'how-do-i-get-to', gym: 'can-i-schedule-a-tour',
    pharmacy: 'could-you-please-repeat-that', 'hair-salon': 'how-much-is-this', 'vet-pet-clinic': 'could-you-take-a-look',
    dentist: 'i-m-calling-about', apartment: 'what-s-included-in-the-rent', 'customer-service': 'can-you-help-me-with-this',
    'public-transit': 'is-this-seat-taken', 'phone-internet': 'could-you-connect-me-to',
    'insurance-office': 'what-documents-do-you-need', 'gas-station': 'how-much-is-this'
  };
  const names = {
    airport: 'Airport', cafe: 'Café', hotel: 'Hotel', clinic: 'Clinic', dmv: 'DMV',
    bank: 'Bank', 'post-office': 'Post Office', 'campus-office': 'Campus Office',
    library: 'Library', gym: 'Gym', pharmacy: 'Pharmacy', 'hair-salon': 'Hair Salon',
    'vet-pet-clinic': 'Vet Clinic', dentist: 'Dental Office', apartment: 'Apartment Office',
    'customer-service': 'Service Desk', 'public-transit': 'Transit Station', 'phone-internet': 'Phone Shop',
    'insurance-office': 'Insurance Office', 'gas-station': 'Gas Station', restaurant: 'Restaurant',
    supermarket: 'Supermarket'
  };

  function mount(options) {
    const { scenes, expressions, listening, pathway, state } = options;
    const byId = (id) => document.getElementById(id);
    const home = byId('dailyHome');
    const image = byId('homeImage'), wordButton = byId('homeWord');
    const wordLabel = wordButton.querySelector('.home-word-label');
    const scenePanel = home.querySelector('.home-lesson'), phrasePanel = home.querySelector('.home-phrase');
    const icon = (name) => {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      const use = document.createElementNS(svg.namespaceURI, 'use');
      svg.classList.add('home-icon'); svg.setAttribute('aria-hidden', 'true');
      use.setAttribute('href', 'assets/home-icons.svg#i-' + name); svg.append(use);
      return svg;
    };
    const node = (tag, text) => {
      const el = document.createElement(tag); el.textContent = text; return el;
    };
    let scene, clip, phrase, word, renderedDay, timer, lastTasks;
    function openScene(placeId) {
      options.setView('scenarios');
      root.SceneLearning.openPicture(placeId);
    }
    function positionWord() {
      wordButton.hidden = true;
      if (!scene || !image.complete || !image.naturalWidth || !image.clientWidth) return;
      const width = image.clientWidth, height = image.clientHeight;
      const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
      const iw = image.naturalWidth * scale, ih = image.naturalHeight * scale;
      const [px, py] = getComputedStyle(image).objectPosition.split(' ').map((part) => parseFloat(part) / 100);
      for (const item of scene.words) {
        const pos = scene.positions?.[item.id];
        if (!pos) continue;
        const x = (width - iw) * px + pos[0] * iw / 100;
        const y = (height - ih) * py + pos[1] * ih / 100;
        if (x < 8 || x > width - 8 || y < 8 || y > height - 8) continue;
        word = item;
        wordLabel.querySelector('em').textContent = item.word;
        wordLabel.querySelector('span').textContent = item.meaning;
        wordButton.setAttribute('aria-label', item.word + '，' + item.meaning + '，听发音');
        wordButton.style.left = x + 'px'; wordButton.style.top = y + 'px';
        wordButton.hidden = false;
        const labelWidth = wordLabel.offsetWidth;
        const compact = root.matchMedia("(max-width: 730px)").matches;
        const onRight = compact ? x < width / 2 : width - x >= labelWidth + 43;
        const room = onRight ? width - x : x;
        wordButton.classList.toggle('to-right', onRight);
        const bodyTop = scenePanel.querySelector('.home-kicker').getBoundingClientRect().top - image.getBoundingClientRect().top;
        const aboveCopy = compact && y > wordLabel.offsetHeight + 36 && y + wordLabel.offsetHeight + 28 >= bodyTop && y < bodyTop + 45;
        wordButton.classList.toggle('above', y > height - 51 || aboveCopy);
        // Under the pin, a long bilingual label can use the full width of a phone.
        const underPin = room < labelWidth + 35;
        wordButton.classList.toggle('under-pin', underPin);
        if (underPin) {
          const start = Math.max(4, Math.min(width - labelWidth - 4, x - labelWidth / 2));
          wordButton.style.setProperty('--label-x', start - x + 'px');
          wordButton.style.setProperty('--stem-x', x - start + 'px');
        }
        break;
      }
    }
    function drawScene() {
      scenePanel.hidden = !scene;
      if (!scene) return;
      clip = listening.find((lesson) => lesson.lessonId === listeningLinks[scene.id]);
      byId('homeTitle').textContent = names[scene.id] || scene.english;
      byId('homeMode').textContent = clip ? '精听与跟读' : '看图识词';
      byId('homeLevel').textContent = clip ? clip.levelLabel : scene.category;
      byId('homeSubtitle').textContent = clip ? clip.title : scene.title;
      byId('homeFocus').textContent = scene.id === 'cafe' ? '听听顾客点了什么，想坐在哪里，再跟读一遍。' : clip?.focus || scene.description;
      wordButton.hidden = true;
      const focalY = { airport: 22, gym: 5, apartment: 15 };
      image.style.setProperty("--home-focus-y", (focalY[scene.id] ?? 30) + "%");
      wordButton.setAttribute("aria-expanded", "false");
      image.alt = scene.imageAlt;
      if (scene.thumbnail) image.srcset = scene.thumbnail + ' 384w, ' + scene.image + ' 1536w';
      else image.removeAttribute('srcset');
      image.src = scene.image;
      positionWord();
      const index = scenes.indexOf(scene);
      const others = [...new Set([1, -1, 8].map((offset) => scenes[wrap(index + offset, scenes.length)]))].filter((s) => s !== scene);
      byId('homePlaces').replaceChildren(...others.map((s) => {
        const button = document.createElement('button'); button.type = 'button'; button.dataset.homePlace = s.placeId;
        const thumb = document.createElement('img'); thumb.src = s.thumbnail || s.image; thumb.alt = ''; thumb.loading = 'lazy';
        const labels = document.createElement('span'), english = node('em', s.english); english.lang = 'en';
        labels.append(node('strong', s.title), english); button.append(thumb, labels, icon('diagonal'));
        button.addEventListener('click', () => openScene(s.placeId)); return button;
      }));
    }
    function drawPhrase() {
      phrase = expressions.find((item) => item.id === phrases[scene?.id]) || expressions[0];
      phrasePanel.hidden = !phrase;
      if (!phrase) return;
      const words = phrase.phrase.split(' ');
      const cut = Math.max(1, Math.floor(words.length / 2));
      const quote = byId('homeQuote');
      quote.replaceChildren(document.createTextNode(words.slice(0, cut).join(' ')));
      if (cut < words.length) quote.append(document.createTextNode(' '), node('em', words.slice(cut).join(' ')));
      quote.classList.toggle('long', phrase.phrase.length > 25);
      byId('homeMeaning').textContent = phrase.meaning_cn;
    }
    function refresh() {
      const now = new Date(), day = dayIndex(now);
      if (day !== renderedDay) {
        renderedDay = day;
        const date = byId('homeDate');
        date.dateTime = new Date(day * dayMs).toISOString().slice(0, 10);
        date.textContent = (now.getMonth() + 1) + ' 月 ' + now.getDate() + ' 日 · ' + now.toLocaleDateString('zh-CN', { weekday: 'long' });
        scene = sceneForDate(scenes, now); drawScene(); drawPhrase();
      }
      if (scene) {
        const attempted = clip && state.learningStudio.listeningAttempts.some((attempt) => attempt.lessonId === clip.lessonId);
        byId('homeStart').lastElementChild.textContent = clip ? (attempted ? '继续精听' : '开始精听') : '开始识词';
      }
      if (phrase) {
        const saved = state.favorites.has(phrase.id);
        byId('homeFavorite').setAttribute('aria-pressed', String(saved));
        byId('homeFavorite').setAttribute('aria-label', saved ? '取消收藏今日表达' : '收藏今日表达');
      }
      const minutes = state.learningStudio.preferences.minutes;
      home.querySelectorAll('[data-home-minutes]').forEach((button) => button.setAttribute('aria-pressed', String(Number(button.dataset.homeMinutes) === minutes)));
      byId('homeMinutes').value = String(minutes);
      const level = pathway.find((item) => item.id === state.pathwayProgress.levelId) || pathway[0];
      if (level) {
        byId('homeStage').textContent = level.label;
        byId('homeStageTitle').textContent = level.title.split(/[：:]/)[0];
        const index = pathway.indexOf(level);
        byId('homeStageLine').replaceChildren(...pathway.map((_, i) => {
          const tick = document.createElement('i'); tick.classList.toggle('filled', i <= index); return tick;
        }));
      }
    }
    function renderPlan(plan, navigate) {
      byId('homePlanMeta').textContent = plan.tasks.length + ' 个步骤 · 约 ' + plan.plannedMinutes + ' 分钟';
      const signature = JSON.stringify(plan.tasks);
      if (lastTasks === signature) return;
      lastTasks = signature;
      const types = { review: 'today', repair: 'sliders', learn: 'book', listen: 'headset', foundation: 'book' };
      byId('homeTasks').replaceChildren(...plan.tasks.map((task) => {
        const li = document.createElement('li'), button = document.createElement('button'); button.type = 'button';
        const badge = document.createElement('span'); badge.className = 'home-task-icon'; badge.append(icon(types[task.kind] || 'book'));
        const body = document.createElement('span'); body.className = 'home-task-text';
        const lessonTitle = task.detail.includes('：') ? task.detail.split('：')[0].replace(/^\d+\s*·\s*/, '') : '';
        body.append(node('strong', task.title), node('small', [task.label, lessonTitle].filter(Boolean).join(' · ')));
        const minutes = node('span', task.minutes + ' 分钟'); minutes.className = 'home-task-minutes';
        button.append(badge, body, minutes, icon('chevron')); button.title = task.detail + ' ' + task.reason;
        button.addEventListener('click', () => navigate(task.action)); li.append(button); return li;
      }));
      if (!plan.tasks.length) byId('homeTasks').append(node('li', '当前阶段已练完，可在学习计划设置中选择下一阶段。'));
    }
    function alignClock() {
      const changed = renderedDay !== dayIndex(new Date());
      refresh();
      if (changed) options.refreshPlan();
      clearTimeout(timer);
      const now = new Date(), next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = setTimeout(alignClock, next - now + 30);
    }
    function setMinutes(value) {
      const notice = byId('homeNotice');
      notice.hidden = options.setMinutes(Number(value));
      if (!notice.hidden) notice.textContent = '每日时长未能保存，请检查浏览器存储后重试。';
      refresh();
    }
    home.querySelectorAll('[data-home-minutes]').forEach((button) => button.addEventListener('click', () => setMinutes(button.dataset.homeMinutes)));
    byId('homeMinutes').addEventListener('change', (event) => setMinutes(event.target.value));
    byId('homeStart').addEventListener('click', () => {
      if (clip) options.navigate({ type: 'listening', lessonId: clip.lessonId });
      else if (scene) openScene(scene.placeId);
    });
    wordButton.addEventListener('click', () => {
      if (!word) return;
      const open = wordButton.getAttribute('aria-expanded') === 'true';
      wordButton.setAttribute('aria-expanded', String(!open));
      if (!open) options.speak(word.word);
    });
    wordButton.addEventListener('keydown', event => {
      if (event.key === 'Escape') wordButton.setAttribute('aria-expanded', 'false');
    });
    byId('homeSpeak').addEventListener('click', () => { if (phrase) options.speak(phrase.phrase); });
    byId('homeFavorite').addEventListener('click', () => { if (phrase) options.toggleFavorite(phrase.id); });
    byId('homeAllScenes').addEventListener('click', () => options.setView('scenarios'));
    byId('homeSync').addEventListener('click', () => byId('openSyncBtn').click());
    document.querySelectorAll('[data-home-route]').forEach((button) => button.addEventListener('click', () => {
      options.setView(button.dataset.homeRoute); root.scrollTo(0, 0);
    }));
    image.addEventListener('load', positionWord);
    image.addEventListener('error', () => {
      wordButton.hidden = true;
      if (!image.srcset || !scene?.thumbnail) return;
      const failed = image.currentSrc;
      image.removeAttribute('srcset');
      image.src = failed.endsWith('/' + scene.thumbnail) ? scene.image : scene.thumbnail;
    });
    if (root.ResizeObserver) new ResizeObserver(positionWord).observe(image);
    else root.addEventListener('resize', positionWord);
    root.addEventListener('pageshow', alignClock);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) alignClock(); });
    alignClock();
    return { refresh, renderPlan };
  }

  const api = { sceneForDate, mount };
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.DailyHome = api;
})(typeof window !== 'undefined' ? window : null);
