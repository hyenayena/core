import assert from 'node:assert/strict';
import {test} from 'node:test';
import React from 'react';
import {Text} from 'ink';
import {useEasedSize} from '../../src/kit/ui.js';
import {createEasedSize} from '../../src/kit/eased-size.js';
import {createFrameClock} from '../../src/kit/frame-clock.js';
import {mountHarness} from '../testkit.js';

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

test('the hook follows the store and reads undefined without one', async () => {
	const {clock, tick} = fake();
	const size = createEasedSize(0, {clock});
	size.set(0, 'a');
	function Probe({store}: {store: ReturnType<typeof createEasedSize> | undefined}) {
		return <Text>{`n${useEasedSize(store)}`}</Text>;
	}
	const h = mountHarness(<Probe store={size} />);
	await h.settle();
	assert.match(h.lastFrame(), /n0/);
	size.set(10, 'a');
	size.set(0, 'a');
	size.set(8, 'a');
	tick();
	await h.settle();
	const mid = Number(/n(\d+)/.exec(h.lastFrame())![1]);
	assert.ok(mid > 0 && mid <= 8, String(mid));
	for (let i = 0; i < 4; i++) tick();
	await h.settle();
	assert.match(h.lastFrame(), /n8/);
	assert.equal(clock.size(), 0);
	h.unmount();
	const g = mountHarness(<Probe store={undefined} />);
	await g.settle();
	assert.match(g.lastFrame(), /nundefined/);
	g.unmount();
});
