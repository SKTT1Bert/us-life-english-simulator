const assert = require('node:assert/strict');
const test = require('node:test');
const { sentences, compare, LIMIT } = require('../customReading.js');

test('splits paragraphs and preserves common titles, initials and decimals', () => {
  assert.deepEqual(sentences('  Dr. Smith said the score was 3.5. Is that good?\n\nYes, it is!  '),
    ['Dr. Smith said the score was 3.5.', 'Is that good?', 'Yes, it is!']);
  assert.deepEqual(sentences('First line\nSecond line'), ['First line', 'Second line']);
  assert.deepEqual(sentences('  '), []);
  assert.equal(LIMIT, 5000);
});
test('has a sentence fallback where Intl.Segmenter is unavailable', () => {
  assert.deepEqual(sentences('Dr. Rivera spoke. We listened.', {}), ['Dr. Rivera spoke.', 'We listened.']);
});
test('compares text without treating punctuation as pronunciation evidence', () => {
  assert.deepEqual(compare('We’ll read it twice.', "we'll READ twice, now."), { missing: ['it'], extra: ['now'] });
  assert.deepEqual(compare('Ready, set, go!', 'Ready set go'), { missing: [], extra: [] });
});
