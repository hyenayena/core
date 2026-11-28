import assert from 'node:assert/strict';
import {afterEach, test} from 'node:test';
import React from 'react';
import {Text} from 'ink';
import {useEnteringKeys} from '../../src/kit/ui.js';
import {createFrameClock} from '../../src/kit/frame-clock.js';
import {setMotionPref} from '../../src/kit/motion.js';
import {withColorDepth} from '../../src/kit/theme.js';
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
	return {clock, tick: () => fire?.(), running: () => fire !== undefined};
}

function mountKeys(initial: string[], clock: ReturnType<typeof createFrameClock>) {
	let set: (keys: string[]) => void = () => {};
	function Probe({keys}: {keys: string[]}) {
		const map = useEnteringKeys(keys, 2, clock);
		return <Text>{keys.map(k => `${k}=${map.get(k) ?? '-'}`).join(' ') || 'none'}</Text>;
	}
	function Host() {
		const [keys, setKeys] = React.useState(initial);
		set = setKeys;
		return <Probe keys={keys} />;
	}
	const h = mountHarness(<Host />);
	return {h, set: async (keys: string[]) => (set(keys), h.settle())};
}

test('a key that appears and disappears within one tick leaves no subscriber', () =>
	withColorDepth('truecolor', async () => {
		const {clock, running} = fake();
		const {h, set} = mountKeys([], clock);
		await h.settle();
		assert.equal(clock.size(), 0);
		await set(['a']);
		assert.equal(clock.size(), 1);
		await set([]);
		assert.equal(clock.size(), 0);
		assert.equal(running(), false);
		h.unmount();
	}));

test('keys that change on every render keep at most one subscriber and none once settled or unmounted', () =>
	withColorDepth('truecolor', async () => {
		const {clock, tick, running} = fake();
		const {h, set} = mountKeys(['k0'], clock);
		await h.settle();
		for (let i = 1; i <= 25; i++) {
			await set([`k${i}`, `k${i - 1}`]);
			assert.ok(clock.size() <= 1, `size ${clock.size()} at ${i}`);
		}
		assert.match(h.lastFrame(), /k25=0 k24=0|k25=0 k24=-/);
		tick();
		tick();
		await h.settle();
		assert.match(h.lastFrame(), /k25=- k24=-/);
		assert.equal(clock.size(), 0);
		assert.equal(running(), false);
		await set(['z']);
		assert.equal(clock.size(), 1);
		h.unmount();
		assert.equal(clock.size(), 0);
		assert.equal(running(), false);
	}));

test('reduced motion switched on mid-entering settles the next frame and releases the subscriber', () =>
	withColorDepth('truecolor', async () => {
		const {clock, running} = fake();
		const {h} = mountKeys(['a', 'b'], clock);
		await h.settle();
		assert.match(h.lastFrame(), /a=0 b=0/);
		assert.equal(clock.size(), 1);
		setMotionPref(true);
		await h.settle();
		assert.match(h.lastFrame(), /a=- b=-/);
		assert.equal(clock.size(), 0);
		assert.equal(running(), false);
		h.unmount();
	}));

test('the none depth never subscribes, for any key churn', () =>
	withColorDepth('none', async () => {
		const {clock, running} = fake();
		const {h, set} = mountKeys(['a'], clock);
		await h.settle();
		for (let i = 0; i < 10; i++) {
			await set([`n${i}`]);
			assert.equal(clock.size(), 0);
			assert.match(h.lastFrame(), /=-/);
		}
		assert.equal(running(), false);
		h.unmount();
	}));
