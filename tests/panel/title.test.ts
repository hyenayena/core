import assert from 'node:assert/strict';
import {test} from 'node:test';
import {panelTitleRow} from '../../src/panel/title.js';
import {stripStyles, styledCells} from '../../src/kit/text.js';
import {toneSgr} from '../../src/kit/theme.js';

const plain = (o: Parameters<typeof panelTitleRow>[0]) => stripStyles(panelTitleRow({depth: 'none', ...o}));

test('the title is only the word Console, without key hints', () => {
	assert.equal(plain({focused: true, split: true, width: 80}), 'Console');
	assert.equal(plain({focused: false, split: false, folds: 'unfold', width: 80}), 'Console');
});

test('narrow widths cut the title', () => {
	const o = {focused: true, split: true, folds: 'unfold' as const};
	assert.equal(plain({...o, width: 9}), 'Console');
	assert.equal(plain({...o, width: 4}), 'Cons');
	for (let width = 1; width < 60; width++) assert.ok(styledCells(panelTitleRow({...o, width, depth: 'truecolor'})) <= width, String(width));
});

test('Console is bold in the focus tone when focused and in the frame tone otherwise', () => {
	const focused = panelTitleRow({focused: true, split: false, width: 40, depth: 'truecolor'});
	const idle = panelTitleRow({focused: false, split: false, width: 40, depth: 'truecolor'});
	assert.ok(focused.includes(toneSgr('focus', 'truecolor')));
	assert.ok(idle.includes(toneSgr('frame', 'truecolor')));
	assert.equal(idle.includes(toneSgr('focus', 'truecolor')), false);
	assert.ok(idle.includes('\x1b[1m'));
});
