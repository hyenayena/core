import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
	FRAME_MS,
	PRESS_FLASH_MS,
	createFrameClock,
	createPressFlash,
	pressedRow,
	styledCells,
	withColorDepth,
	type ClockTimers,
} from '../../src/kit/text.js';

function fake() {
	const state = {now: 1000, fire: () => {}, active: 0};
	const timers: ClockTimers = {
		setInterval: fn => {
			state.active++;
			state.fire = fn;
			return {};
		},
		clearInterval: () => void state.active--,
	};
	const clock = createFrameClock({timers, now: () => state.now});
	const advance = (ms: number) => {
		state.now += ms;
		state.fire();
	};
	return {state, clock, advance};
}

test('the flash lasts two frames and then clears itself', () => {
	const f = fake();
	const press = createPressFlash({clock: f.clock, reduced: () => false});
	let notified = 0;
	press.subscribe(() => notified++);
	assert.equal(PRESS_FLASH_MS, 2 * FRAME_MS);
	press.flash('row:1');
	assert.equal(press.current(), 'row:1');
	f.advance(FRAME_MS);
	assert.equal(press.current(), 'row:1');
	f.advance(FRAME_MS);
	assert.equal(press.current(), undefined);
	assert.equal(notified, 2);
	assert.equal(f.state.active, 0, 'no task left');
});

test('a second flash restarts the time', () => {
	const f = fake();
	const press = createPressFlash({clock: f.clock, reduced: () => false});
	press.flash('a');
	f.advance(FRAME_MS);
	press.flash('b');
	f.advance(FRAME_MS);
	assert.equal(press.current(), 'b');
	f.advance(FRAME_MS);
	assert.equal(press.current(), undefined);
	assert.equal(f.state.active, 0);
});

test('reduced motion flashes nothing', () => {
	const f = fake();
	const press = createPressFlash({clock: f.clock, reduced: () => true});
	press.flash('a');
	assert.equal(press.current(), undefined);
	assert.equal(f.state.active, 0);
});

test('clear cancels the pending task and a failing listener does not break the others', () => {
	const f = fake();
	const press = createPressFlash({clock: f.clock, reduced: () => false});
	let seen = 0;
	press.subscribe(() => {
		throw new Error('bad listener');
	});
	press.subscribe(() => seen++);
	press.flash('a');
	press.clear();
	assert.equal(press.current(), undefined);
	assert.equal(f.state.active, 0);
	assert.equal(seen, 2);
});

test('a pressed row keeps its cells and is inverse at every depth', () => {
	const text = '\x1b[31mheader row\x1b[0m';
	for (const depth of ['none', 'truecolor'] as const) {
		const row = withColorDepth(depth, () => pressedRow(text));
		assert.equal(styledCells(row), styledCells(text), depth);
		assert.ok(row.startsWith('\x1b[7m'), depth);
		assert.ok(row.includes('header row'));
	}
	assert.equal(pressedRow('', 'none'), '');
});
