import test, {afterEach, beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {Text} from 'ink';
import App from '../../src/app.js';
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
const CTRL_T = '\x14';
const HINT = /↓ \d+ (new rows?|rows? below)/;
const NEW_HINT = /↓ (\d+) new rows?/;

beforeEach(() => setMotionPref(false));
afterEach(() => setMotionPref(false));

const paragraph = (tag: string, rows: number) =>
	Array.from({length: rows * 10}, (_, i) => `${tag}${String(i).padStart(2, '0')}`).join(' ');

const stripped = (frame: string) => frame.replace(ANSI, '').split('\n');

function setup(size = {columns: 40, rows: 12}) {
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
		{
			name: 'many',
			description: 'print many lines',
			run: (_a, ctx) => {
				for (let i = 0; i < 80; i++) ctx.print(`row-${i}`);
			},
		},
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
	const frame = () => stripped(h.lastFrame());
	const transcript = () => {
		const lines = frame();
		const end = lines.findIndex(l => l.startsWith('CHAT'));
		return lines.slice(0, end).filter(l => !HINT.test(l));
	};
	const hint = () => frame().find(l => HINT.test(l));
	const print = (text: string) => control!.print!(text);
	const fill = async () => {
		await h.settle(60);
		const each = Math.max(5, Math.ceil((size.rows * size.columns) / 80));
		for (const tag of ['a', 'b', 'c', 'd']) print(paragraph(tag, each));
		await h.settle(80);
	};
	const framesSince = (seen: number) => h.frames().slice(seen).filter(f => f.replace(ANSI, '') !== '');
	return {h, send, frame, transcript, hint, print, fill, framesSince, control: () => control!, size};
}

test('rows arriving during an eased scroll leave the final view where it would have been', async () => {
	const quiet = setup();
	await quiet.fill();
	await quiet.send(wheelUp(5, 3).repeat(10), 400);
	const expected = quiet.transcript();
	quiet.h.unmount();

	const live = setup();
	await live.fill();
	live.h.press(wheelUp(5, 3).repeat(10));
	await live.h.settle(60);
	live.print(paragraph('e', 2));
	live.print(paragraph('f', 1));
	await live.h.settle(500);
	assert.deepEqual(live.transcript(), expected);
	live.h.unmount();
});

test('fresh counts exactly the rows that arrived while scrolled, not the scrolled distance', async () => {
	const s = setup();
	await s.fill();
	s.h.press(wheelUp(5, 3).repeat(8));
	await s.h.settle(60);
	s.print(paragraph('e', 2));
	await s.h.settle(400);
	assert.match(s.hint()!, NEW_HINT);
	assert.equal(Number(NEW_HINT.exec(s.hint()!)![1]), 2);
	s.print(paragraph('f', 3));
	await s.h.settle(80);
	assert.equal(Number(NEW_HINT.exec(s.hint()!)![1]), 5);
	await s.send(wheelDown(5, 3).repeat(40), 500);
	assert.equal(s.hint(), undefined);
	assert.match(s.transcript().at(-1)!, /^f2\d /);
	s.h.unmount();
});

test('while streaming the title bar stays on the first row and the frames stay screen-sized', async () => {
	const s = setup();
	await s.fill();
	s.control().host!.setTitle!('Build fix', 'idle');
	await s.h.settle(60);
	const seen = s.h.frameCount();
	s.h.press(wheelUp(5, 3).repeat(10));
	for (let i = 0; i < 4; i++) {
		await s.h.settle(30);
		s.print(`stream ${i}`);
	}
	await s.h.settle(400);
	const frames = s.framesSince(seen);
	assert.ok(frames.length >= 3);
	for (const f of frames) {
		const lines = stripped(f);
		assert.equal(lines.length, 12);
		assert.match(lines[0]!, /^ Build fix +idle\s*$/);
	}
	assert.match(s.hint()!, /↓ 4 new rows/);
	s.h.unmount();
});

test('a wheel notch while the side panel is still opening only finishes that animation', async () => {
	const s = setup({columns: 100, rows: 30});
	await s.fill();
	await s.send(CTRL_T, 20);
	await s.send(wheelUp(10, 5), 0);
	await s.h.settle(300);
	assert.equal(s.hint(), undefined, 'the notch scrolled nothing');
	await s.send(wheelUp(10, 5));
	assert.match(s.hint()!, /↓ 1 row below · click or End/);
	await s.send(wheelDown(10, 5));
	assert.equal(s.hint(), undefined);
	await s.send('many');
	await s.send('\r', 150);
	await s.send(wheelUp(80, 10).repeat(6), 400);
	const panelHint = s.frame().find(l => /rows below · click\b/.test(l));
	assert.ok(panelHint, 'the panel scrolled');
	assert.doesNotMatch(s.frame().join('\n'), /↓ \d+ rows? below · click or End/, 'the transcript did not');
	s.h.unmount();
});

for (const columns of [40, 80, 160]) {
	test(`every frame of an eased transcript scroll is as tall as the screen and fits ${columns} columns`, async () => {
		const s = setup({columns, rows: 12});
		await s.fill();
		const seen = s.h.frameCount();
		s.h.press(wheelUp(5, 3).repeat(12));
		await s.h.settle(500);
		const frames = s.framesSince(seen);
		assert.ok(frames.length >= 2, `frames: ${frames.length}`);
		const tops = new Set<string>();
		for (const f of frames) {
			const lines = stripped(f);
			assert.equal(lines.length, 12);
			tops.add(lines[0]!);
			for (const l of lines) assert.ok(stringCells(l) <= columns - 1, `row too wide: ${JSON.stringify(l)}`);
		}
		assert.ok(tops.size >= 2);
		s.h.press(wheelDown(5, 3).repeat(12));
		await s.h.settle(500);
		assert.equal(s.hint(), undefined);
		s.h.unmount();
	});
}

for (const columns of [100, 160]) {
	test(`every frame of an eased panel scroll is as tall as the screen and fits ${columns} columns`, async () => {
		const s = setup({columns, rows: 20});
		await s.fill();
		await s.send(CTRL_T, 400);
		await s.send('many');
		await s.send('\r', 150);
		const x = columns - 10;
		const seen = s.h.frameCount();
		s.h.press(wheelUp(x, 8).repeat(14));
		await s.h.settle(500);
		const frames = s.framesSince(seen);
		assert.ok(frames.length >= 2, `frames: ${frames.length}`);
		const tops = new Set<string>();
		for (const f of frames) {
			const lines = stripped(f);
			assert.equal(lines.length, 20);
			tops.add(lines.join('\n'));
			for (const l of lines) assert.ok(stringCells(l) <= columns - 1, `row too wide: ${JSON.stringify(l)}`);
		}
		assert.ok(tops.size >= 2, 'the panel output moved through several positions');
		assert.match(s.frame().join('\n'), /↓ \d+ rows below · click\b/);
		s.h.unmount();
	});
}
