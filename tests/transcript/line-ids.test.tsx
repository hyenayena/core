import test, {afterEach, beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {Text} from 'ink';
import App from '../../src/app.js';
import {MAX_LINES} from '../../src/app/limits.js';
import {createRegistry} from '../../src/commands.js';
import {createInputProxy} from '../../src/mouse/input.js';
import {createMouseTerminal} from '../../src/mouse/terminal.js';
import {setMotionPref} from '../../src/kit/motion.js';
import {clipboardSequence} from '../../src/view/clipboard.js';
import {createFakeStdout, createFakeTty, mountHarness} from '../testkit.js';
import type {Command, MountControl, PrintOptions} from '../../../../src/api.js';

const ESC = String.fromCharCode(27);
const ANSI = new RegExp(ESC + '\\[[0-9;?]*[A-Za-z]', 'g');
const press = (x: number, y: number) => `${ESC}[<0;${x};${y}M`;
const drag = (x: number, y: number) => `${ESC}[<32;${x};${y}M`;
const release = (x: number, y: number) => `${ESC}[<0;${x};${y}m`;
const wheelUp = (x: number, y: number) => `${ESC}[<64;${x};${y}M`;
const PG_UP = `${ESC}[5~`;
const HINT = /↓ \d+ (new rows?|rows? below)/;

beforeEach(() => setMotionPref(true));
afterEach(() => setMotionPref(false));

function setup(alerts?: unknown) {
	let control: MountControl | undefined;
	const mount = async (_a: unknown, ctx: {mount?: (build: (c: MountControl) => React.ReactElement) => Promise<void>}) => {
		await ctx.mount!(c => {
			control = c;
			return <Text>CHAT</Text>;
		});
	};
	const commands: Command[] = [
		{name: 'chat', description: 'open the chat', autostart: true, run: mount as Command['run']},
		{name: 'again', description: 'open the view again', run: mount as Command['run']},
	];
	const size = {columns: 60, rows: 14};
	const tty = createFakeTty();
	const stdout = createFakeStdout(size);
	const proxy = createInputProxy(tty, {size: () => ({columns: stdout.columns, rows: stdout.rows})});
	const mouse = createMouseTerminal(stdout, proxy);
	const h = mountHarness(<App registry={createRegistry(commands)} mouse={mouse} alerts={alerts} />, size, {tty, stdin: proxy.stream, stdout});
	const send = async (text: string, ms = 60) => {
		h.press(text);
		await h.settle(ms);
	};
	const frame = () => h.lastFrame().replace(ANSI, '').split('\n');
	const transcript = () => {
		const lines = frame();
		const end = lines.findIndex(l => l.startsWith('CHAT'));
		const shown = (end >= 0 ? lines.slice(0, end) : lines).filter(l => !HINT.test(l));
		return shown.slice(shown.findIndex(l => l.trim() !== ''));
	};
	const rowOf = (text: string) => {
		const at = frame().findIndex(l => l.includes(text));
		assert.ok(at >= 0, `${text} is on the screen`);
		return at + 1;
	};
	const toTop = async () => {
		for (let i = 0; i < 6; i++) await send(PG_UP, 30);
	};
	return {h, send, frame, transcript, rowOf, toTop, print: (t: string, o?: PrintOptions) => control!.print!(t, o), close: () => control!.close()};
}

test('the line printed over a held welcome goes above it and the alerts keep their place below', async () => {
	const s = setup([{text: 'ALERT-ONE'}, {text: 'ALERT-TWO'}]);
	await s.h.settle(60);
	s.print('first print');
	s.print('second print');
	await s.h.settle(80);
	const rows = s.transcript();
	const at = (text: string) => rows.findIndex(r => r.includes(text));
	assert.ok(at('first print') >= 0 && at('press Tab') > at('first print'), rows.join('|'));
	assert.ok(at('ALERT-ONE') > at('press Tab') && at('ALERT-TWO') > at('ALERT-ONE'));
	assert.ok(at('second print') > at('ALERT-TWO'));
	await s.toTop();
	assert.equal(s.transcript()[0], 'first print');
	s.h.unmount();
});

test('repeated hold and release cycles keep the order, and a scroll to the top never throws', async () => {
	const s = setup([{text: 'ALERT-ONE'}]);
	await s.h.settle(60);
	for (let cycle = 1; cycle <= 3; cycle++) {
		s.print(`cycle ${cycle} head`);
		for (let i = 0; i < 12; i++) s.print(`cycle ${cycle} row ${i}`);
		await s.h.settle(80);
		await s.toTop();
		const rows = s.transcript();
		assert.equal(rows[0], `cycle ${cycle} head`, `cycle ${cycle}`);
		assert.match(rows[1]!, /^press Tab /);
		assert.ok(s.frame().some(l => HINT.test(l)));
		s.close();
		await s.h.settle(60);
		await s.send('again');
		await s.send('\r', 120);
	}
	s.h.unmount();
});

test('a drag across the printed line and the welcome copies them in screen order', async () => {
	const s = setup();
	await s.h.settle(60);
	s.print('head line');
	await s.h.settle(60);
	const head = s.rowOf('head line');
	const welcome = s.rowOf('press Tab');
	assert.equal(welcome, head + 1);
	await s.send(press(1, head) + drag(8, welcome));
	await s.send(release(8, welcome));
	assert.ok(s.h.allOutput().includes(clipboardSequence('head line\npress Ta')), 'head line, newline, start of the welcome');
	s.h.unmount();
});

test('a copy action on the line printed over the welcome still hits that line after more output', async () => {
	const s = setup();
	await s.h.settle(60);
	s.print('header row · copy\nbody row', {actions: [{line: 0, copy: 'the code'}]});
	for (let i = 0; i < 5; i++) s.print(`later ${i}`);
	await s.h.settle(80);
	const header = s.rowOf('header row');
	await s.send(press(3, header) + release(3, header));
	assert.ok(s.h.allOutput().includes(clipboardSequence('the code')));
	await s.send(press(3, s.rowOf('later 2')) + release(3, s.rowOf('later 2')));
	assert.equal(s.h.allOutput().split(`${ESC}]52;`).length, 2, 'only the action line copied');
	s.h.unmount();
});

test('eviction past the cap drops the oldest lines only and the top stays reachable', async () => {
	const s = setup([{text: 'ALERT-ONE'}]);
	await s.h.settle(60);
	s.print('head line');
	await s.h.settle(40);
	for (let i = 0; i < MAX_LINES + 20; i++) s.print(`n-${i}`);
	await s.h.settle(400);
	await s.send(wheelUp(5, 3).repeat(8));
	await s.toTop();
	const rows = s.transcript();
	assert.match(rows[0]!, /^n-\d+$/);
	const first = Number(rows[0]!.slice(2));
	assert.ok(first >= 20 + 0, 'the head, the welcome and the alert are evicted first');
	assert.deepEqual(
		rows.map(r => Number(r.slice(2))),
		rows.map((_, i) => first + i),
		'consecutive lines after the eviction',
	);
	s.h.unmount();
});
