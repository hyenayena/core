import assert from 'node:assert/strict';
import {afterEach, test} from 'node:test';
import {EASED_SIZE_MS, createEasedSize, easedSizeSteps} from '../../src/kit/eased-size.js';
import {createFrameClock} from '../../src/kit/frame-clock.js';
import {setMotionPref} from '../../src/kit/motion.js';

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

test('the steps are monotone, end at the target and change at most 4 times', () => {
	for (const [from, to] of [
		[1, 10],
		[10, 1],
		[0, 7],
		[3, 3],
		[0, 34],
		[34, 0],
	] as const) {
		const steps = easedSizeSteps(from, to);
		if (from === to) {
			assert.deepEqual(steps, []);
			continue;
		}
		assert.equal(steps.at(-1), to);
		assert.ok(steps.length <= EASED_SIZE_MS / 50);
		let last: number = from;
		for (const s of steps) {
			assert.ok(to > from ? s >= last && s <= to : s <= last && s >= to, `${from}->${to}: ${steps.join(',')}`);
			last = s;
		}
		assert.ok(new Set(steps).size <= 4);
	}
});

test('invalid sizes count as 0 and no duration jumps at once', () => {
	assert.deepEqual(easedSizeSteps(Number.NaN, -3), []);
	assert.deepEqual(easedSizeSteps(0, 5, 0), [5]);
	assert.equal(easedSizeSteps(0, 5.9).at(-1), 5);
});

test('the first set snaps and the same target does nothing', () => {
	const {clock} = fake();
	const size = createEasedSize(0, {clock});
	size.set(8);
	assert.equal(size.shown(), 8);
	assert.equal(size.moving(), false);
	size.set(8);
	assert.equal(clock.size(), 0);
});

test('a new target eases over 4 ticks and drops the subscription', () => {
	const {clock, tick} = fake();
	const size = createEasedSize(0, {clock});
	size.set(10, 'a');
	size.set(0, 'a');
	assert.equal(size.shown(), 10);
	assert.equal(size.moving(), true);
	assert.equal(size.ceiling(), 10);
	assert.equal(clock.size(), 1);
	const seen: number[] = [];
	for (let i = 0; i < 4; i++) {
		tick();
		seen.push(size.shown());
	}
	assert.deepEqual(seen, easedSizeSteps(10, 0));
	assert.equal(size.moving(), false);
	assert.equal(size.ceiling(), 0);
	assert.equal(clock.size(), 0);
});

test('set never notifies and the clock notifies only on a change', () => {
	const {clock, tick} = fake();
	const size = createEasedSize(0, {clock});
	let calls = 0;
	size.subscribe(() => calls++);
	size.set(4, 'k');
	size.set(0, 'k');
	assert.equal(calls, 0);
	for (let i = 0; i < 4; i++) tick();
	assert.ok(calls >= 1 && calls <= 4, String(calls));
});

test('a different key snaps', () => {
	const {clock} = fake();
	const size = createEasedSize(0, {clock});
	size.set(10, 'a');
	size.set(0, 'b');
	assert.equal(size.shown(), 0);
	assert.equal(size.moving(), false);
});

test('a retarget mid-way continues from the shown value', () => {
	const {clock, tick} = fake();
	const size = createEasedSize(0, {clock});
	size.set(10, 'a');
	size.set(0, 'a');
	tick();
	const shown = size.shown();
	size.set(10, 'a');
	assert.equal(size.shown(), shown);
	assert.equal(size.ceiling(), 10);
	for (let i = 0; i < 4; i++) tick();
	assert.equal(size.shown(), 10);
});

test('finish snaps to the target, notifies once and unsubscribes', () => {
	const {clock} = fake();
	const size = createEasedSize(0, {clock});
	let calls = 0;
	size.subscribe(() => calls++);
	size.set(10, 'a');
	size.set(0, 'a');
	size.finish();
	assert.equal(size.shown(), 0);
	assert.equal(calls, 1);
	assert.equal(clock.size(), 0);
	size.finish();
	assert.equal(calls, 1);
});

test('reduced motion snaps, also when switched mid-way', () => {
	const {clock, tick} = fake();
	const size = createEasedSize(0, {clock});
	size.set(10, 'a');
	setMotionPref(true);
	size.set(0, 'a');
	assert.equal(size.shown(), 0);
	assert.equal(clock.size(), 0);
	setMotionPref(false);
	size.set(10, 'a');
	assert.equal(size.moving(), true);
	setMotionPref(true);
	tick();
	assert.equal(size.shown(), 10);
	assert.equal(size.moving(), false);
	assert.equal(clock.size(), 0);
});
