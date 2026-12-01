(function (root) {
  'use strict';
  const MAX_CUES = 2000;
  const MAX_SUBTITLE_BYTES = 1024 * 1024;
  const chinese = /\p{Script=Han}/u;
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

  function plainText(value) {
    return value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (original, token) => {
      if (token[0] !== '#') return entities[token.toLowerCase()] ?? original;
      const code = token[1].toLowerCase() === 'x' ? parseInt(token.slice(2), 16) : Number(token.slice(1));
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : original;
    }).trim();
  }

  function time(value) {
    const match = /^(?:(\d{2,}):)?([0-5]\d):([0-5]\d)[.,](\d{3})$/.exec(value);
    return match ? Number(match[1] || 0) * 3600 + Number(match[2]) * 60 + Number(match[3]) + Number(match[4]) / 1000 : NaN;
  }

  function parse(value) {
    if (typeof value !== 'string' || value.length > MAX_SUBTITLE_BYTES) throw Error('请选择 1 MB 以内的 SRT 或 VTT 字幕。');
    const chunks = value.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim().split(/\n[ \t]*\n+/);
    const cues = [];
    for (const block of chunks) {
      const lines = block.trim().split('\n').map(line => line.trim());
      if (/^(?:WEBVTT(?:\s|$)|NOTE(?:\s|$)|STYLE$|REGION$)/.test(lines[0])) continue;
      const timingIndex = lines[0]?.includes('-->') ? 0 : 1;
      const timing = /^(\S+)\s+-->\s+(\S+)(?:[ \t].*)?$/.exec(lines[timingIndex] || '');
      const start = timing ? time(timing[1]) : NaN;
      const end = timing ? time(timing[2]) : NaN;
      const number = cues.length + 1;
      if (!Number.isFinite(end) || !Number.isFinite(start) || start >= end || (cues.length && start < cues.at(-1).start)) {
        throw Error(`第 ${number} 条字幕的时间码无效，请核对开始、结束时间和排列顺序。`);
      }
      const en = [], zh = [];
      for (const line of lines.slice(timingIndex + 1).join('\n').replace(/<br\s*\/?\s*>/gi, '\n').split('\n')) {
        const text = plainText(line.replace(/<[^>]*>/g, ''));
        if (text) (chinese.test(text) ? zh : en).push(text);
      }
      if (!en.length) throw Error(`第 ${number} 条缺少英文。双语字幕请将英文和中文分行放在同一个时间段。`);
      cues.push({ start, end, en: en.join(' '), zh: zh.join(' ') });
      if (number > MAX_CUES) throw Error(`一次最多载入 ${MAX_CUES} 条字幕，请把材料分成几段。`);
    }
    if (!cues.length) throw Error('没有找到带时间码的英文字幕。请选择 SRT 或 WebVTT 文件。');
    return cues;
  }

  function fromTranscription(chunks, duration) {
    const cues = [];
    for (const [index, chunk] of (chunks || []).entries()) {
      const [start, rawEnd] = chunk.timestamp || [];
      const end = Math.min(duration, rawEnd ?? chunks[index + 1]?.timestamp?.[0] ?? duration);
      const en = chunk.text?.trim();
      if (en && Number.isFinite(start) && start >= 0 && end > start) cues.push({ start, end, en, zh: '' });
    }
    if (!cues.length) throw Error('没有识别出带时间码的英文。可以换一段更清晰的录音，或选择字幕文件。');
    return cues;
  }

  const setTitles = { 'pre-a1': '初次见面', a1: '日常生活', a2: '出行与联络', b1: '邀请与建议', b2: '研究与工作', c1: '学术表达' };
  function recordings(clips) {
    return Object.entries(setTitles).map(([id, title]) => {
      const cues = clips.filter(clip => clip.levelId === id).flatMap(clip => {
        const base = { src: clip.src, clip, start: 0, end: null };
        // The original telephone recording contains two sentences with a pause at 1.46s.
        if (clip.id === 'human-951117') return [
          { ...base, end: 1.46, en: 'The line is busy now.', zh: '现在占线。' },
          { ...base, start: 1.46, en: 'Please hold the line.', zh: '请稍候，别挂电话。' }
        ];
        return [{ ...base, en: clip.text, zh: clip.translation }];
      });
      return { id, title: `${id === 'pre-a1' ? 'Pre-A1' : id.toUpperCase()} · ${title}`, cues };
    }).filter(set => set.cues.length);
  }

  async function translate(en, signal, request = fetch) {
    if (new TextEncoder().encode(en).length > 500) throw Error('这句超过在线翻译的长度限制，可以在保存时自己填写中文。');
    const url = new URL('https://api.mymemory.translated.net/get');
    url.searchParams.set('q', en);
    url.searchParams.set('langpair', 'en|zh-CN');
    const response = await request(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (response.status === 429) throw Error('免费翻译额度已用完，请稍后再试，或在保存时填写中文。');
    if (!response.ok) throw Error('暂时连不上翻译服务，请稍后再试。');
    const data = await response.json();
    if (data.quotaFinished === true || Number(data.responseStatus) === 429) throw Error('免费翻译额度已用完，请稍后再试，或在保存时填写中文。');
    const translated = data.responseData?.translatedText;
    if (Number(data.responseStatus) !== 200 || typeof translated !== 'string' || !translated.trim()) throw Error('这次没有得到译文，可以重试或自己填写中文。');
    return plainText(translated);
  }

  const api = { parse, fromTranscription, recordings, translate, MAX_SUBTITLE_BYTES };
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ListeningCaptions = api;
})(typeof window !== 'undefined' ? window : null);
