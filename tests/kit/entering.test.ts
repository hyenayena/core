import test from 'node:test';
import assert from 'node:assert/strict';
import {
	ENTERING_STEPS,
	HIGHLIGHT_STEPS,
	SGR_ATTR,
	SGR_RESET,
	fadeInkTone,
	fadeStyled,
	fadeTone,
	highlightTone,
	inkTone,
	paintSpanRow,
	paintTone,
	stripStyles,
	styledCells,
	toneSgr,
	withColorDepth,
	type ColorDepth,
	type SpanRow,
} from '../../src/kit/text.js';

const ESC = String.fromCharCode(27);
const sgr = (params: string) => `${ESC}[${params}m`;

test('the step counts are 2 and 3', () => {
	assert.equal(ENTERING_STEPS, 2);
	assert.equal(HIGHLIGHT_STEPS, 3);
});

test('fadeTone at truecolor mixes the muted fg toward the own colour', () => {
	assert.equal(fadeTone('ok', 0, 'truecolor'), sgr('38;2;143;158;133'));
	assert.equal(fadeTone('ok', 1, 'truecolor'), sgr('38;2;148;176;127'));
	assert.equal(fadeTone('muted', 0, 'truecolor'), toneSgr('muted', 'truecolor'));
	assert.equal(fadeTone(null, 0, 'truecolor'), toneSgr('muted', 'truecolor'));
	assert.equal(fadeTone(null, 1, 'truecolor'), toneSgr('muted', 'truecolor'));
	assert.equal(fadeTone('surface', 0, 'truecolor'), sgr('38;2;139;139;139;48;2;58;58;58'));
	assert.equal(fadeTone('focus', 0, 'truecolor').startsWith(`${ESC}[1;38;2;`), true);
});

test('fadeTone at 256 and 16 colours is muted at step 0 and the own tone at step 1', () => {
	for (const depth of ['256', '16'] as const) {
		assert.equal(fadeTone('ok', 0, depth), toneSgr('muted', depth));
		assert.equal(fadeTone(null, 0, depth), toneSgr('muted', depth));
		assert.equal(fadeTone('ok', 1, depth), toneSgr('ok', depth));
		assert.equal(fadeTone(null, 1, depth), '');
	}
});

test('an invalid or late step and the none depth give the own tone', () => {
	for (const step of [2, 3, -1, 0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
		assert.equal(fadeTone('ok', step, 'truecolor'), toneSgr('ok', 'truecolor'), String(step));
		assert.deepEqual(fadeInkTone('ok', step, 'truecolor'), inkTone('ok', 'truecolor'));
	}
	assert.equal(fadeTone('ok', undefined as never, 'truecolor'), toneSgr('ok', 'truecolor'));
	assert.equal(fadeTone('ok', 0, 'none'), toneSgr('ok', 'none'));
	assert.equal(fadeTone(null, 0, 'none'), '');
	assert.deepEqual(fadeInkTone('muted', 0, 'none'), inkTone('muted', 'none'));
	assert.deepEqual(fadeInkTone(null, 0, 'none'), {});
});

test('fadeInkTone mirrors fadeTone as Ink props', () => {
	assert.deepEqual(fadeInkTone('ok', 0, 'truecolor'), {color: '#8f9e85'});
	assert.deepEqual(fadeInkTone('ok', 1, 'truecolor'), {color: '#94b07f'});
	assert.deepEqual(fadeInkTone(null, 0, 'truecolor'), {color: '#8b8b8b'});
	assert.deepEqual(fadeInkTone('ok', 0, '256'), inkTone('muted', '256'));
	assert.deepEqual(fadeInkTone('ok', 1, '16'), inkTone('ok', '16'));
	assert.deepEqual(fadeInkTone('focus', 0, 'truecolor').bold, true);
});

test('highlightTone lifts toward white with bold, per depth', () => {
	assert.equal(highlightTone('ok', 0, 'truecolor'), sgr('1;38;2;204;225;188'));
	assert.equal(highlightTone('ok', 1, 'truecolor'), sgr('1;38;2;186;215;166'));
	assert.equal(highlightTone('ok', 2, 'truecolor'), sgr('1;38;2;169;205;143'));
	assert.equal(highlightTone('ok', 3, 'truecolor'), toneSgr('ok', 'truecolor'));
	assert.equal(highlightTone('ok', 1, '256'), sgr('1;38;5;114'));
	assert.equal(highlightTone('error', 2, '16'), sgr('1;31'));
	assert.equal(highlightTone('ok', 0, 'none'), toneSgr('ok', 'none'));
	assert.equal(highlightTone('ok', -1, 'truecolor'), toneSgr('ok', 'truecolor'));
});

const toneRow = (depth: ColorDepth, text: string, tone: Parameters<typeof toneSgr>[0]) => `${toneSgr(tone, depth)}${text}${SGR_RESET}`;

function rows(depth: ColorDepth): string[] {
	return [
		`${toneRow(depth, '⠋', 'running')} ${toneRow(depth, 'Read', 'accent')} ${toneRow(depth, 'src/a.ts', 'muted')}`,
		`plain ${toneRow(depth, 'ok', 'ok')} tail`,
		`${sgr('1')}bold${sgr('22')} ${sgr('38;5;12')}c256${sgr('39')} after${sgr('31')}red${sgr('')} ${sgr('1;0;32')}z${SGR_RESET}`,
		`${sgr('48;2;1;2;3')}bg only${sgr('49')} ${ESC}]8;;http://x${String.fromCharCode(7)}link${ESC}]8;;${String.fromCharCode(7)}`,
		'漢字 wide',
	];
}

test('fadeStyled keeps the text and the cells at every depth and step', () => {
	for (const depth of ['truecolor', '256', '16', 'none'] as const) {
		for (const row of rows(depth)) {
			for (const step of [0, 1, 2, -1, 0.5]) {
				const out = fadeStyled(row, step, depth);
				assert.equal(stripStyles(out), stripStyles(row), `${depth} ${step}`);
				assert.equal(styledCells(out), styledCells(row), `${depth} ${step}`);
			}
		}
	}
});

test('fadeStyled at truecolor mixes every fg and adds muted after a default fg', () => {
	const muted = sgr('38;2;139;139;139');
	const row = `${toneRow('truecolor', 'ok', 'ok')} tail`;
	const out = fadeStyled(row, 0, 'truecolor');
	assert.equal(out, `${muted}${sgr('38;2;143;158;133')}ok${sgr('0')}${muted} tail`);
	assert.equal(fadeStyled('plain', 1, 'truecolor'), `${muted}plain`);
	const bg = fadeStyled(`${sgr('48;2;1;2;3;38;2;152;195;121')}x`, 1, 'truecolor');
	assert.ok(bg.includes(sgr('48;2;1;2;3;38;2;148;176;127')));
});

test('fadeStyled at 256 and 16 paints the stripped row muted at step 0 and leaves step 1', () => {
	for (const depth of ['256', '16'] as const) {
		const row = rows(depth)[1]!;
		assert.equal(fadeStyled(row, 0, depth), paintTone(stripStyles(row), 'muted', depth));
		assert.equal(fadeStyled(row, 1, depth), row);
	}
});

test('fadeStyled leaves the row unchanged at none, for a late step and for empty text', () => {
	const row = rows('truecolor')[0]!;
	assert.equal(fadeStyled(row, 0, 'none'), row);
	assert.equal(fadeStyled(row, 2, 'truecolor'), row);
	assert.equal(fadeStyled(row, undefined, 'truecolor'), row);
	assert.equal(fadeStyled('', 0, 'truecolor'), '');
});

test('fadeStyled with no explicit depth follows the active depth', () => {
	withColorDepth('none', () => assert.equal(fadeStyled('x', 0), 'x'));
	withColorDepth('16', () => assert.equal(fadeStyled('x', 0), paintTone('x', 'muted', '16')));
});

test('paintSpanRow paints tones, fade, bold and inverse', () => {
	const row: SpanRow = [{text: 'a', tone: 'add', bold: true}, {text: 'b'}, {text: 'c', tone: 'info', inverse: true, fade: 0}];
	assert.equal(
		paintSpanRow(row, 'truecolor'),
		`${toneSgr('added', 'truecolor')}${SGR_ATTR.bold}a${SGR_RESET}b${fadeTone('accent', 0, 'truecolor')}${SGR_ATTR.inverse}c${SGR_RESET}`,
	);
	assert.equal(stripStyles(paintSpanRow(row, 'none')), 'abc');
	assert.equal(paintSpanRow([], '16'), '');
});
