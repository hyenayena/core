import test, {afterEach, beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {Text} from 'ink';
import App from '../../src/app.js';
import {MAX_LINES} from '../../src/app/limits.js';
import {createRegistry} from '../../src/commands.js';
import {createInputProxy} from '../../src/mouse/input.js';
import {createMouseTerminal} from '../../src/mouse/terminal.js';
import {stringCells} from '../../src/hints/width.js';
import {setMotionPref} from '../../src/kit/motion.js';
import {createFakeStdout, createFakeTty, mountHarness} from '../testkit.js';
import type {Command, MountControl} from '../../../../src/api.js';

const ESC = String.fromCharCode(27);
const ANSI = new RegExp(ESC + '\\[[0-9;?]*[A-Za-z]', 'g');
const wheelUp = (x: number, y: number) => `${ESC}[<64;${x};${y}M`;
const wheelDown = (x: number, y: number) => `${ESC}[<65;${x};${y}M`;
const SHIFT_UP = `${ESC}[1;2A`;
const PG_UP = `${ESC}[5~`;
const CTRL_T = '\x14';
const HINT = /↓ \d+ (new rows?|rows? below)/;
const END = `${ESC}[F`;

beforeEach(() => setMotionPref(true));
afterEach(() => setMotionPref(false));

const paragraph = (tag: string, rows: number) =>
	Array.from({length: rows * 10}, (_, i) => `${tag}${String(i).padStart(2, '0')}`).join(' ');

function setup(size = {columns: 40, rows: 12}, extra: Command[] = []) {
	let control: MountControl | undefined;
	const commands: Command[] = [
		{
			name: 'chat',
			description: 'open the chat',
			autostart: true,
			run: async (_a, ctx) => {
				await ctx.mount!(c => {
					control = c;
					return <Text>CHAT</Text>;
				});
			},
		},
		...extra,
	];
	const tty = createFakeTty();
	const stdout = createFakeStdout(size);
	const proxy = createInputProxy(tty, {size: () => ({columns: stdout.columns, rows: stdout.rows})});
	const mouse = createMouseTerminal(stdout, proxy);
	const h = mountHarness(<App registry={createRegistry(commands)} mouse={mouse} />, size, {tty, stdin: proxy.stream, stdout});
	const send = async (text: string, ms = 80) => {
		h.press(text);
		await h.settle(ms);
	};
	const frame = () => h.lastFrame().replace(ANSI, '').split('\n');
	const transcript = () => {
		const lines = frame();
		const end = lines.findIndex(l => l.startsWith('CHAT'));
		return lines.slice(0, end).filter(l => !HINT.test(l));
	};
	const hint = () => frame().find(l => HINT.test(l));
	return {h, send, frame, transcript, hint, print: (text: string) => control!.print!(text)};
}

const fill = async (s: ReturnType<typeof setup>) => {
	await s.h.settle(60);
	for (const tag of ['a', 'b', 'c', 'd']) s.print(paragraph(tag, 5));
	await s.h.settle(80);
};

test('each wheel step moves the transcript by exactly one screen row', async () => {
	const s = setup();
	await fill(s);
	assert.match(s.transcript().at(-1)!, /^d40 /);
	assert.equal(s.hint(), undefined);
	await s.send(wheelUp(5, 3));
	assert.match(s.hint()!, /↓ 1 row below · /);
	assert.match(s.transcript().at(-1)!, /^d30 /);
	let prev = s.transcript();
	for (let n = 2; n <= 8; n++) {
		await s.send(wheelUp(5, 3));
		const now = s.transcript();
		assert.equal(now.length, prev.length);
		assert.deepEqual(now.slice(1), prev.slice(0, -1), `step ${n}`);
		assert.match(s.hint()!, new RegExp(`↓ ${n} rows below · `));
		prev = now;
	}
	assert.match(s.transcript().at(-1)!, /^c10 /);
	for (let n = 0; n < 8; n++) await s.send(wheelDown(5, 3), 40);
	await s.h.settle(60);
	assert.equal(s.hint(), undefined);
	assert.match(s.transcript().at(-1)!, /^d40 /);
	s.h.unmount();
});

test('Shift+↑ moves one row and PgUp the view height less one', async () => {
	const s = setup();
	await fill(s);
	const height = s.transcript().length;
	await s.send(SHIFT_UP);
	assert.match(s.hint()!, /↓ 1 row below · /);
	await s.send(`${ESC}[1;2B`);
	assert.equal(s.hint(), undefined);
	await s.send(PG_UP);
	assert.match(s.hint()!, new RegExp(`↓ ${height - 1} rows below`));
	s.h.unmount();
});

test('output arriving while scrolled keeps the rows and only grows the hint', async () => {
	const s = setup();
	await fill(s);
	await s.send(wheelUp(5, 3).repeat(3));
	const before = s.transcript();
	assert.match(s.hint()!, /↓ 3 rows below/);
	s.print(paragraph('e', 2));
	await s.h.settle(80);
	assert.deepEqual(s.transcript(), before);
	assert.match(s.hint()!, /↓ 2 new rows/);
	s.h.unmount();
});

test('a resize keeps the anchored line at the bottom with a full view', async () => {
	const s = setup();
	await fill(s);
	await s.send(wheelUp(5, 3).repeat(7));
	assert.match(s.transcript().at(-1)!, /^c20 /);
	s.h.resize(30, 12);
	await s.h.settle(120);
	const rows = s.transcript();
	assert.match(rows.at(-1)!, /^c\d\d /, 'the c paragraph is still at the bottom');
	assert.ok(rows.every(r => r.trim() !== ''), 'no blank rows on top');
	for (const r of s.frame()) assert.ok(stringCells(r) <= 30);
	s.h.unmount();
});

test('trimming past the cap while at the top shows the oldest remaining line at the top', async () => {
	const s = setup();
	await s.h.settle(60);
	for (let i = 0; i < 20; i++) s.print(`n-${i}`);
	await s.h.settle(80);
	await s.send(PG_UP.repeat(4));
	assert.equal(s.transcript()[0], 'n-0', 'the first print of the view sits above the welcome line');
	assert.match(s.transcript()[1]!, /^press Tab /, 'the welcome line follows it');
	for (let i = 20; i < 20 + MAX_LINES; i++) s.print(`n-${i}`);
	await s.h.settle(300);
	assert.equal(s.transcript()[0], 'n-20');
	assert.ok(s.hint());
	s.h.unmount();
});

test('a CJK paragraph wraps without rows wider than the screen and without an ellipsis', async () => {
	const s = setup({columns: 41, rows: 12});
	await s.h.settle(60);
	s.print('漢字かなカナ한글'.repeat(20));
	await s.h.settle(80);
	const rows = s.transcript().filter(r => /[漢한]/.test(r));
	assert.ok(rows.length > 3);
	for (const r of rows) {
		assert.ok(stringCells(r) <= 41);
		assert.ok(!r.includes('…'));
	}
	s.h.unmount();
});

test('a coloured line keeps its colour on the following rows', async () => {
	const s = setup();
	await s.h.settle(60);
	s.print(`${ESC}[31m${paragraph('r', 2)}${ESC}[0m`);
	await s.h.settle(80);
	assert.match(s.h.allOutput(), new RegExp(ESC + '\\[31m[^' + ESC + ']*r10 '));
	s.h.unmount();
});

test('next to the open console the transcript wraps at the chat width', async () => {
	const s = setup({columns: 100, rows: 20});
	await s.h.settle(60);
	await s.send(CTRL_T);
	s.print(Array.from({length: 30}, (_, i) => `w${String(i).padStart(2, '0')}`).join(' '));
	await s.h.settle(80);
	const lines = s.frame();
	assert.ok(lines.some(l => l.startsWith('w00 ') && !l.slice(0, 60).includes('w15')));
	assert.ok(lines.some(l => l.startsWith('w15 ')));
	s.h.unmount();
});

test('console output with newlines takes one panel line per row and scrolls to its first line', async () => {
	const twoLines: Command = {
		name: 'two',
		description: 'print two lines many times',
		run: (_a, ctx) => {
			for (let i = 0; i < 20; i++) ctx.print(`p${i}a\np${i}b`);
		},
	};
	const s = setup({columns: 100, rows: 20}, [twoLines]);
	await s.h.settle(60);
	await s.send(CTRL_T);
	await s.send('two');
	await s.send('\r', 120);
	const at = (re: RegExp) => s.frame().findIndex(l => re.test(l));
	assert.equal(at(/p19b/), at(/p19a/) + 1);
	await s.send(wheelUp(80, 10).repeat(60), 150);
	assert.ok(at(/p0a/) >= 0);
	assert.equal(at(/p0b/), at(/p0a/) + 1);
	assert.ok(at(HINT) >= 0);
	await s.send(wheelDown(80, 10).repeat(60), 150);
	assert.ok(at(/p19b/) >= 0);
	assert.equal(at(HINT), -1);
	s.h.unmount();
});

const animated = async (body: (s: ReturnType<typeof setup>) => Promise<void>) => {
	setMotionPref(false);
	const s = setup();
	try {
		await fill(s);
		await body(s);
	} finally {
		s.h.unmount();
	}
};

const stripped = (frame: string) => frame.replace(ANSI, '').split('\n');

test('a wheel burst moves the transcript over several frames and every frame stays as tall as the screen', () =>
	animated(async s => {
		const below = stripped(s.h.lastFrame()).slice(stripped(s.h.lastFrame()).findIndex(l => l.startsWith('CHAT')));
		const seen = s.h.frameCount();
		s.h.press(wheelUp(5, 3).repeat(10));
		await s.h.settle(400);
		const frames = s.h.frames().slice(seen).filter(f => f.replace(ANSI, '') !== '');
		assert.ok(frames.length >= 2, `frames: ${frames.length}`);
		const tops = new Set<string>();
		for (const f of frames) {
			const lines = stripped(f);
			assert.equal(lines.length, 12);
			tops.add(lines[0]!);
			assert.deepEqual(lines.slice(lines.findIndex(l => l.startsWith('CHAT'))), below);
		}
		assert.ok(tops.size >= 2, 'the view moved through several positions');
		assert.match(s.transcript()[0]!, /^a00 /, 'the burst reached the top of the short transcript');
		assert.match(s.hint()!, /↓ \d+ rows below · /);
	}));

test('rows arriving while scrolled up are counted as new rows in the hint', () =>
	animated(async s => {
		await s.send(wheelUp(5, 3).repeat(3), 300);
		assert.match(s.hint()!, /↓ \d+ rows below · /);
		s.print(paragraph('e', 2));
		await s.h.settle(80);
		assert.match(s.hint()!, /↓ 2 new rows · click or End/);
	}));

test('End eases the transcript to the bottom and the hint goes away', () =>
	animated(async s => {
		await s.send(PG_UP, 300);
		assert.ok(s.hint());
		await s.send(END, 20);
		assert.ok(s.hint(), 'still on its way after one frame or the first step');
		await s.h.settle(300);
		assert.equal(s.hint(), undefined);
		assert.match(s.transcript().at(-1)!, /^d40 /);
	}));

test('a click on the hint eases to the bottom', () =>
	animated(async s => {
		await s.send(wheelUp(5, 3).repeat(6), 300);
		const at = (frame: string[]) => frame.findIndex(l => HINT.test(l));
		const row = at(s.frame());
		assert.ok(row >= 0);
		await s.send(`${ESC}[<0;3;${row + 1}M${ESC}[<0;3;${row + 1}m`, 300);
		assert.equal(s.hint(), undefined);
		assert.match(s.transcript().at(-1)!, /^d40 /);
	}));

test('another key finishes a running ease at once', () =>
	animated(async s => {
		await s.send(PG_UP.repeat(2), 300);
		await s.send(END, 0);
		await s.send('x', 0);
		assert.equal(s.hint(), undefined);
		assert.match(s.transcript().at(-1)!, /^d40 /);
	}));

test('after the welcome is released below a printed line, an eased burst reaches the top without an error', () =>
	animated(async s => {
		s.h.press(wheelUp(5, 3).repeat(30));
		await s.h.settle(400);
		assert.match(s.transcript()[0]!, /^a00 /);
		assert.ok(s.hint());
		s.h.press(wheelDown(5, 3).repeat(30));
		await s.h.settle(400);
		assert.equal(s.hint(), undefined);
	}));

test('after the welcome is released below a printed line, reduced-motion wheel steps reach the top', async () => {
	const s = setup();
	await fill(s);
	for (let n = 0; n < 8; n++) await s.send(wheelUp(5, 3).repeat(5), 40);
	assert.match(s.transcript()[0]!, /^a00 /);
	assert.ok(s.hint());
	s.h.unmount();
});
