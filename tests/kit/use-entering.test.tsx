import assert from 'node:assert/strict';
import {afterEach, test} from 'node:test';
import React from 'react';
import {Text} from 'ink';
import {useEntering, useEnteringKeys} from '../../src/kit/ui.js';
import {createFrameClock} from '../../src/kit/frame-clock.js';
import {setMotionPref} from '../../src/kit/motion.js';
import {resetColorDepthCacheForTests, setColorsEnabled} from '../../src/kit/theme.js';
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

type Clock = ReturnType<typeof createFrameClock>;

function mountKeys(initial: string[], clock: Clock) {
	let set: (keys: string[]) => void = () => {};
	function Probe({keys}: {keys: string[]}) {
		const map = useEnteringKeys(keys, 2, clock);
		return <Text>{keys.map(k => `${k}=${map.get(k) ?? '-'}`).join(' ')}</Text>;
	}
	function Host() {
		const [keys, setKeys] = React.useState(initial);
		set = setKeys;
		return <Probe keys={keys} />;
	}
	const h = mountHarness(<Host />);
	return {h, set: async (keys: string[]) => (set(keys), h.settle())};
}

function mountOne(initial: string | undefined, clock: Clock) {
	let set: (key: string | undefined) => void = () => {};
	function Probe({id}: {id: string | undefined}) {
		return <Text>{`step=${useEntering(id, 2, clock) ?? '-'}`}</Text>;
	}
	function Host() {
		const [key, setKey] = React.useState(initial);
		set = setKey;
		return <Probe id={key} />;
	}
	const h = mountHarness(<Host />);
	return {h, set: async (key: string | undefined) => (set(key), h.settle())};
}

test('a mounted key is at step 0 with one subscriber, then settles after two ticks', async () => {
	const {clock, tick} = fake();
	const {h} = mountKeys(['a'], clock);
	await h.settle();
	assert.match(h.lastFrame(), /a=0/);
	assert.equal(clock.size(), 1);
	tick();
	await h.settle();
	assert.match(h.lastFrame(), /a=1/);
	tick();
	await h.settle();
	assert.match(h.lastFrame(), /a=-/);
	assert.equal(clock.size(), 0);
	h.unmount();
});

test('a key change restarts the step', async () => {
	const {clock, tick} = fake();
	const {h, set} = mountOne('x', clock);
	await h.settle();
	tick();
	tick();
	await h.settle();
	assert.match(h.lastFrame(), /step=-/);
	await set('y');
	assert.match(h.lastFrame(), /step=0/);
	assert.equal(clock.size(), 1);
	await set(undefined);
	assert.match(h.lastFrame(), /step=-/);
	h.unmount();
});

test('a second key enters while the first is settled', async () => {
	const {clock, tick} = fake();
	const {h, set} = mountKeys(['a'], clock);
	await h.settle();
	tick();
	tick();
	await h.settle();
	await set(['a', 'b']);
	assert.match(h.lastFrame(), /a=- b=0/);
	assert.equal(clock.size(), 1);
	tick();
	await h.settle();
	assert.match(h.lastFrame(), /a=- b=1/);
	h.unmount();
});

test('a removed key is pruned and enters again when it returns', async () => {
	const {clock, tick} = fake();
	const {h, set} = mountKeys(['a', 'b'], clock);
	await h.settle();
	tick();
	tick();
	await h.settle();
	await set(['b']);
	await set(['a', 'b']);
	assert.match(h.lastFrame(), /a=0 b=-/);
	h.unmount();
});

test('reduced motion shows no step and subscribes nothing', async () => {
	setMotionPref(true);
	const {clock} = fake();
	const {h, set} = mountKeys(['a'], clock);
	await h.settle();
	assert.match(h.lastFrame(), /a=-/);
	assert.equal(clock.size(), 0);
	await set(['a', 'b']);
	assert.match(h.lastFrame(), /b=-/);
	assert.equal(clock.size(), 0);
	h.unmount();
});

test('the none colour depth shows no step and subscribes nothing', async () => {
	setColorsEnabled(false);
	try {
		const {clock} = fake();
		const {h} = mountKeys(['a'], clock);
		await h.settle();
		assert.match(h.lastFrame(), /a=-/);
		assert.equal(clock.size(), 0);
		h.unmount();
	} finally {
		resetColorDepthCacheForTests();
	}
});
