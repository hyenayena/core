import assert from 'node:assert/strict';
import {test} from 'node:test';
import {registerBuiltinSections} from '../../src/gallery/sections.js';
import {stringCells} from '../../src/hints/width.js';
import {loadGallery, renderGallery} from '../../src/kit/gallery.js';
import {stripStyles} from '../../src/transcript/wrap.js';

for (const columns of [50, 100, 160]) {
	for (const ascii of [false, true]) {
		test(`theme, glyphs, console and scroll fit ${columns - 1} cells at ${columns} columns (ascii ${ascii})`, async () => {
			registerBuiltinSections();
			const loaded = await loadGallery(['theme', 'glyphs', 'console', 'scroll']);
			const errors: string[] = [];
			const rows = renderGallery(loaded, {width: columns - 1, rows: 24, depth: 'none', ascii}, name => errors.push(name));
			assert.deepEqual(errors, []);
			for (const row of rows) assert.ok(stringCells(stripStyles(row)) <= columns - 1, stripStyles(row));
		});
	}
}

test('the console section shows the side panel easing, one row per tick', async () => {
	registerBuiltinSections();
	const loaded = await loadGallery(['console']);
	const rows = renderGallery(loaded, {width: 99, rows: 24, depth: 'none', ascii: false}, () => {}).map(stripStyles);
	const at = rows.findIndex(row => row.includes('side panel opening, one frame per 50 ms tick'));
	assert.ok(at >= 0);
	assert.match(rows[at + 1]!, /t=50ms\s+chat 66 · gap \d+ · console \d+ of 34/);
	assert.ok(rows.some(row => row.includes('side panel closing')));
	assert.ok(rows.slice(at).every(row => row.replace(/[│\s]/g, '') !== '' || row === ''));
});

test('the scroll section shows the rows per event, eased windows and both hint forms', async () => {
	registerBuiltinSections();
	const loaded = await loadGallery(['scroll']);
	const rows = renderGallery(loaded, {width: 99, rows: 24, depth: 'none', ascii: false}, () => {}).map(stripStyles);
	assert.ok(rows.some(row => /^one notch · 1$/.test(row.trim())));
	assert.ok(rows.some(row => /^fast spin of 10 events · 1 1 2 2 3 3 4 4 5 5$/.test(row.trim())));
	assert.ok(rows.some(row => /^t=0ms\s+\+\d+ rows · view rows \d+-\d+ of 120$/.test(row.trim())));
	assert.ok(rows.some(row => row.trim() === '↓ 30 rows below · click or End'));
	assert.ok(rows.some(row => row.trim() === '↓ 12 new rows · click or End'));
});
