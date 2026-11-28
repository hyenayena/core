import assert from 'node:assert/strict';
import {afterEach, test} from 'node:test';
import {createFrameClock} from '../../src/kit/frame-clock.js';
import {setMotionPref} from '../../src/kit/motion.js';
import {SCROLL_EASE_MS, WHEEL_MAX_ROWS, createScrollEase, createWheelAccel, scrollEaseSteps, wheelBurstRows} from '../../src/kit/scroll-ease.js';

afterEach(() => setMotionPref(false));

function fake() {
	let fire: (() => void) | undefined;
	const clock = createFrameClock({
		timers: {
			setInterval: (fn: () => void) => ((fire = fn), 1 as never),
			clearInterval: () => {
				fire = undefined;
			},
		},
	});
	return {clock, tick: () => fire?.()};
}

function wheel(reduced = false) {
	let at = 0;
	const accel = createWheelAccel({now: () => at, reduced: () => reduced});
	return {accel, wait: (ms: number) => (at += ms)};
}

test('one notch moves one row and a burst ramps up to the cap', () => {
	const w = wheel();
	assert.equal(w.accel.rows(1, 'main'), 1);
	w.wait(30);
	const rows = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1].map(() => {
		w.wait(30);
		return w.accel.rows(1, 'main');
	});
	assert.deepEqual(rows.slice(0, 4), [1, 2, 2, 3]);
	assert.equal(rows.at(-1), WHEEL_MAX_ROWS);
	assert.ok(rows.every((n, i) => i === 0 || n >= rows[i - 1]!));
	assert.equal(wheelBurstRows(1000), WHEEL_MAX_ROWS);
	assert.deepEqual([0, 1, 2, 3, 4].map(n => wheelBurstRows(n)), [1, 1, 2, 2, 3]);
});

test('a direction change, another key or a gap starts a new burst', () => {
	const w = wheel();
	for (let i = 0; i < 6; i++) {
		w.accel.rows(1, 'main');
		w.wait(30);
	}
	assert.ok(w.accel.rows(1, 'main') > 1);
	assert.equal(w.accel.rows(-1, 'main'), 1);
	for (let i = 0; i < 6; i++) w.accel.rows(-1, 'main');
	assert.equal(w.accel.rows(-1, 'panel'), 1);
	for (let i = 0; i < 6; i++) w.accel.rows(-1, 'panel');
	w.wait(500);
	assert.equal(w.accel.rows(-1, 'panel'), 1);
	for (let i = 0; i < 6; i++) w.accel.rows(-1, 'panel');
	w.accel.reset();
	assert.equal(w.accel.rows(-1, 'panel'), 1);
});

test('reduced motion always moves one row', () => {
	const w = wheel(true);
	for (let i = 0; i < 8; i++) assert.equal(w.accel.rows(1, 'main'), 1);
});

test('the first step lands at once and the whole distance within 3 ticks', () => {
	const f = fake();
	const got: Array<[number, boolean]> = [];
	const store = createScrollEase((rows, last) => (got.push([rows, last]), true), {clock: f.clock});
	store.by(10);
	assert.equal(got.length, 1);
	assert.ok(got[0]![0] > 0 && got[0]![0] < 10);
	assert.equal(f.clock.size(), 1);
	assert.ok(store.moving());
	f.tick();
	f.tick();
	assert.equal(got.reduce((n, [r]) => n + r, 0), 10);
	assert.equal(got.at(-1)![1], true);
	assert.ok(got.length <= SCROLL_EASE_MS / 50 + 1);
	assert.equal(store.moving(), false);
	assert.equal(f.clock.size(), 0);
	assert.ok(got.slice(0, -1).every(([, last]) => !last));
});

test('a single row lands at once without subscribing', () => {
	const f = fake();
	const got: number[] = [];
	const store = createScrollEase(rows => (got.push(rows), true), {clock: f.clock});
	store.by(-1);
	assert.deepEqual(got, [-1]);
	assert.equal(f.clock.size(), 0);
	assert.equal(store.moving(), false);
});

test('a retarget adds to the target and never steps backwards', () => {
	const f = fake();
	const got: number[] = [];
	const store = createScrollEase(rows => (got.push(rows), true), {clock: f.clock});
	store.by(12);
	f.tick();
	store.by(6);
	store.by(6);
	for (let i = 0; i < 5; i++) f.tick();
	assert.ok(got.every(n => n >= 0), got.join(','));
	assert.equal(got.reduce((n, r) => n + r, 0), 24);
	assert.equal(f.clock.size(), 0);
});

test('the opposite direction while moving never steps against the remaining distance', () => {
	const f = fake();
	const got: number[] = [];
	const store = createScrollEase(rows => (got.push(rows), true), {clock: f.clock});
	store.by(10);
	const first = got[0]!;
	store.by(-(10 - first + 4));
	assert.equal(store.remaining(), -4);
	for (let i = 0; i < 5; i++) f.tick();
	assert.ok(got.slice(1).every(n => n <= 0), got.join(','));
	assert.equal(got.reduce((n, r) => n + r, 0), first - 4);
});

test('an edge drops the rest and unsubscribes', () => {
	const f = fake();
	let calls = 0;
	const store = createScrollEase(() => ++calls < 2, {clock: f.clock});
	store.by(20);
	assert.equal(calls, 1);
	f.tick();
	assert.equal(calls, 2);
	assert.equal(store.moving(), false);
	assert.equal(f.clock.size(), 0);
	f.tick();
	assert.equal(calls, 2);
});

test('finish applies the rest at once and cancel drops it', () => {
	const f = fake();
	const got: Array<[number, boolean]> = [];
	const store = createScrollEase((rows, last) => (got.push([rows, last]), true), {clock: f.clock});
	store.by(15);
	const first = got[0]![0];
	store.finish();
	assert.deepEqual(got[1], [15 - first, true]);
	assert.equal(f.clock.size(), 0);
	store.finish();
	assert.equal(got.length, 2);
	store.by(15);
	store.cancel();
	assert.equal(got.length, 3);
	assert.equal(store.moving(), false);
	assert.equal(f.clock.size(), 0);
	f.tick();
	assert.equal(got.length, 3);
});

test('reduced motion and a zero duration apply everything in one call', () => {
	const f = fake();
	const got: Array<[number, boolean]> = [];
	setMotionPref(true);
	createScrollEase((rows, last) => (got.push([rows, last]), true), {clock: f.clock}).by(9);
	assert.deepEqual(got, [[9, true]]);
	setMotionPref(false);
	createScrollEase((rows, last) => (got.push([rows, last]), true), {clock: f.clock, durationMs: 0}).by(-7);
	assert.deepEqual(got.at(-1), [-7, true]);
	assert.equal(f.clock.size(), 0);
});

test('scrollEaseSteps gives rows per tick that sum to the distance', () => {
	for (const rows of [5, 20, -9]) {
		const steps = scrollEaseSteps(rows);
		assert.equal(steps.reduce((a, b) => a + b, 0), rows);
		assert.ok(steps.length <= SCROLL_EASE_MS / 50 + 1);
		assert.ok(steps.every(s => (rows > 0 ? s >= 0 : s <= 0)));
	}
	assert.deepEqual(scrollEaseSteps(0), []);
	assert.deepEqual(scrollEaseSteps(7, 0), [7]);
});

test('alternating directions never accelerate, however fast', () => {
	const w = wheel();
	for (let i = 0; i < 20; i++) {
		assert.equal(w.accel.rows(i % 2 === 0 ? 1 : -1, 'main'), 1);
		w.wait(10);
	}
});

test('a burst that moves between the main and the panel area restarts at one row each time', () => {
	const w = wheel();
	for (let i = 0; i < 8; i++) w.accel.rows(1, 'main');
	assert.ok(w.accel.rows(1, 'main') > 1);
	for (let i = 0; i < 6; i++) {
		assert.equal(w.accel.rows(1, i % 2 === 0 ? 'panel' : 'main'), 1);
		w.wait(10);
	}
});

test('the boundary of a burst is inclusive and one tick later starts over', () => {
	const w = wheel();
	for (let i = 0; i < 6; i++) w.accel.rows(1, 'main');
	w.wait(80);
	assert.ok(w.accel.rows(1, 'main') > 1);
	w.wait(81);
	assert.equal(w.accel.rows(1, 'main'), 1);
});

test('reduced motion switched on mid-burst gives one row and a burst resumed after it is not carried over', () => {
	let at = 0;
	let reduced = false;
	const accel = createWheelAccel({now: () => at, reduced: () => reduced});
	for (let i = 0; i < 8; i++) {
		accel.rows(1, 'main');
		at += 10;
	}
	assert.ok(accel.rows(1, 'main') > 1);
	reduced = true;
	for (let i = 0; i < 5; i++) {
		at += 10;
		assert.equal(accel.rows(1, 'main'), 1);
	}
	reduced = false;
	at += 200;
	assert.equal(accel.rows(1, 'main'), 1, 'a gap after the reduced stretch starts a new burst');
});
