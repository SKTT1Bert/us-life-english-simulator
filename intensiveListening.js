(function (root) {
  'use strict';
  const captions = root.ListeningCaptions;
  const owner = 'intensive-listening';
  const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

  function audioDuration(url, signal) {
    return new Promise((resolve, reject) => {
      const audio = new Audio();
      const timer = setTimeout(() => finish(new Error('读取音频超时，请重新选择文件。')), 15000);
      function finish(error) {
        const duration = audio.duration;
        clearTimeout(timer);
        signal.removeEventListener('abort', cancel);
        audio.onloadedmetadata = audio.onerror = null;
        audio.removeAttribute('src'); audio.load();
        if (error) reject(error); else resolve(duration);
      }
      const cancel = () => finish(new DOMException('Cancelled', 'AbortError'));
      signal.addEventListener('abort', cancel, { once: true });
      audio.onloadedmetadata = () => finish();
      audio.onerror = () => finish(new Error('浏览器无法读取这段音频，请试试 MP3、WAV 或 M4A 文件。'));
      audio.preload = 'metadata';
      audio.src = url;
    });
  }

  async function transcribe(file, duration, signal, onProgress) {
    if (file.size > 8 * 1024 * 1024 || (Number.isFinite(duration) && duration > 30.5)) throw Error('这段音频较长，请同时选择配套的 SRT 或 VTT 字幕。');
    const { audio, duration: decodedDuration } = await root.SkillMedia.decode(file);
    signal.throwIfAborted();
    const job = root.SkillMedia.request('speechFeedback.worker.js', { audio, timestamps: true }, onProgress);
    signal.addEventListener('abort', job.cancel, { once: true });
    try { return captions.fromTranscription((await job.promise).chunks, decodedDuration); }
    finally { signal.removeEventListener('abort', job.cancel); }
  }

  function mount(panel, options) {
    const el = name => panel.querySelector('#intensive' + name);
    const materials = captions.recordings(options.clips);
    const materialSelect = el('Material'), list = el('Cues'), status = el('Status');
    const importStatus = el('ImportStatus'), playStatus = el('PlaybackStatus');
    let material = materials.find(item => item.id === options.level) || materials[0];
    let selected = 0, imported = null, loadRequest = null, translation = null;
    let rows = [];
    const cue = () => material.cues[selected];
    const stop = () => root.EnglishSpeech.stop(owner);

    for (const set of materials) materialSelect.add(new Option(set.title, set.id));
    function refreshActions() {
      const item = cue(), saved = options.findExpression(item.en, item.savedId);
      el('Save').disabled = Boolean(saved);
      el('Save').textContent = saved ? '已加入个人表达' : '加入个人表达和复习';
      el('Review').hidden = !saved;
      el('Translate').hidden = el('CloudNote').hidden = Boolean(item.zh) || el('Captions').value !== 'both';
      el('Translate').disabled = Boolean(translation);
    }
    function showCredit() {
      const credit = el('Credit'), clip = cue().clip;
      credit.replaceChildren();
      if (!clip) {
        credit.textContent = material.origin === 'gemini' ? '双语字幕和时间码由 Google Gemini 生成。保存句子时可校对原文和译文。'
          : material.origin === 'whisper' ? '英文字幕由本机转写，可在保存句子时校对。' : '音频与字幕来自你选择的文件。';
        return;
      }
      function link(label, url) {
        const a = document.createElement('a');
        a.textContent = label; a.href = url; a.target = '_blank'; a.rel = 'noreferrer';
        return a;
      }
      credit.append(`录音 ${clip.speaker} · `, link(clip.audioLicense, clip.audioLicenseUrl),
        `　原句 ${clip.sentenceAuthor} · `, link(clip.textLicense, clip.textLicenseUrl), '　', link('Tatoeba 原句', clip.sourceUrl));
    }
    function cancelTranslation() {
      if (!translation) return;
      translation.abort();
      translation = null;
      status.textContent = '';
    }
    function select(index, scroll = false) {
      if (index !== selected) {
        cancelTranslation();
        status.textContent = '';
      }
      rows[selected]?.setAttribute('aria-pressed', 'false');
      selected = index;
      const row = rows[index];
      row.setAttribute('aria-pressed', 'true');
      if (scroll) {
        const bounds = list.getBoundingClientRect(), item = row.getBoundingClientRect();
        if (item.bottom > bounds.bottom) list.scrollTop += item.bottom - bounds.bottom;
        else if (item.top < bounds.top) list.scrollTop += item.top - bounds.top;
      }
      el('Position').textContent = `第 ${selected + 1} / ${rows.length} 句 · ${material.id === 'local' ? material.title : '真人原声'}`;
      showCredit(); refreshActions();
    }
    function play(index, continuous) {
      stop(); select(index, true);
      const parts = continuous ? material.cues.slice(index) : [cue()];
      const stopped = () => { el('Stop').disabled = true; };
      el('Stop').disabled = false;
      root.EnglishSpeech.playRecordings(parts, {
        owner, rate: Number(el('Rate').value), description: '原声',
        onStart: offset => select(index + offset, true),
        onStatus: message => { playStatus.textContent = message; },
        onEnd: stopped, onError: stopped,
        onCancel: () => { stopped(); playStatus.textContent = '已停止播放。'; }
      });
    }
    function render() {
      stop(); cancelTranslation();
      status.textContent = ''; playStatus.textContent = '';
      materialSelect.value = material.id;
      rows = material.cues.map((item, index) => {
        const row = document.createElement('button');
        row.type = 'button'; row.setAttribute('aria-pressed', 'false');
        const number = document.createElement('span'); number.className = 'cue-number'; number.textContent = String(index + 1).padStart(2, '0');
        const text = document.createElement('span'); text.className = 'cue-copy';
        const english = document.createElement('span'); english.lang = 'en'; english.textContent = item.en;
        const chinese = document.createElement('span'); chinese.lang = 'zh-CN'; chinese.textContent = item.zh || '可为本句补上中文';
        const blind = document.createElement('span'); blind.className = 'cue-blind'; blind.textContent = `播放第 ${index + 1} 句`;
        text.append(english, chinese, blind); row.append(number, text);
        row.addEventListener('click', () => play(index, false));
        return row;
      });
      const fragment = document.createDocumentFragment();
      for (const row of rows) { const li = document.createElement('li'); li.append(row); fragment.append(li); }
      list.replaceChildren(fragment);
      list.dataset.mode = el('Captions').value;
      list.scrollTop = 0;
      select(0);
    }
    function setLoading(active) {
      el('Cancel').hidden = !active; el('Load').disabled = active;
      if (el('Gemini')) el('Gemini').disabled = active;
    }
    function cancelLoad() {
      if (!loadRequest) return;
      loadRequest.abort(); loadRequest = null;
      setLoading(false);
      importStatus.textContent = '已取消载入。';
    }
    async function loadFiles(useGemini = false) {
      cancelLoad();
      const file = el('AudioFile').files[0], subtitles = !useGemini && el('SubtitleFile').files[0];
      if (!file) { importStatus.textContent = '请先选择英文音频。'; return; }
      const personal = useGemini && el('GeminiAccess')?.value === 'personal';
      const key = personal ? el('GeminiKey').value.trim() : '';
      if (personal && !key) {
        importStatus.textContent = '请先填写这个项目的 Gemini API 密钥。';
        el('GeminiSettings').open = true; el('GeminiKey').focus(); return;
      }
      if (subtitles?.size > captions.MAX_SUBTITLE_BYTES) { importStatus.textContent = '请选择 1 MB 以内的字幕文件。'; return; }
      const request = new AbortController(), { signal } = request;
      loadRequest = request;
      setLoading(true);
      importStatus.textContent = '正在读取音频…';
      const url = URL.createObjectURL(file);
      let adopted = false;
      try {
        const duration = await audioDuration(url, signal);
        signal.throwIfAborted();
        let cues;
        if (useGemini) {
          importStatus.textContent = '正在准备这段录音…';
          const gemini = await import('./geminiCaptions.mjs');
          signal.throwIfAborted();
          cues = await gemini.generate(file, duration, { key, signal, onUpload() {
            importStatus.textContent = '正在请 Gemini 听写英文、翻译中文并标记每句的时间…';
          } });
        } else if (subtitles) {
          cues = captions.parse(await subtitles.text());
          if (Number.isFinite(duration) && cues.some(item => item.start >= duration || item.end > duration + 0.25)) {
            throw Error('字幕超出了音频时长，请检查是否选对了文件。');
          }
        } else {
          importStatus.textContent = '正在准备本机英文转写，首次使用需下载语音模型…';
          cues = await transcribe(file, duration, signal, percent => {
            if (!signal.aborted) importStatus.textContent = `正在准备本机转写 · ${percent}%`;
          });
        }
        signal.throwIfAborted();
        stop();
        if (imported) URL.revokeObjectURL(imported.url);
        const title = file.name.replace(/\.[^.]+$/, '') || '我的音频';
        const origin = useGemini ? 'gemini' : subtitles ? 'subtitles' : 'whisper';
        imported = { id: 'local', title, url, origin, cues: cues.map(item => ({ ...item, src: url })) };
        let option = materialSelect.querySelector('[value="local"]');
        if (!option) { option = new Option('', 'local'); materialSelect.add(option); }
        option.textContent = `我的音频 · ${title}`;
        material = imported; adopted = true;
        render(); el('Files').open = false;
        status.textContent = `已载入 ${cues.length} 条字幕。`;
        importStatus.textContent = '';
      } catch (error) {
        if (!signal.aborted) {
          importStatus.textContent = error instanceof TypeError ? '字幕工具未能加载，请刷新页面后重试。' : error.message || '载入失败，请重新选择文件。';
          if (useGemini && !personal && error.code === 'unavailable') {
            el('GeminiAccess').value = 'personal'; showAccess();
            el('GeminiSettings').open = true;
          }
        }
      } finally {
        if (!adopted) URL.revokeObjectURL(url);
        if (loadRequest === request) {
          loadRequest = null; setLoading(false);
        }
      }
    }
    async function translate() {
      const item = cue(), request = new AbortController();
      cancelTranslation(); translation = request;
      const timeout = setTimeout(() => request.abort(), 12000);
      refreshActions(); status.textContent = '正在翻译这句英文…';
      try {
        const zh = await captions.translate(item.en, request.signal);
        if (translation !== request || item !== cue()) return;
        item.zh = zh; item.translated = true;
        rows[selected].querySelector('[lang="zh-CN"]').textContent = zh;
        status.textContent = '中文来自 MyMemory。保存时可以修改译文。';
      } catch (error) {
        if (translation === request) status.textContent = error instanceof TypeError || request.signal.aborted
          ? '暂时连不上翻译服务，可以重试，或在保存时填写中文。' : error.message;
      } finally {
        clearTimeout(timeout);
        if (translation === request) { translation = null; refreshActions(); }
      }
    }
    materialSelect.addEventListener('change', () => {
      cancelLoad();
      material = materialSelect.value === 'local' ? imported : materials.find(item => item.id === materialSelect.value);
      render();
    });
    el('Captions').addEventListener('change', () => { list.dataset.mode = el('Captions').value; refreshActions(); });
    el('Rate').addEventListener('change', stop);
    el('Replay').addEventListener('click', () => play(selected, false));
    el('Sequence').addEventListener('click', () => play(selected, true));
    el('Stop').addEventListener('click', stop);
    el('Load').addEventListener('click', () => loadFiles());
    const siteNote = el('GeminiNote')?.textContent;
    function showAccess() {
      const personal = el('GeminiAccess').value === 'personal';
      el('PersonalKey').hidden = !personal;
      el('GeminiNote').textContent = personal
        ? '点击生成后，本机会把所选录音直接发送给 Google Gemini。每段最长 5 分钟、最多 20 MB。Google 可能使用免费层的内容改进产品。' : siteNote;
      if (!personal) el('GeminiKey').value = '';
    }
    if (el('GeminiTools')) {
      el('GeminiTools').hidden = false;
      el('Gemini').addEventListener('click', () => loadFiles(true));
      let userChose = false;
      el('GeminiAccess').addEventListener('change', () => {
        userChose = true; cancelLoad(); importStatus.textContent = ''; showAccess();
      });
      let checked = false;
      el('Files').addEventListener('toggle', async () => {
        if (!el('Files').open || checked) return;
        checked = true;
        try {
          const gemini = await import('./geminiCaptions.mjs');
          if (await gemini.sharedAvailable() || loadRequest || userChose) return;
          el('GeminiAccess').value = 'personal';
          showAccess();
          el('GeminiSettings').open = true;
        } catch { /* File import and local transcription also work without the online module. */ }
      });
      root.addEventListener('pagehide', () => { el('GeminiKey').value = ''; });
    }
    el('Cancel').addEventListener('click', cancelLoad);
    for (const field of ['AudioFile', 'SubtitleFile']) el(field).addEventListener('change', () => { cancelLoad(); importStatus.textContent = ''; });
    el('Translate').addEventListener('click', translate);
    el('Save').addEventListener('click', () => {
      stop();
      const item = cue(), clip = item.clip;
      const source = clip ? `精听 · ${clip.title} · 原句 ${clip.sentenceAuthor} (${clip.textLicense}) · ${clip.sourceUrl}`
        : `个人音频 · ${clock(item.start)}${material.origin === 'whisper' ? ' · 本机转写' : material.origin === 'gemini' ? ' · Gemini 双语字幕' : ''}${item.translated ? ' · MyMemory 译文' : ''}`;
      options.edit({ phrase: item.en, meaning_cn: item.zh, source }, item.translated || material.origin === 'gemini' ? 'model-assisted' : 'user', saved => {
        item.savedId = saved.id;
        refreshActions();
        status.textContent = '已保存到个人表达，并加入待复习列表。';
        el('Review').focus();
      });
    });
    el('Review').addEventListener('click', () => {
      const saved = options.findExpression(cue().en, cue().savedId);
      if (saved) options.review(saved.id); else refreshActions();
    });
    function suspend() { stop(); cancelLoad(); cancelTranslation(); refreshActions(); }
    panel.addEventListener('toggle', () => {
      if (panel.open) { root.ListeningLab.stop(); refreshActions(); }
      else suspend();
    });
    root.addEventListener('daily-english-view', event => { if (event.detail.view !== 'listening') suspend(); else refreshActions(); });
    root.addEventListener('pagehide', event => { suspend(); if (!event.persisted && imported) URL.revokeObjectURL(imported.url); });
    render();
    return { refresh: refreshActions };
  }
  root.IntensiveListening = { mount };
})(window);
