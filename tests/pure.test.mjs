import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const outDir = process.env.TEST_OUT_DIR;
if (!outDir) {
  throw new Error('TEST_OUT_DIR is required (run via `npm test`).');
}

const { transposeKey, transposeLyrics, keyDistance } = require(join(outDir, 'transpose.js'));
const { parseSection } = require(join(outDir, 'sections.js'));
const { repairChord, convertChartToInline, detectSheetKind } = require(
  join(outDir, 'chartToInline.js'),
);

test('transposeKey uses conventional major and minor target spellings', () => {
  const cases = [
    ['G', 1, 'Ab'],
    ['A', 1, 'Bb'],
    ['C', 3, 'Eb'],
    ['D', -1, 'Db'],
    ['F', -1, 'E'],
    ['Cm', 1, 'C#m'],
    ['Gm', 1, 'G#m'],
    ['Am', 1, 'Bbm'],
    ['Em', -1, 'Ebm'],
    ['Gb', 0, 'Gb'],
  ];
  for (const [key, semis, expected] of cases) {
    assert.equal(transposeKey(key, semis), expected, `${key} + ${semis}`);
  }
});

test('transposeLyrics matches target key spelling and preserves section markers', () => {
  const target = transposeKey('G', 1);
  assert.equal(
    transposeLyrics('[Verse 1]\n[G]主啊 [D/F#]我愛 [Em]祢 [C]', 1, target),
    '[Verse 1]\n[Ab]主啊 [Eb/G]我愛 [Fm]祢 [Db]',
  );
  assert.equal(keyDistance('G', 'F'), -2);
});

test('parseSection handles numbered headers and strips wrappers', () => {
  assert.equal(parseSection('Verse 1')?.label, 'Verse 1');
  assert.equal(parseSection('(Chorus x2)')?.label, 'Chorus');
  assert.equal(parseSection('Bridge')?.label, 'Bridge');
  assert.equal(parseSection('Piano'), null);
});

test('repairChord fixes OCR damage without turning English prose into chords', () => {
  assert.equal(repairChord('a'), null);
  assert.equal(repairChord('am'), null);
  assert.equal(repairChord('By'), null);
  assert.equal(repairChord('Cmy'), 'Cm7');
  assert.equal(repairChord('Bh(sus4)'), 'Bbsus4');
  assert.equal(repairChord('Dmaj7'), 'Dmaj7');
});

test('tidyChinese collapses consecutive CJK spaces without lookbehind', () => {
  const res = convertChartToInline('字 字 字 字\n你 是 我 的 牧 者\n你 是 God 的 主');
  assert.equal(res.lyrics.includes('字字字字'), true);
  assert.equal(res.lyrics.includes('你是我的牧者'), true);
  assert.equal(res.lyrics.includes('你是 God 的主'), true);
});

test('convertChartToInline keeps numbered section headers and handles lead sheet rows', () => {
  const chart = convertChartToInline('D   E   A\n你 是 我 的 主\nG   D\nVerse 1\n歌詞在這裡');
  assert.equal(chart.lyrics.includes('[Verse 1]'), true);

  const lead = [
    '1 1 3 5 | 5 6 5 -',
    '| Ab - - Absus4 | x 4',
    '5 3 2 1 | 1 - - -',
    'A man went home',
    'EHRBRCFT',
    '4 5 6 5 | 3 2 1 -',
    '你 是 我 的 牧 者',
  ].join('\n');
  assert.equal(detectSheetKind(lead), 'lead_sheet');
  const conv = convertChartToInline(lead);
  assert.equal(conv.lyrics.includes('Absus4'), false);
  assert.equal(conv.lyrics.includes('EHRBRCFT'), false);
  assert.equal(conv.lyrics.includes('A man went home'), true);
  assert.equal(conv.lyrics.includes('你是我的牧者'), true);
});
