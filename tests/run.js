// Zero-dependency checks for the pure modules: node tests/run.js
const assert = require('node:assert');
require('../utils/srtParser.js');
require('../vocab/export.js');
const { srt, exporter } = globalThis.SubLayer;

const sample = '\uFEFF1\r\n00:00:01,000 --> 00:00:03,000\r\n<i>Hello</i> {\\an8}there\r\nsecond line\r\n\r\n\r\n' +
  '00:00:02,500 --> 00:00:04,000\r\n<font color="red">Overlap</font>\r\n3\r\n00:00:10,000 --> 00:00:11,000\r\n1999\r\n';
const cues = srt.parse(sample);
assert.deepStrictEqual(cues.map((c) => c.text), ['Hello there\nsecond line', 'Overlap', '1999']);

const track = srt.createTrack(cues);
assert.strictEqual(track.textAt(0.5), '');
assert.strictEqual(track.textAt(2.7), 'Hello there\nsecond line\nOverlap');
assert.strictEqual(track.textAt(5), '');
assert.strictEqual(track.textAt(10.5), '1999');
assert.strictEqual(track.textAt(1.5), 'Hello there\nsecond line'); // seek backwards

const vtt = 'WEBVTT\n\nNOTE comment\n\nid-1\n00:01.000 --> 00:02.000 align:start\n<v Ann>Hi &amp; bye\n';
assert.deepStrictEqual(srt.parse(vtt), [{ start: 1, end: 2, text: 'Hi & bye' }]);
assert.deepStrictEqual(srt.parse('not a subtitle'), []);
assert.strictEqual(srt.decode(new Uint8Array([0xfe]), 'windows-1254'), 'ş');

const csv = exporter.toCsv([{ word: '=x', meaning: 'şğı "a"', sentence: 'a,b', savedAt: 'd' }]);
assert.ok(csv.startsWith('\uFEFFword,meaning,sentence,savedAt\r\n'));
assert.ok(csv.includes('"\'=x","şğı ""a""","a,b","d"'));
console.log('All tests passed');
