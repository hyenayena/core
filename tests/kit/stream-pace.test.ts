import assert from 'node:assert/strict';
import {test} from 'node:test';
import {FRAME_MS, STREAM_PACE, newPace, paceArrive, paceFlush, pacePending, paceStep, safeCut} from '../../src/kit/text.js';

const WORDS = 'the quick brown fox jumps over the lazy dog and keeps running far away ';

function feed(total: number): string {
	let out = '';
	while (out.length < total) out += WORDS;
	return out.slice(0, total);
}

test('steady input: shown grows every tick and the lag stays near the catch-up time', () => {
	const s = newPace();
	const source = feed(20000);
	let len = 0;
	let prev = 0;
	const steps: number[] = [];
	let maxLag = 0;
	const lens: Array<{t: number; len: number}> = [];
	for (let t = 0; t <= 4000; t += FRAME_MS) {
		len = Math.min(source.length, len + 10);
		if (len !== lens.at(-1)?.len) lens.push({t, len});
		paceArrive(s, len, t);
		const shown = paceStep(s, source.slice(0, len), t);
		if (t >= 500) {
			assert.ok(shown > prev, `tick ${t} did not grow`);
			steps.push(shown - prev);
		}
		const reached = lens.find(l => l.len > shown);
		if (reached) maxLag = Math.max(maxLag, t - reached.t);
		prev = shown;
	}
	const average = steps.reduce((a, b) => a + b, 0) / steps.length;
	assert.ok(Math.max(...steps) <= average * 2 + 25, `max ${Math.max(...steps)} average ${average}`);
	assert.ok(maxLag <= STREAM_PACE.lagMs + FRAME_MS);
});

test('bursts: ticks between bursts keep making progress', () => {
	const s = newPace();
	const source = feed(6000);
	let len = 0;
	let prev = 0;
	for (let t = 0; t < 5000; t += FRAME_MS) {
		if (t % 500 === 0) len = Math.min(source.length, len + 300);
		paceArrive(s, len, t);
		const shown = paceStep(s, source.slice(0, len), t);
		if (t % 500 !== 0 && pacePending(s, len) && len - prev > 20) assert.ok(shown > prev, `tick ${t} stalled`);
		prev = shown;
	}
});

test('one huge delta: a fraction at once, everything by lagMs + a frame', () => {
	const s = newPace();
	const text = feed(100_000);
	paceArrive(s, text.length, 0);
	const first = paceStep(s, text, 0);
	assert.ok(first > 0 && first < text.length / 10);
	let shown = first;
	let t = 0;
	while (shown < text.length && t <= STREAM_PACE.lagMs + 2 * FRAME_MS) {
		t += FRAME_MS;
		shown = paceStep(s, text, t);
	}
	assert.equal(shown, text.length);
	assert.ok(t <= STREAM_PACE.lagMs + FRAME_MS);
});

test('every arrival is shown within lagMs plus a frame', () => {
	const s = newPace();
	const text = `${feed(3000)}tail-without-space`;
	const arrivals: Array<{end: number; at: number}> = [];
	let len = 0;
	for (let t = 0; t <= 6000; t += FRAME_MS) {
		if (t < 2000 && t % 150 === 0) {
			len = Math.min(text.length, len + 137);
			arrivals.push({end: len, at: t});
		}
		if (t === 2000) {
			len = text.length;
			arrivals.push({end: len, at: t});
		}
		paceArrive(s, len, t);
		const shown = paceStep(s, text.slice(0, len), t);
		for (const a of arrivals) if (t - a.at > STREAM_PACE.lagMs + FRAME_MS) assert.ok(shown >= a.end, `arrival ${a.end}@${a.at} late at ${t}`);
	}
});

test('paceFlush shows everything and leaves nothing pending', () => {
	const s = newPace();
	paceArrive(s, 500, 0);
	paceStep(s, feed(500), 0);
	assert.equal(paceFlush(s, 500), 500);
	assert.equal(s.shown, 500);
	assert.equal(pacePending(s, 500), false);
});

test('a shorter text resets the state', () => {
	const s = newPace();
	paceArrive(s, 400, 0);
	paceStep(s, feed(400), 400);
	paceArrive(s, 100, 500);
	assert.equal(s.shown, 0);
	assert.equal(paceStep(s, feed(100), 500) <= 100, true);
});

test('pacePending is false once all is shown', () => {
	const s = newPace();
	const text = 'one two three ';
	paceArrive(s, text.length, 0);
	let t = 0;
	while (pacePending(s, text.length) && t < 5000) paceStep(s, text, (t += FRAME_MS));
	assert.equal(pacePending(s, text.length), false);
	assert.equal(s.shown, text.length);
});

test('cuts are whole words and the partial last word waits', () => {
	const s = newPace();
	const text = 'alpha beta gamma delt';
	paceArrive(s, text.length, 0);
	let t = 0;
	const cuts = new Set<number>();
	while (t < 700) cuts.add(paceStep(s, text, (t += FRAME_MS)));
	for (const c of cuts) assert.ok(c === 0 || text[c - 1] === ' ', `cut ${c} inside a word`);
	assert.equal(s.shown, 'alpha beta gamma '.length);
});

test('a word longer than the limit is split by grapheme', () => {
	const s = newPace();
	const word = 'x'.repeat(100);
	const text = `${word} end`;
	paceArrive(s, text.length, 0);
	const first = paceStep(s, text, 0);
	assert.ok(first >= 1 && first < 100, `first ${first}`);
	paceStep(s, text, FRAME_MS);
	assert.ok(s.shown > first);
});

test('safeCut keeps out of emoji sequences, marks, surrogate pairs and escapes', () => {
	const family = '\u{1f468}‍\u{1f469}‍\u{1f467}';
	const text = `a${family}b é \u{1f600}x \u001b[31;1mred\u001b[0m \u001b]8;;http://x y\u0007link\u001b]8;;\u0007 \u009b31mz`;
	for (let at = 0; at <= text.length; at++) {
		for (const dir of ['back', 'forward'] as const) {
			const cut = safeCut(text, at, dir);
			assert.ok(dir === 'back' ? cut <= at : cut >= at);
			const head = text.slice(0, cut);
			assert.ok(!/\u001b(\[[0-9;]*)?$/.test(head), `escape cut at ${cut}`);
			assert.ok(!/\u001b\][^\u0007]*$/.test(head) || head.endsWith('\u0007') || !head.includes('\u001b]'), `osc cut at ${cut}`);
			assert.ok(!(cut > 0 && cut < text.length && /[\ud800-\udbff]$/.test(head)), `pair cut at ${cut}`);
			assert.ok(!head.endsWith('‍') && !text.slice(cut).startsWith('́'), `cluster cut at ${cut}`);
			assert.ok(!head.endsWith('\u009b') && !/\u009b[0-9;]*$/.test(head), `C1 cut at ${cut}`);
		}
	}
});

test('safeCut does not scan the whole buffer', () => {
	const text = `${'word '.repeat(400_000)}`;
	const started = process.hrtime.bigint();
	for (let i = 0; i < 200; i++) safeCut(text, 1_000_000 + i, 'back');
	assert.ok(Number(process.hrtime.bigint() - started) / 1e6 < 500);
});

test('hold is respected and ignored when the cut is forced', () => {
	const text = feed(600);
	const s = newPace();
	paceArrive(s, text.length, 0);
	const hold = (_text: string, shown: number): number => shown;
	let t = 0;
	while (t < STREAM_PACE.lagMs - FRAME_MS) assert.equal(paceStep(s, text, (t += FRAME_MS), {hold}), 0);
	t += 2 * FRAME_MS;
	assert.equal(paceStep(s, text, t, {hold}), text.length);
});

test('hold may extend a cut but never below shown', () => {
	const text = feed(600);
	const s = newPace();
	paceArrive(s, text.length, 0);
	const first = paceStep(s, text, FRAME_MS, {hold: (_t, _s, cut) => cut + 3});
	assert.ok(first >= 3);
	const second = paceStep(s, text, 2 * FRAME_MS, {hold: () => 0});
	assert.equal(second, first);
});
