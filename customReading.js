(function (root) {
  'use strict';
  const LIMIT = 5000;
  const OWNER = 'custom-reading';
  const words = text => String(text).toLowerCase().replace(/’/g, "'").match(/[a-z0-9]+(?:'[a-z]+)*/g) || [];
  function sentences(text, intl = Intl) {
    const segmenter = typeof intl.Segmenter === 'function' ? new intl.Segmenter('en', { granularity: 'sentence' }) : null;
    return String(text).trim().split(/\r?\n+/).flatMap(line => {
      const list = segmenter ? [...segmenter.segment(line)].map(x => x.segment) : line.split(/(?<=[.!?])\s+(?=[A-Z"“])/);
      const merged = [];
      for (const piece of list) {
        const part = piece.trim();
        if (!part) continue;
        if (/\b(?:Mr|Mrs|Ms|Dr|Prof|St|vs|Fig|e\.g|i\.e)\.$/i.test(merged.at(-1) || '')) merged[merged.length - 1] += ' ' + part;
        else merged.push(part);
      }
      return merged;
    });
  }
  function compare(expected, heard) {
    const a = words(expected), b = words(heard);
    const width = b.length + 1;
    const dp = new Uint16Array((a.length + 1) * width);
    for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--)
      dp[i * width + j] = a[i] === b[j] ? 1 + dp[(i + 1) * width + j + 1] : Math.max(dp[(i + 1) * width + j], dp[i * width + j + 1]);
    const missing = [], extra = [];
    let i = 0, j = 0;
    while (i < a.length || j < b.length) {
      if (i < a.length && j < b.length && a[i] === b[j]) { i++; j++; }
      else if (i < a.length && (j === b.length || dp[(i + 1) * width + j] >= dp[i * width + j + 1])) missing.push(a[i++]);
      else extra.push(b[j++]);
    }
    return { missing, extra };
  }

  if (typeof module === 'object' && module.exports) { module.exports = { sentences, compare, LIMIT }; return; }
  const $ = id => document.getElementById('read' + id);
  if (!$('Input')) return;
  const demo = 'Now let’s look at how we’ll compare the two groups. We’ll compare Day 6 switch costs while taking Day 1 scores into account. Better math performance by itself does not show transfer to a different task.';
  let rows = [], selected = 0, speechActive = false, audio = null, audioURL = '', speechRequest = null, attempt = 0, translateRun = 0, translationBusy = false;
  const announce = message => { $('Status').textContent = message; };
  function stopVoice() { root.EnglishSpeech.stop(OWNER); speechActive = false; $('Stop').disabled = true; }
  function resetAttempt() {
    ++attempt;
    recorder.cancel(); speechRequest?.cancel(); speechRequest = null;
    $('Replay').pause(); $('Replay').removeAttribute('src'); $('Replay').hidden = true;
    if (audioURL) URL.revokeObjectURL(audioURL);
    audio = null; audioURL = ''; $('Record').disabled = rows.length === 0; $('EndRecord').disabled = true; $('Compare').disabled = true; $('Feedback').textContent = '';
  }
  const recorder = root.SkillMedia.recorder(ready => {
    audio = ready;
    if (audioURL) URL.revokeObjectURL(audioURL);
    audioURL = URL.createObjectURL(ready.blob);
    $('Replay').src = audioURL; $('Replay').hidden = false;
    $('Compare').disabled = false; $('Record').disabled = false; $('EndRecord').disabled = true;
  }, status => {
    const running = recorder.active;
    $('Record').disabled = running; $('EndRecord').disabled = !running;
    announce(status.replace('本机转写', '本机文字对照'));
  });
  function updateSelection(index) {
    selected = index;
    $('Current').textContent = rows[index] || '';
    $('Position').textContent = `第 ${index + 1} / ${rows.length} 句`;
    $('Prev').disabled = index === 0; $('Next').disabled = index === rows.length - 1;
    Array.from($('SentenceList').children).forEach((item, i) => item.firstChild.setAttribute('aria-pressed', String(i === index)));
  }
  function choose(index) { stopVoice(); resetAttempt(); updateSelection(index); announce('可以听示范，或自己读一遍。'); }
  function play(all, slow = false) {
    if (!rows.length) return;
    stopVoice();
    if (all || recorder.active) resetAttempt();
    else $('Replay').pause();
    speechActive = true; $('Stop').disabled = false;
    const end = () => { speechActive = false; $('Stop').disabled = true; };
    root.EnglishSpeech.play(all ? rows : [rows[selected]], {
      owner: OWNER, rate: slow ? 0.72 : Number($('Speed').value),
      onStart: i => { if (speechActive && all) updateSelection(i); },
      onEnd: end, onError: end, onCancel: end, onStatus: announce,
    });
  }
  function clearTranslation() {
    ++translateRun; translationBusy = false; $('Translation').textContent = ''; $('Translation').hidden = true; $('TranslateStatus').textContent = '';
    $('Translate').disabled = !rows.length;
  }
  function render(showMessage = true) {
    stopVoice(); rows = sentences($('Input').value.slice(0, LIMIT)); resetAttempt(); clearTranslation(); $('SentenceList').replaceChildren();
    $('Count').textContent = `${$('Input').value.length} / ${LIMIT}`;
    $('Controls').hidden = !rows.length;
    for (const [i, line] of rows.entries()) {
      const li = document.createElement('li'), button = document.createElement('button');
      button.type = 'button'; button.textContent = line; button.lang = 'en'; button.addEventListener('click', () => choose(i));
      li.append(button); $('SentenceList').append(li);
    }
    if (rows.length) updateSelection(0);
    if (showMessage) announce(rows.length ? `已分成 ${rows.length} 句。点“朗读全文”或选一句开始。` : '请先粘贴一段英文。');
  }
  $('Prepare').addEventListener('click', () => { render(); if (rows.length) $('ReadAll').focus(); else $('Input').focus(); });
  $('Demo').addEventListener('click', () => {
    if ($('Input').value.trim() && !root.confirm('用示例替换当前英文？')) return;
    $('Input').value = demo; render();
  });
  $('Input').addEventListener('input', () => {
    $('Count').textContent = `${$('Input').value.length} / ${LIMIT}`;
    rows = []; stopVoice(); resetAttempt(); clearTranslation(); $('Controls').hidden = true;
    announce('文字已更新，点“开始练习”重新分句。');
  });
  $('Prev').addEventListener('click', () => choose(selected - 1));
  $('Next').addEventListener('click', () => choose(selected + 1));
  $('ReadAll').addEventListener('click', () => play(true));
  $('ReadCurrent').addEventListener('click', () => play(false));
  $('Slow').addEventListener('click', () => play(false, true));
  $('Stop').addEventListener('click', () => { stopVoice(); announce('已停止朗读。'); });
  $('Record').addEventListener('click', () => { stopVoice(); resetAttempt(); recorder.start(); });
  $('EndRecord').addEventListener('click', () => {
    recorder.stop(); $('EndRecord').disabled = true; announce('正在准备录音回放…');
  });
  $('Compare').addEventListener('click', async () => {
    if (!audio || speechRequest) return;
    stopVoice(); $('Replay').pause(); $('Compare').disabled = true;
    const current = attempt, expected = rows[selected];
    announce('正在本机转写。首次使用可能需要下载语音模型。');
    try {
      speechRequest = root.SkillMedia.request('speechFeedback.worker.js', { audio: audio.audio }, percent => {
        if (current === attempt) announce(`正在准备本机转写：${percent}%`);
      });
      const result = await speechRequest.promise;
      if (current !== attempt) return;
      const heard = String(result.text || '').trim();
      if (!words(heard).length) { announce('没有识别出英文。请检查录音后再试。'); return; }
      const { missing, extra } = compare(expected, heard);
      $('Feedback').textContent = `识别到：${heard}\n${missing.length ? '未识别或可能读漏：' + missing.join('、') : '没有发现漏词。'}${extra.length ? '\n多识别或可能读错：' + extra.join('、') : ''}`;
      announce('对照完成。识别结果不等于发音评分，请结合录音听。');
    } catch (error) { if (current === attempt) announce(error.message || '语音转写失败，请重试。'); }
    finally { if (current === attempt) { speechRequest = null; $('Compare').disabled = !audio; } }
  });
  $('Translate').addEventListener('click', async () => {
    if (translationBusy || !rows.length) return;
    const Translator = root.Translator;
    if (typeof Translator?.create !== 'function') { $('TranslateStatus').textContent = '此浏览器没有可用的内置翻译。朗读和跟读仍可用；翻译可试桌面版 Chrome。'; return; }
    const current = ++translateRun;
    const source = $('Input').value.trim();
    let engine;
    translationBusy = true; $('Translate').disabled = true; $('TranslateStatus').textContent = '正在准备英译中模型…';
    try {
      engine = await Translator.create({ sourceLanguage: 'en', targetLanguage: 'zh', monitor(monitor) {
        monitor.addEventListener('downloadprogress', event => {
          if (current === translateRun) $('TranslateStatus').textContent = `正在下载翻译模型：${Math.round(event.loaded * 100)}%`;
        });
      } });
      if (current !== translateRun) return;
      $('TranslateStatus').textContent = '正在本机翻译…';
      const result = await engine.translate(source);
      if (current !== translateRun) return;
      $('Translation').textContent = result; $('Translation').hidden = false;
      $('TranslateStatus').textContent = '浏览器内置译文，仅供参考。';
    } catch { if (current === translateRun) $('TranslateStatus').textContent = '本机翻译暂不可用。请检查浏览器、语言模型或网络后重试。'; }
    finally { engine?.destroy?.(); if (current === translateRun) { translationBusy = false; $('Translate').disabled = false; } }
  });
  root.addEventListener('daily-english-view', ({ detail }) => {
    if (detail?.view !== 'custom-reading') { stopVoice(); resetAttempt(); }
  });
  root.addEventListener('pagehide', () => { stopVoice(); resetAttempt(); clearTranslation(); });
  if (new URLSearchParams(root.location.search).get('practice') === 'read') root.setView('custom-reading');
})(typeof window === 'undefined' ? globalThis : window);
