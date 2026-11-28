import assert from 'node:assert/strict';
import {afterEach, test} from 'node:test';
import React from 'react';
import {Text} from 'ink';
import {useSettled, useTween} from '../../src/kit/ui.js';
import {createFrameClock} from '../../src/kit/frame-clock.js';
import {setMotionPref} from '../../src/kit/motion.js';
import {mountHarness} from '../testkit.js';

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

function Probe({target, clock}: {target: number; clock: Clock}) {
	const shown = useTween(target, 300, clock);
	const settled = useSettled(target, shown === target);
	return <Text>{`v${shown.toFixed(3)} s${settled}`}</Text>;
}

type Clock = ReturnType<typeof createFrameClock>;

function mount(initial: number, clock: Clock) {
	let set: (n: number) => void = () => {};
	function Host() {
		const [target, setTarget] = React.useState(initial);
		set = setTarget;
		return <Probe target={target} clock={clock} />;
	}
	const h = mountHarness(<Host />);
	return {h, set: async (n: number) => (set(n), h.settle())};
}

const shownOf = (frame: string): number => Number(/v([\d.]+)/.exec(frame)![1]);

test('a mounted value does not subscribe', async () => {
	const {clock} = fake();
	const {h} = mount(0.5, clock);
	await h.settle();
	assert.equal(clock.size(), 0);
	assert.equal(shownOf(h.lastFrame()), 0.5);
	h.unmount();
});

test('a target change eases over 6 ticks and drops the subscription', async () => {
	const {clock, tick} = fake();
	const {h, set} = mount(0, clock);
	await h.settle();
	await set(1);
	assert.equal(clock.size(), 1);
	let last = shownOf(h.lastFrame());
	for (let i = 0; i < 5; i++) {
		tick();
		await h.settle();
		const v = shownOf(h.lastFrame());
		assert.ok(v > last && v < 1, `tick ${i}: ${v}`);
		last = v;
	}
	tick();
	await h.settle();
	assert.equal(shownOf(h.lastFrame()), 1);
	assert.equal(clock.size(), 0);
	h.unmount();
});

test('a retarget mid-way continues from the shown value', async () => {
	const {clock, tick} = fake();
	const {h, set} = mount(0, clock);
	await h.settle();
	await set(1);
	tick();
	tick();
	await h.settle();
	const shown = shownOf(h.lastFrame());
	await set(0);
	assert.ok(Math.abs(shownOf(h.lastFrame()) - shown) < 0.002);
	h.unmount();
});

test('reduced motion jumps at once without a subscriber', async () => {
	setMotionPref(true);
	const {clock} = fake();
	const {h, set} = mount(0, clock);
	await h.settle();
	await set(1);
	assert.equal(shownOf(h.lastFrame()), 1);
	assert.equal(clock.size(), 0);
	h.unmount();
});

test('useSettled keeps the old value until settled', async () => {
	const {clock, tick} = fake();
	const {h, set} = mount(0, clock);
	await h.settle();
	await set(1);
	assert.match(h.lastFrame(), /s0/);
	for (let i = 0; i < 6; i++) tick();
	await h.settle();
	assert.match(h.lastFrame(), /s1/);
	h.unmount();
});

function mountCounted(initial: number, clock: Clock) {
	const renders = {n: 0};
	let set: (n: number) => void = () => {};
	let bump: () => void = () => {};
	function Counted({target}: {target: number}) {
		renders.n++;
		const shown = useTween(target, 300, clock);
		return <Text>{`v${shown.toFixed(3)}`}</Text>;
	}
	function Host() {
		const [target, setTarget] = React.useState(initial);
		const [, setOther] = React.useState(0);
		set = setTarget;
		bump = () => setOther(n => n + 1);
		return <Counted target={target} />;
	}
	const h = mountHarness(<Host />);
	return {h, renders, set: async (n: number) => (set(n), h.settle()), bump: async () => (bump(), h.settle())};
}

test('a target that changes on every clock tick commits at most once per tick and settles', async () => {
	const {clock, tick} = fake();
	const renders = {n: 0};
	function Chasing() {
		renders.n++;
		const driver = React.useSyncExternalStore(clock.subscribe, () => Math.min(clock.tick(), 5));
		const shown = useTween(driver / 5, 300, clock);
		return <Text>{`v${shown.toFixed(3)}`}</Text>;
	}
	const h = mountHarness(<Chasing />);
	await h.settle();
	for (let i = 0; i < 5; i++) {
		const before = renders.n;
		tick();
		await h.settle();
		assert.ok(renders.n - before <= 1, `tick ${i}: ${renders.n - before} renders`);
	}
	for (let i = 0; i < 8; i++) {
		tick();
		await h.settle();
	}
	assert.equal(shownOf(h.lastFrame()), 1);
	assert.equal(clock.size(), 1, 'only the driver stays subscribed');
	h.unmount();
});

test('a parent re-render while settled does not subscribe', async () => {
	const {clock} = fake();
	const t = mountCounted(0.5, clock);
	await t.h.settle();
	await t.bump();
	await t.bump();
	assert.equal(clock.size(), 0);
	assert.equal(shownOf(t.h.lastFrame()), 0.5);
	t.h.unmount();
});

test('retargeting back to the start eases back without a snap and ends exactly there', async () => {
	const {clock, tick} = fake();
	const {h, set} = mount(0, clock);
	await h.settle();
	await set(1);
	tick();
	tick();
	await h.settle();
	const turn = shownOf(h.lastFrame());
	assert.ok(turn > 0 && turn < 1);
	await set(0);
	let last = shownOf(h.lastFrame());
	assert.ok(Math.abs(last - turn) < 0.002);
	for (let i = 0; i < 5; i++) {
		tick();
		await h.settle();
		const v = shownOf(h.lastFrame());
		assert.ok(v < last && v > 0, `tick ${i}: ${v}`);
		last = v;
	}
	tick();
	await h.settle();
	assert.equal(shownOf(h.lastFrame()), 0);
	assert.equal(clock.size(), 0);
	h.unmount();
});

test('a re-render with the same target mid-tween keeps moving and does not restart', async () => {
	const {clock, tick} = fake();
	const t = mountCounted(0, clock);
	await t.h.settle();
	await t.set(1);
	tick();
	tick();
	await t.h.settle();
	const mid = shownOf(t.h.lastFrame());
	await t.set(1);
	await t.bump();
	assert.equal(shownOf(t.h.lastFrame()), mid);
	let last = mid;
	for (let i = 0; i < 3; i++) {
		tick();
		await t.h.settle();
		const v = shownOf(t.h.lastFrame());
		assert.ok(v > last, `tick ${i}: ${v}`);
		last = v;
	}
	tick();
	await t.h.settle();
	assert.equal(shownOf(t.h.lastFrame()), 1, 'still 6 ticks in total');
	assert.equal(clock.size(), 0);
	t.h.unmount();
});

test('reduced motion switched on mid-tween shows the target and releases the subscriber', async () => {
	const {clock, tick} = fake();
	const t = mountCounted(0, clock);
	await t.h.settle();
	await t.set(1);
	tick();
	await t.h.settle();
	assert.equal(clock.size(), 1);
	setMotionPref(true);
	await t.h.settle(50);
	await t.bump();
	assert.equal(shownOf(t.h.lastFrame()), 1);
	assert.equal(clock.size(), 0);
	t.h.unmount();
});
