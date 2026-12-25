import test from 'node:test';
import assert from 'node:assert/strict';
import {stringCells} from '../../src/hints/width.js';
import {createScreen, screenText, steadyGlyphs} from '../../src/view/screen.js';

const ESC = String.fromCharCode(27);

test('an emoji of several characters goes out as its first one, as wide as it was counted', () => {
	assert.equal(steadyGlyphs('a ⚠️ b'), 'a ⚠  b');
	assert.equal(steadyGlyphs('👨‍👩‍👧|'), '👨|');
	assert.equal(steadyGlyphs('👍🏽|'), '👍|');
	assert.equal(steadyGlyphs('❤️‍🔥|'), '❤ |');
	assert.equal(steadyGlyphs('1️⃣ x'), '1  x');
	for (const s of ['⚠️', '👨‍👩‍👧', '👍🏽', '1️⃣', '🏳️‍🌈', 'текст ✔️ 日本 🇺🇦']) assert.equal(stringCells(steadyGlyphs(s)), stringCells(s), s);
});

test('other text and its colours stay as they are', () => {
	for (const s of ['', 'plain', `${ESC}[31m● звіт й 🇺🇦 日本 🎉${ESC}[0m`, 'и\u0306 e\u0301']) assert.equal(steadyGlyphs(s), s);
	assert.equal(steadyGlyphs(`${ESC}[1m⚠️${ESC}[0m`), `${ESC}[1m⚠ ${ESC}[0m`);
});

test('the full screen runs without line wrap, and the terminal gets it back on leaving', () => {
	assert.equal(screenText(`${ESC}[?1049h`), `${ESC}[?1049h${ESC}[?7l`);
	assert.equal(screenText(`${ESC}[?1049l`), `${ESC}[?7h${ESC}[?1049l`);
});

test('createScreen passes everything but the text through', () => {
	const seen: unknown[] = [];
	const out = {
		columns: 80,
		isTTY: true,
		write(...args: unknown[]) {
			assert.equal(this, out);
			seen.push(args);
			return true;
		},
	};
	const screen = createScreen(out as unknown as NodeJS.WriteStream);
	const done = () => {};
	assert.equal(screen.write('⚠️', done), true);
	assert.deepEqual(seen, [['⚠ ', done]]);
	out.columns = 100;
	assert.equal(screen.columns, 100);
	assert.equal('isTTY' in screen, true);
});
