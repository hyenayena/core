import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdtempSync, readdirSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import React from 'react';
import {Text} from 'ink';
import chalk from 'chalk';
import {setMotionPref} from '../../src/kit/motion.js';
import App from '../../src/app.js';
import {createRegistry} from '../../src/commands.js';
import {createInputProxy} from '../../src/mouse/input.js';
import {createMouseTerminal} from '../../src/mouse/terminal.js';
import {CLIPBOARD_DIR_ENV, clipboardSequence, copyToClipboard} from '../../src/view/clipboard.js';
import {createFakeStdout, createFakeTty, mountHarness} from '../testkit.js';
import type {Command, MountControl, PrintOptions} from '../../../../src/api.js';

const ESC = '\x1b';
const press = (x: number, y: number) => `${ESC}[<0;${x};${y}M`;
const drag = (x: number, y: number) => `${ESC}[<32;${x};${y}M`;
const release = (x: number, y: number) => `${ESC}[<0;${x};${y}m`;

function setup(shown: string[] = []) {
	delete process.env[CLIPBOARD_DIR_ENV];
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
	];
	const size = {columns: 80, rows: 20};
	const tty = createFakeTty();
	const stdout = createFakeStdout(size);
	const proxy = createInputProxy(tty, {size: () => ({columns: stdout.columns, rows: stdout.rows})});
	const mouse = createMouseTerminal(stdout, proxy);
	const h = mountHarness(<App registry={createRegistry(commands)} mouse={mouse} showPlain={text => void shown.push(text)} />, size, {tty, stdin: proxy.stream, stdout});
	const send = async (text: string) => {
		h.press(text);
		await h.settle(40);
	};
	const rowOf = (text: string): number => {
		const at = h.lastFrame().split('\n').findIndex(l => l.includes(text));
		assert.ok(at >= 0, `${text} is on the screen`);
		return at + 1;
	};
	return {h, send, rowOf, print: (t: string, options?: PrintOptions) => control!.print!(t, options)};
}

const copied = (out: string, text: string) => out.includes(clipboardSequence(text));
const INVERSE = '\x1b[7m';

test.before(() => {
	chalk.level = 1;
});
test.after(() => {
	chalk.level = 0;
});

test('dragging over the transcript selects, highlights and copies the text', async () => {
	const {h, send, rowOf, print} = setup();
	await h.settle(60);
	print('alpha beta gamma');
	print('second line here');
	print('third line there');
	await h.settle(40);
	const y1 = rowOf('second line');
	const y2 = rowOf('third line');
	await send(press(8, y1));
	await send(drag(10, y1));
	await send(drag(6, y2));
	assert.ok(h.lastFrame().includes(`${INVERSE}line here`), 'inverse highlight');
	await send(release(6, y2));
	assert.ok(copied(h.allOutput(), 'line here\nthird'), 'copied with OSC 52');
	assert.match(h.lastFrame(), /Copied 15 characters/);
	h.unmount();
});

test('a plain click copies nothing; double click copies a word, triple click the line', async () => {
	const {h, send, rowOf, print} = setup();
	await h.settle(60);
	print('open src/app.tsx now');
	await h.settle(40);
	const y = rowOf('open src');
	await send(press(9, y) + release(9, y));
	assert.equal(h.allOutput().includes(`${ESC}]52;`), false);
	await send(press(9, y) + release(9, y));
	assert.ok(copied(h.allOutput(), 'src/app.tsx'));
	await send(press(9, y) + release(9, y));
	assert.ok(copied(h.allOutput(), 'open src/app.tsx now'));
	h.unmount();
});

test('a key press clears the selection; drags over the chat view select nothing', async () => {
	const {h, send, rowOf, print} = setup();
	await h.settle(60);
	print('some words');
	await h.settle(40);
	const y = rowOf('some words');
	await send(press(1, y) + drag(4, y));
	assert.ok(h.lastFrame().includes(`${INVERSE}some`), 'highlighted while dragging');
	await send('x');
	assert.equal(h.lastFrame().includes(INVERSE), false, 'no highlight after a key');
	const view = rowOf('CHAT');
	await send(press(1, view) + drag(4, view) + release(4, view));
	assert.equal(h.allOutput().includes(`${ESC}]52;`), false);
	h.unmount();
});

test('a copy click flashes the row inverse for a moment', async () => {
	const {h, send, rowOf, print} = setup();
	await h.settle(60);
	print('header row · copy\nbody row one', {actions: [{line: 0, copy: 'the code'}]});
	await h.settle(40);
	const header = rowOf('header row');
	h.press(press(3, header) + release(3, header));
	await h.settle(20);
	assert.ok(h.lastFrame().includes(`${INVERSE}header row`), 'flashing right after the click');
	await h.settle(200);
	assert.equal(h.lastFrame().includes(`${INVERSE}header row`), false, 'flash is over');
	h.unmount();
});

test('with reduced motion a copy click shows the notice without the flash', async () => {
	const {h, rowOf, print} = setup();
	await h.settle(60);
	print('header row · copy\nbody row one', {actions: [{line: 0, copy: 'the code'}]});
	await h.settle(40);
	const header = rowOf('header row');
	setMotionPref(true);
	try {
		h.press(press(3, header) + release(3, header));
		await h.settle(20);
		assert.equal(h.lastFrame().includes(`${INVERSE}header row`), false);
		assert.match(h.lastFrame(), /Copied 8 characters/);
	} finally {
		setMotionPref(false);
	}
	h.unmount();
});

test('the launcher folder gets the copied text as a file', () => {
	const dir = mkdtempSync(path.join(tmpdir(), 'yena-clip-'));
	try {
		const target = path.join(dir, 'clip');
		assert.equal(copyToClipboard({write: () => true}, 'hello', {[CLIPBOARD_DIR_ENV]: target}), true);
		const files = readdirSync(target);
		assert.equal(files.length, 1);
		assert.match(files[0]!, /^\d+-\d+-\d+\.txt$/);
		assert.equal(readFileSync(path.join(target, files[0]!), 'utf8'), 'hello');
		assert.equal(copyToClipboard({write: () => true}, 'x', {[CLIPBOARD_DIR_ENV]: 'rel'}), true);
		assert.equal(existsSync('rel'), false);
		const broken = {
			write: () => {
				throw new Error('closed');
			},
		};
		assert.equal(copyToClipboard(broken, 'y', {[CLIPBOARD_DIR_ENV]: target}), true);
	} finally {
		rmSync(dir, {recursive: true, force: true});
	}
});

test('a click on a printed line with an action copies its text, other lines copy nothing', async () => {
	const {h, send, rowOf, print} = setup();
	await h.settle(60);
	print('header row · copy\nbody row one\nfooter row', {actions: [{line: 0, copy: 'the code'}, {line: 9, copy: 'nowhere'}]});
	await h.settle(40);
	const body = rowOf('body row one');
	await send(press(3, body) + release(3, body));
	assert.equal(h.allOutput().includes(`${ESC}]52;`), false, 'no action on the body row');
	const header = rowOf('header row');
	await send(press(3, header) + release(3, header));
	assert.ok(copied(h.allOutput(), 'the code'), 'copied the action text');
	assert.match(h.lastFrame(), /Copied 8 characters/);
	h.unmount();
});

test('Ctrl+X shows the last copied text on the plain terminal, for terminals that ignore OSC 52', async () => {
	const shown: string[] = [];
	const {h, send, rowOf, print} = setup(shown);
	await h.settle(60);
	await send('\x18');
	assert.deepEqual(shown, []);
	assert.match(h.lastFrame(), /Nothing copied yet/);
	print('alpha beta gamma');
	await h.settle(40);
	const y = rowOf('alpha beta');
	await send(press(1, y));
	await send(drag(11, y));
	await send(release(11, y));
	assert.match(h.lastFrame(), /Copied 10 characters · not in the clipboard\? Ctrl\+X shows it to select/);
	await send('\x18');
	assert.deepEqual(shown, ['alpha beta']);
	h.unmount();
});
