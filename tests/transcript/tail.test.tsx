import test, {afterEach, beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {Text} from 'ink';
import App from '../../src/app.js';
import {createRegistry} from '../../src/commands.js';
import {createInputProxy} from '../../src/mouse/input.js';
import {createMouseTerminal} from '../../src/mouse/terminal.js';
import {setMotionPref} from '../../src/kit/motion.js';
import {createRowCache} from '../../src/transcript/scroll.js';
import {followTail, TAIL_ID, tailLine} from '../../src/transcript/tail.js';
import {createFakeStdout, createFakeTty, mountHarness} from '../testkit.js';
import type {Command, MountControl} from '../../../../src/api.js';
import type {ViewTailHost} from '../../src/view/tail.js';

const ESC = String.fromCharCode(27);
const ANSI = new RegExp(ESC + '\\[[0-9;?]*[A-Za-z]', 'g');
const rows = (tag: string, n: number, from = 0) => Array.from({length: n}, (_, i) => `${tag}${from + i}`);

beforeEach(() => setMotionPref(true));
afterEach(() => setMotionPref(false));

async function setup() {
	let control: MountControl | undefined;
	const size = {columns: 40, rows: 12};
	const tty = createFakeTty();
	const stdout = createFakeStdout(size);
	const proxy = createInputProxy(tty, {size: () => size});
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
	];
	const h = mountHarness(<App registry={createRegistry(commands)} mouse={createMouseTerminal(stdout, proxy)} />, size, {tty, stdin: proxy.stream, stdout});
	await h.settle(60);
	control!.print!(rows('old', 20).join('\n'));
	const tail = (r: string[]) => (control!.host as unknown as ViewTailHost).setTail(r);
	const text = () => h.lastFrame().replace(ANSI, '').split('\n').map(l => l.trimEnd()).filter(l => /^(old|new)\d+$/.test(l));
	const up = async (n: number) => {
		for (let i = 0; i < n; i++) {
			h.press(`${ESC}[1;2A`);
			await h.settle(20);
		}
	};
	return {h, tail, text, up, print: (s: string) => control!.print!(s), settle: () => h.settle(60)};
}

test('the tail stands under the printed lines and scrolls away with them', async () => {
	const t = await setup();
	t.tail(['', ...rows('new', 4)]);
	await t.settle();
	assert.equal(t.text().at(-1), 'new3');
	await t.up(8);
	assert.match(t.text().at(-1)!, /^old/, 'no row of the tail stays on the screen');
	t.h.unmount();
});

test('a reader inside the tail stays at the same row while it grows and once it is printed', async () => {
	const t = await setup();
	t.tail(['', ...rows('new', 10)]);
	await t.settle();
	await t.up(3);
	const at = t.text().at(-1);
	assert.match(at!, /^new/);
	t.tail(['', ...rows('new', 16)]);
	await t.settle();
	assert.equal(t.text().at(-1), at);
	const seen = t.h.frameCount();
	t.tail([]);
	t.print(' ');
	t.print(rows('new', 16).join('\n'));
	await t.settle();
	assert.equal(t.text().at(-1), at);
	for (const f of t.h.frames().slice(seen)) assert.ok((f.replace(ANSI, '').match(/^new5\s*$/gm) ?? []).length <= 1, 'never twice in a frame');
	t.h.unmount();
});

test('followTail finds the row by its text when the tail lost rows at the top', () => {
	const rowsOf = createRowCache();
	const from = tailLine(rows('r', 10), 20)!;
	const to = tailLine(rows('r', 10, 4), 20)!;
	assert.deepEqual(followTail(from, {id: TAIL_ID, hidden: 3, of: 10}, to, [], rowsOf, 20), {id: TAIL_ID, hidden: 7, of: 10});
	assert.equal(followTail(from, {id: TAIL_ID, hidden: 3, of: 10}, null, [], rowsOf, 20), null);
});
