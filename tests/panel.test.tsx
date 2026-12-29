import test from 'node:test';
import assert from 'node:assert/strict';
import React, {useEffect, useState} from 'react';
import {Text, useInput} from 'ink';
import App from '../src/app.js';
import {WELCOME_HOLD_MS} from '../src/app/notices.js';
import {panelGeometry, titleColumns} from '../src/app/geometry.js';
import {windowStart} from '../src/kit/window.js';
import {createRegistry} from '../src/commands.js';
import {createFakeStdout, mountHarness} from './testkit.js';
import {ListPicker} from '../src/kit/ListPicker.js';
import {useViewHost} from '../src/view/use-view-host.js';
import {stringCells} from '../src/hints/width.js';
import {stripStyles} from '../src/transcript/wrap.js';
import type {Command, MountControl, Setting} from '../../../src/api.js';
import {runSourceOf} from '../src/run-source.js';
import {beforeEach} from 'node:test';
import {setMotionPref} from '../src/kit/motion.js';

beforeEach(() => setMotionPref(true));

const LEFT = '\x1b[D';
const RIGHT = '\x1b[C';
const SHIFT_LEFT = '\x1b[1;2D';
const SHIFT_RIGHT = '\x1b[1;2C';
const ENTER = '\r';
const ESC = '\x1b';
const DOWN = '\x1b[B';

const lifecycle = {mounts: 0};

function Chat({control}: {control: MountControl}) {
	const host = control.host!;
	useEffect(() => {
		lifecycle.mounts++;
	}, []);
	const [focused, setFocused] = useState(host.isFocused());
	const [width, setWidth] = useState(host.columns());
	const [typed, setTyped] = useState('');
	useEffect(
		() =>
			host.subscribe(() => {
				setFocused(host.isFocused());
				setWidth(host.columns());
			}),
		[host],
	);
	useInput(
		(input, key) => {
			if (host.isHostKey(input, key)) return;
			setTyped(t => t + input);
		},
		{isActive: focused},
	);
	return <Text>{`CHAT[${typed}] ${focused ? 'focused' : 'idle'} w${width}`}</Text>;
}

function setup(extra: Command[] = [], size = {columns: 100, rows: 30}) {
	let control: MountControl | undefined;
	const commands: Command[] = [
		{
			name: 'chat',
			description: 'open the chat',
			autostart: true,
			run: async (_a, ctx) => {
				ctx.print('chat-opened');
				await ctx.mount!(c => {
					control = c;
					return <Chat control={c} />;
				});
			},
		},
		...extra,
	];
	const h = mountHarness(<App registry={createRegistry(commands)} />, size);
	const type = async (text: string) => {
		h.press(text);
		await h.settle(80);
	};
	return {h, type, control: () => control!};
}

test('an autostarted main view takes the screen and the focus; the console is closed', async () => {
	const {h} = setup();
	await h.settle(60);
	const frame = h.lastFrame();
	assert.match(frame, /CHAT\[\] focused w100/);
	assert.doesNotMatch(frame, /Console/);
	assert.match(h.allOutput(), /press Tab \(or Ctrl\+T\) to open the console/);
	assert.match(h.allOutput(), /Shift\+← \/ Shift\+→ move the focus/);
	assert.match(h.allOutput(), /"help" lists the commands/);
	assert.doesNotMatch(frame, /chat-opened/, 'output before the chat opened is cleared');
	h.unmount();
});

function Printing({control}: {control: MountControl}) {
	useEffect(() => {
		control.print!('BANNER-TOP');
		control.print!('after-hint');
	}, [control]);
	return <Text>CHAT</Text>;
}

test('the first print of a new main view goes above the welcome hint', async () => {
	const commands: Command[] = [
		{
			name: 'chat',
			description: 'open the chat',
			autostart: true,
			run: async (_a, ctx) => {
				await ctx.mount!(c => <Printing control={c} />);
			},
		},
	];
	const h = mountHarness(<App registry={createRegistry(commands)} />, {columns: 100, rows: 30});
	await h.settle(60);
	const frame = h.lastFrame();
	const banner = frame.indexOf('BANNER-TOP');
	const hint = frame.indexOf('press Tab (or Ctrl+T) to open the console');
	const after = frame.indexOf('after-hint');
	assert.ok(banner >= 0 && hint > banner && after > hint, 'banner, then the hint, then later prints');
	h.unmount();
});

function LatePrinting({control}: {control: MountControl}) {
	useEffect(() => {
		const t = setTimeout(() => control.print!('LATE-BANNER'), 150);
		return () => clearTimeout(t);
	}, [control]);
	return <Text>CHAT</Text>;
}

test('the welcome hint waits for a late first print of the main view and then sits under it', async () => {
	const commands: Command[] = [
		{
			name: 'chat',
			description: 'open the chat',
			autostart: true,
			run: async (_a, ctx) => {
				await ctx.mount!(c => <LatePrinting control={c} />);
			},
		},
	];
	const h = mountHarness(<App registry={createRegistry(commands)} />, {columns: 100, rows: 30});
	await h.settle(60);
	assert.match(h.lastFrame(), /CHAT/);
	assert.doesNotMatch(h.lastFrame(), /press Tab/, 'no hint before the first print');
	await h.settle(200);
	const frame = h.lastFrame();
	const banner = frame.indexOf('LATE-BANNER');
	assert.ok(banner >= 0 && frame.indexOf('press Tab (or Ctrl+T) to open the console') > banner);
	h.unmount();
});

test('Ctrl+T toggles the console beside the chat and moves the focus with it', async () => {
	const {h, type} = setup();
	await h.settle(60);
	await type('\x14');
	let frame = h.lastFrame();
	assert.match(frame, /Console/);
	assert.match(frame, /CHAT\[\] idle w60/);
	await type('abc');
	assert.match(h.lastFrame(), /❯ abc/);
	assert.match(h.lastFrame(), /CHAT\[\]/);
	await type('\x14');
	frame = h.lastFrame();
	assert.doesNotMatch(frame, /Console/);
	assert.match(frame, /CHAT\[\] focused w100/);
	h.unmount();
});

test('Shift+arrows move the input between the chat and the console, plain arrows do not', async () => {
	const {h, type} = setup();
	await h.settle(60);
	await type('\x14');
	await type(LEFT);
	assert.match(h.lastFrame(), /CHAT\[\] idle/);
	await type(SHIFT_LEFT);
	assert.match(h.lastFrame(), /CHAT\[\] focused/);
	await type('x');
	assert.match(h.lastFrame(), /CHAT\[x\]/);
	await type('\x14');
	await type('\x14');
	await type(SHIFT_LEFT);
	await type('\x15');
	assert.match(h.lastFrame(), /focused/);
	h.unmount();
});

test('the chat moves right into the open console only', async () => {
	const {h, type} = setup();
	await h.settle(60);
	await type(SHIFT_RIGHT);
	assert.match(h.lastFrame(), /CHAT\[\] focused/);
	await type('\x14');
	await type(SHIFT_LEFT);
	await type(SHIFT_RIGHT);
	assert.match(h.lastFrame(), /CHAT\[\] idle/);
	h.unmount();
});

test('console commands print into the panel, not above the chat', async () => {
	const echo: Command = {name: 'say', description: 'say', run: (args, ctx) => ctx.print(`said:${args.join(' ')}`)};
	const {h, type} = setup([echo]);
	await h.settle(60);
	await type('\x14');
	await type('say hi');
	await type(ENTER);
	const frame = h.lastFrame();
	assert.match(frame, /said:hi/);
	assert.match(frame, /Console/);
	h.unmount();
});

test('the chat keeps running while the console is open and after it closes', async () => {
	const {h, type, control} = setup();
	await h.settle(60);
	await type('\x14');
	await type('\x14');
	assert.match(h.lastFrame(), /CHAT/);
	control().close();
	await h.settle(60);
	assert.match(h.lastFrame(), /^❯\s*$/m);
	h.unmount();
});

test('a narrow terminal shows the console instead of the chat without unmounting it', async () => {
	const {h, type} = setup([], {columns: 50, rows: 30});
	await h.settle(60);
	await type('\x14');
	assert.doesNotMatch(h.lastFrame(), /CHAT/);
	await type('\x14');
	assert.match(h.lastFrame(), /CHAT\[\] focused w50/);
	h.unmount();
});

test('panelGeometry splits wide terminals and stays inside the height', () => {
	assert.deepEqual(panelGeometry(100, 30, false), {split: false, panelColumns: 0, mainColumns: 100, panelRows: 30});
	const g = panelGeometry(100, 30, true);
	assert.equal(g.split, true);
	assert.equal(g.panelColumns + g.mainColumns, 100);
	assert.ok(g.mainColumns >= 30);
	assert.equal(panelGeometry(50, 30, true).mainColumns, 0);
	assert.equal(panelGeometry(100, 8, true).panelRows, 8);
});

function modelSetting(store: {value?: string}): Setting {
	return {
		key: 'model',
		label: 'Chat model',
		options: [
			{value: '', label: 'Default'},
			{value: 'opus', label: 'Opus'},
			{value: 'haiku', label: 'Haiku'},
		],
		get: () => store.value,
		set: v => {
			store.value = v;
		},
	};
}

test('settings opens in the console with module tabs and saves a choice', async () => {
	const store: {value?: string} = {};
	const tabbed: Command = {
		name: 'tabbed',
		description: 'has settings',
		settings: {title: 'Claude', settings: [modelSetting(store)]},
		run: () => {},
	};
	const other: Command = {
		name: 'other',
		description: 'more settings',
		settings: {title: 'Other', settings: [{...modelSetting({}), label: 'Other model'}]},
		run: () => {},
	};
	const {h, type} = setup([tabbed, other]);
	await h.settle(60);
	await type('\x14');
	await type('settings');
	await type(ENTER);
	await h.settle(60);
	let frame = h.lastFrame();
	assert.match(frame, /Settings  Appearance  Claude  Other/);
	await type(RIGHT);
	await h.settle(60);
	frame = h.lastFrame();
	assert.match(frame, /Chat model/);
	assert.match(frame, /● Default/);
	await type(DOWN);
	await type(ENTER);
	await h.settle(60);
	assert.equal(store.value, 'opus');
	frame = h.lastFrame();
	assert.match(frame, /↑↓ select/);
	assert.match(frame, /● Opus/);
	assert.match(frame, /Saved · Chat model: Opus/);
	await type(DOWN);
	await type(ENTER);
	await h.settle(60);
	assert.equal(store.value, 'haiku');
	assert.match(h.lastFrame(), /● Haiku/);
	await type(RIGHT);
	await h.settle(60);
	assert.match(h.lastFrame(), /Other model/);
	await type(ESC);
	await h.settle(60);
	frame = h.lastFrame();
	assert.doesNotMatch(frame, /↑↓ select/);
	assert.match(frame, /Console/);
	assert.match(frame, /CHAT/);
	h.unmount();
});

test('settings taller than the panel scroll inside it and never overlap', async () => {
	const many: Setting[] = Array.from({length: 4}, (_v, i) => ({...modelSetting({}), key: `k${i}`, label: `Setting ${i}`}));
	const tabbed: Command = {name: 'tabbed', description: 'x', settings: {title: 'Claude', settings: many}, run: () => {}};
	const rows = 14;
	const {h, type} = setup([tabbed], {columns: 100, rows});
	await h.settle(60);
	await type('\x14');
	await type('help');
	await type(ENTER);
	await type('settings');
	await type(ENTER);
	await h.settle(60);
	await type(RIGHT);
	await h.settle(60);
	const check = () => {
		const frame = h.lastFrame();
		const panel = frame.split('\n').filter(l => l.includes('│')).map(l => l.slice(l.indexOf('│') + 2).trimEnd());
		assert.ok(panel.length <= rows, `panel has ${panel.length} rows`);
		for (const line of panel) assert.doesNotMatch(line, /(Default|Opus|Haiku).*(Default|Opus|Haiku)/, line);
		return panel.join('\n');
	};
	assert.match(check(), /Setting 0/);
	for (let i = 0; i < 11; i++) await type(DOWN);
	const shown = check();
	assert.match(shown, /Setting 3/);
	assert.doesNotMatch(shown, /Setting 0/);
	h.unmount();
});

test('settings without a chat runs full width and malformed tabs are dropped', async () => {
	const bad = {name: 'bad', description: 'bad', settings: {title: 'Bad', settings: [{key: 'x'}]}, run: () => {}} as unknown as Command;
	const h = mountHarness(<App registry={createRegistry([bad])} />);
	await h.settle();
	h.press('settings');
	await h.settle();
	h.press(ENTER);
	await h.settle(60);
	assert.match(h.lastFrame(), /Settings  Appearance/);
	assert.doesNotMatch(h.lastFrame(), /Bad/);
	h.press(ESC);
	await h.settle(60);
	assert.match(h.lastFrame(), /^❯\s*$/m);
	h.unmount();
});

test('windowStart keeps the focus visible and pulls in its label when it fits', () => {
	assert.equal(windowStart(5, 10, 3, 0), 0);
	assert.equal(windowStart(30, 10, 0, 0), 0);
	assert.equal(windowStart(30, 10, 29, 25), 20);
	assert.equal(windowStart(30, 10, 15, 12), 10);
	assert.equal(windowStart(30, 5, 15, 2), 13);
	const s = windowStart(30, 6, 14, 11);
	assert.ok(s <= 11 && 14 < s + 6);
});

test('the app fills the terminal and the transcript scrolls with PgUp/PgDn and Shift+↑/↓', async () => {
	const say: Command = {
		name: 'many',
		description: 'print many lines',
		run: (_a, ctx) => {
			for (let i = 0; i < 60; i++) ctx.print(`line-${i}`);
		},
	};
	const rows = 20;
	const h = mountHarness(<App registry={createRegistry([say])} />, {columns: 60, rows});
	await h.settle();
	h.press('many');
	await h.settle();
	h.press(ENTER);
	await h.settle(60);
	let frame = h.lastFrame();
	assert.equal(frame.split('\n').length, rows);
	assert.match(frame, /line-59/);
	assert.doesNotMatch(frame, /line-30\b/);
	h.press('\x1b[5~');
	await h.settle(60);
	frame = h.lastFrame();
	assert.doesNotMatch(frame, /line-59/);
	assert.match(frame, /rows below · click or End/);
	h.press('\x1b[1;2B');
	await h.settle(60);
	h.press('\x1b[6~');
	await h.settle(60);
	h.press('\x1b[6~');
	await h.settle(60);
	frame = h.lastFrame();
	assert.match(frame, /line-59/);
	assert.doesNotMatch(frame, /rows? below/);
	h.press('\x1b[1;2A');
	await h.settle(60);
	assert.match(h.lastFrame(), /1 row below ·/);
	h.unmount();
});

test('a scrolled-up transcript stays on the same lines while output arrives', async () => {
	let ctxRef: import('../../../src/api.js').CommandContext | undefined;
	const grab: Command = {name: 'grab', description: 'x', run: (_a, ctx) => void (ctxRef = ctx)};
	const h = mountHarness(<App registry={createRegistry([grab])} />, {columns: 60, rows: 12});
	await h.settle();
	h.press('grab');
	await h.settle();
	h.press(ENTER);
	await h.settle();
	for (let i = 0; i < 30; i++) ctxRef!.print(`old-${i}`);
	await h.settle(60);
	h.press('\x1b[5~');
	await h.settle(60);
	const before = h.lastFrame().match(/old-\d+/g)!.join(',');
	ctxRef!.print('fresh');
	await h.settle(60);
	assert.equal(h.lastFrame().match(/old-\d+/g)!.join(','), before);
	assert.doesNotMatch(h.lastFrame(), /fresh/);
	h.unmount();
});

test('§ and Ctrl+T toggle the console; Esc, t and \\ do not', async () => {
	const {h, type} = setup();
	await h.settle(60);
	for (const key of [ESC, 't', '\\', '\x1b[27;5u']) {
		await type(key);
		await h.settle(40);
		assert.doesNotMatch(h.lastFrame(), /Console/);
	}
	await type('\x14');
	assert.match(h.lastFrame(), /Console/);
	await type('\x14');
	assert.doesNotMatch(h.lastFrame(), /Console/);
	h.unmount();
});

test('§ (sent for ⌘+§ and Ctrl+§) toggles the console and is never typed', async () => {
	const {h, type} = setup();
	await h.settle(60);
	await type('§');
	assert.match(h.lastFrame(), /Console/);
	assert.doesNotMatch(h.lastFrame(), /❯ .*§/);
	await type('§');
	assert.doesNotMatch(h.lastFrame(), /Console/);
	h.unmount();
});

test('Esc no longer toggles the console; Ctrl+T and § still do', async () => {
	const {h, type} = setup();
	await h.settle(60);
	await type('§');
	assert.match(h.lastFrame(), /Console/);
	await type(ESC);
	await h.settle(40);
	await type(ESC);
	await h.settle(60);
	assert.match(h.lastFrame(), /Console/, 'double Esc leaves it open');
	await type('\x14');
	assert.doesNotMatch(h.lastFrame(), /Console/);
	assert.match(h.lastFrame(), /CHAT\[\] focused/);
	h.unmount();
});

test('a main view opens the console through host.togglePanel', async () => {
	const {h, control} = setup();
	await h.settle(60);
	assert.equal(control().host!.togglePanel!(), true);
	await h.settle(60);
	assert.match(h.lastFrame(), /Console/);
	assert.match(h.lastFrame(), /CHAT\[\] idle/);
	h.unmount();
});


test('a main view can show a title bar above the transcript; it goes when the view closes', async () => {
	const {h, control} = setup();
	await h.settle(60);
	control().host!.setTitle!('Build fix', 'API key · opus · idle');
	await h.settle(60);
	const lines = h.lastFrame().split('\n');
	assert.match(lines[0]!, /^ Build fix +API key · opus · idle\s*$/);
	control().host!.setTitle!(`Evil\u001b]0;x\u0007 name`, 'd');
	await h.settle(60);
	assert.doesNotMatch(h.lastFrame(), /\u001b\]0;/);
	control().close();
	await h.settle(60);
	assert.doesNotMatch(h.lastFrame(), /Evil/);
	h.unmount();
});

test('the title bar never reaches the last column without the side panel', () => {
	assert.equal(titleColumns(panelGeometry(100, 30, false)), 99);
	const g = panelGeometry(120, 30, true);
	assert.equal(titleColumns(g), g.mainColumns);
});

test('titleBarText keeps the detail on the right and shortens the title first', async () => {
	const {titleBarText} = await import('../src/components/TitleBar.js');
	const a = titleBarText('Chat', 'opus · idle', 30);
	assert.ok(a.left.startsWith(' Chat '));
	assert.equal(a.right, ' opus · idle ');
	assert.equal((a.left + a.right).length, 30);
	const b = titleBarText('A very long chat title indeed', 'opus · idle', 24);
	assert.equal([...(b.left + b.right)].length, 24);
	assert.match(b.left, /…/);
	assert.match(b.right, /opus · idle/);
});

test('the title bar is plain by default, follows the Appearance colour, and is inverse without colours', async () => {
	const {titleBarStyle} = await import('../src/components/TitleBar.js');
	const {withColorDepth, inkTone} = await import('../src/kit/theme.js');
	withColorDepth('truecolor', () => {
		assert.deepEqual(titleBarStyle(), {});
		assert.deepEqual(titleBarStyle('plain'), {});
		assert.deepEqual(titleBarStyle('olive'), {backgroundColor: '#808000', color: '#000000'});
		assert.deepEqual(titleBarStyle('blue'), {backgroundColor: '#1f4e8c', color: '#ffffff'});
		assert.deepEqual(titleBarStyle('inverse'), {inverse: true});
		assert.deepEqual(titleBarStyle('olive', false), inkTone('frame'));
		assert.equal(titleBarStyle('olive', false).backgroundColor, undefined);
	});
	withColorDepth('none', () => assert.deepEqual(titleBarStyle('olive'), {inverse: true}));
});

test('appearance prefs load, save and notify; broken files give the defaults', async () => {
	const {mkdtempSync, readFileSync, writeFileSync} = await import('node:fs');
	const {tmpdir} = await import('node:os');
	const {join} = await import('node:path');
	const {loadPrefs, getPrefs, setPrefs, subscribePrefs, DEFAULT_PREFS} = await import('../src/view/prefs.js');
	const {colorEnabled} = await import('../src/hints/style.js');
	const dir = mkdtempSync(join(tmpdir(), 'core-prefs-'));
	assert.deepEqual(loadPrefs(dir), DEFAULT_PREFS);
	let calls = 0;
	const off = subscribePrefs(() => calls++);
	setPrefs({titleBar: 'teal', colors: false});
	assert.equal(calls, 1);
	assert.deepEqual(JSON.parse(readFileSync(join(dir, 'appearance.json'), 'utf8')), {titleBar: 'teal', colors: false, mouse: true, agentCommands: 'policy', motion: 'reduced', panelShare: 0.4});
	assert.equal(colorEnabled({}), false);
	writeFileSync(join(dir, 'appearance.json'), '{"titleBar":"pink","colors":"x"}');
	assert.deepEqual(loadPrefs(dir), DEFAULT_PREFS);
	assert.equal(getPrefs().colors, true);
	off();
});

test(':q in the side console closes the console and keeps the chat', async () => {
	const {h, type} = setup();
	await h.settle(60);
	await type('§');
	await type(':q');
	await type(ENTER);
	await h.settle(60);
	assert.doesNotMatch(h.lastFrame(), /Console/);
	assert.match(h.lastFrame(), /CHAT\[\] focused/);
	h.unmount();
});

test(':q in a full-screen console and host.quit from a view exit the app', async () => {
	const h = mountHarness(<App registry={createRegistry([])} />);
	await h.settle();
	h.press(':q');
	await h.settle();
	h.press(ENTER);
	await h.waitUntilExit();
	const {h: h2, control} = setup();
	await h2.settle(60);
	control().host!.quit!();
	await h2.waitUntilExit();
});

test('a new main view starts on a clean transcript, keeping the welcome line', async () => {
	const {h, control} = setup();
	await h.settle(60);
	control().print!('old message');
	await h.settle(60);
	assert.match(h.lastFrame(), /old message/);
	control().close();
	await h.settle(60);
	h.press('chat');
	await h.settle();
	h.press(ENTER);
	await h.settle(80);
	assert.doesNotMatch(h.lastFrame(), /old message/);
	assert.doesNotMatch(h.lastFrame(), /press Tab/, 'the hint waits for the view to print');
	await h.settle(WELCOME_HOLD_MS + 100);
	assert.match(h.lastFrame(), /press Tab/, 'a view that prints nothing still gets the hint');
	assert.match(h.lastFrame(), /CHAT\[\]/);
	h.unmount();
});

test('Tab on an empty console line closes the console, Tab with hints completes; Shift+← and Shift+→ move the focus', async () => {
	const {h, type} = setup();
	await h.settle(60);
	await type('\x14');
	assert.match(h.lastFrame(), /Console/);
	assert.match(h.lastFrame(), /CHAT\[\] idle/);
	h.press('\x1b[1;2D');
	await h.settle(60);
	assert.match(h.lastFrame(), /CHAT\[\] focused/);
	h.press('\x1b[1;2D');
	await h.settle(60);
	assert.match(h.lastFrame(), /CHAT\[\] focused/, 'nothing further left; the chat ignores the host key');
	h.press('\x1b[1;2C');
	await h.settle(60);
	assert.match(h.lastFrame(), /CHAT\[\] idle/);
	await type('hel');
	await type('\t');
	assert.match(h.lastFrame(), /Console/, 'Tab completed the hint instead');
	assert.match(h.lastFrame(), /❯ help/);
	await type('\x15');
	await type('\t');
	assert.doesNotMatch(h.lastFrame(), /Console/);
	assert.match(h.lastFrame(), /CHAT\[\] focused/);
	h.unmount();
});

test('a command run by a view sees its source; a typed console line does not', async () => {
	const seen: Array<ReturnType<typeof runSourceOf>> = [];
	const probe: Command = {name: 'probe', description: 'probe', usage: 'probe', run: (_a, ctx) => void seen.push(runSourceOf(ctx))};
	const {h, control} = setup([probe]);
	await h.settle(60);
	const host = control().host as unknown as {runLine(l: string): boolean};
	assert.equal(host.runLine('probe'), true);
	await h.settle(60);
	assert.deepEqual(seen, [{view: 'main'}]);
	h.unmount();
});

test('a view can run a console line: it opens the console and runs it there; unknown words run nothing', async () => {
	let ran: string[] = [];
	const say: Command = {name: 'say', description: 'say it', usage: 'say <text>', subcommands: [
		{name: 'loud', description: 'shout', usage: 'say loud <text>', aliases: ['l']},
	], run: (args, ctx) => {
		ran = args;
		ctx.print(`said ${args.join(' ')}`);
	}};
	const {h, control} = setup([say]);
	await h.settle(60);
	const host = control().host as unknown as {runLine(l: string): boolean; listCommands(): Array<{name: string; description: string; usage?: string}>};
	const info = host.listCommands().find(c => c.name === 'say') as unknown;
	assert.deepEqual(info, {
		name: 'say',
		description: 'say it',
		usage: 'say <text>',
		subcommands: [
			{name: 'loud', description: 'shout', usage: 'say loud <text>', aliases: ['l']},
			{name: 'help', description: 'Show usage, arguments and subcommands', usage: 'say help [subcommand…]'},
		],
	});
	assert.equal(host.runLine('nope x'), false);
	assert.equal(host.runLine('say\u0007 x'), false);
	assert.equal(host.runLine('say "unclosed'), false);
	assert.doesNotMatch(h.lastFrame(), /Console/);
	assert.equal(host.runLine('say hi there'), true);
	await h.settle(60);
	assert.deepEqual(ran, ['hi', 'there']);
	assert.match(h.lastFrame(), /Console/);
	assert.match(h.lastFrame(), /said hi there/);
	assert.match(h.lastFrame(), /CHAT\[\] focused/, 'the input stays in the view');
	h.unmount();
});

function WidthView({control}: {control: MountControl}) {
	const {columns, focused} = useViewHost(control.host);
	return <Text>{`VIEW w${columns} ${focused ? 'focused' : 'idle'}`}</Text>;
}

test('a mounted view gets the new width in the same frame the console opens and closes', async () => {
	const stdout = createFakeStdout({columns: 100, rows: 20});
	const frames: string[] = [];
	stdout.on('data', c => frames.push(String(c)));
	const view: Command = {
		name: 'view',
		description: 'a view',
		autostart: true,
		run: async (_a, ctx) => {
			await ctx.mount!(c => <WidthView control={c} />);
		},
	};
	const h = mountHarness(<App registry={createRegistry([view])} />, {columns: 100, rows: 20}, {stdout});
	await h.settle(80);
	assert.match(h.lastFrame(), /VIEW w100 focused/);
	for (const [key, width] of [['\x14', /VIEW w(\d+) idle/], ['\x14', /VIEW w100 focused/]] as const) {
		const from = frames.length;
		h.press(key);
		await h.settle(80);
		const drawn = frames.slice(from).filter(f => /VIEW w/.test(f));
		assert.ok(drawn.length > 0);
		for (const f of drawn) assert.match(f, width, 'no frame at the old width');
		if (key === '\x14' && width.source.includes('idle')) assert.notEqual(Number(/VIEW w(\d+)/.exec(drawn[0]!)?.[1]), 100);
	}
	h.unmount();
});

const CSI = new RegExp(String.fromCharCode(27) + '\\[[0-9;?]*[A-Za-z]', 'g');
const widestRow = (frame: string) => Math.max(...frame.replace(CSI, '').split('\n').map(stringCells));
const LONG_USAGE = 'Usage: claude auth <status|accounts|login|key|order|use|remove|logout>';

test('console rows beside a view keep the last terminal column empty, so the prompt stays on screen', async () => {
	const long: Command = {
		name: 'long',
		description: 'fails with a long usage',
		run: async (_a, ctx) => {
			ctx.print(`plain ${'x'.repeat(120)}`);
			ctx.print(`\x1b[1mstyled\x1b[0m ${'y'.repeat(120)}`);
			throw new Error(LONG_USAGE);
		},
	};
	const {h, type} = setup([long], {columns: 100, rows: 20});
	await h.settle(60);
	await type('\x14');
	for (let i = 0; i < 3; i++) {
		await type('long');
		await type(ENTER);
	}
	await type('abc');
	const frame = h.lastFrame();
	assert.match(frame, /Error: Usage: claude auth/);
	assert.match(frame, /❯ abc/);
	assert.ok(widestRow(frame) <= 99, `a row reaches the last column: ${widestRow(frame)}`);
	h.unmount();
});

test('the full-screen console wraps its scrollback short of the last terminal column', async () => {
	const long: Command = {name: 'long', description: 'prints a long line', run: async (_a, ctx) => ctx.print('z'.repeat(250))};
	const h = mountHarness(<App registry={createRegistry([long])} />, {columns: 80, rows: 20});
	await h.settle(60);
	h.press('long');
	await h.settle(80);
	h.press(ENTER);
	await h.settle(120);
	const frame = h.lastFrame();
	assert.match(frame, /zzz/);
	assert.ok(widestRow(frame) <= 79, `a row reaches the last column: ${widestRow(frame)}`);
	h.unmount();
});

const longestRun = (frame: string, ch: string): number => Math.max(0, ...(frame.match(new RegExp(`${ch}+`, 'g')) ?? []).map(m => m.length));

test('a print with render is laid out at the console panel width and again after a resize', async () => {
	const fill: Command = {name: 'fill', description: 'fill', run: (_a, ctx) => ctx.print('fallback', {render: w => 'q'.repeat(w)})};
	const {h, type} = setup([fill], {columns: 100, rows: 30});
	await h.settle(60);
	await type('\x14');
	await type('fill');
	await type(ENTER);
	const wide = longestRun(h.lastFrame(), 'q');
	assert.ok(wide > 10 && wide <= 99, `width ${wide}`);
	assert.doesNotMatch(h.lastFrame(), /fallback/);
	h.resize(70, 30);
	await h.settle(120);
	const narrow = longestRun(h.lastFrame(), 'q');
	assert.ok(narrow > 5 && narrow < wide, `${narrow} < ${wide}`);
	h.unmount();
});

test('a print with render is laid out at the main screen width', async () => {
	const fill: Command = {name: 'fill', description: 'fill', run: (_a, ctx) => ctx.print('fallback', {render: w => 'q'.repeat(w)})};
	const h = mountHarness(<App registry={createRegistry([fill])} />, {columns: 80, rows: 20});
	await h.settle(60);
	h.press('fill');
	await h.settle(80);
	h.press(ENTER);
	await h.settle(120);
	assert.equal(longestRun(h.lastFrame(), 'q'), 79);
	h.unmount();
});

const panelWidthOf = (frame: string, columns: number): number => {
	const starts = frame
		.split('\n')
		.map(row => row.indexOf('│'))
		.filter(i => i >= 0);
	return starts.length === 0 ? 0 : columns - Math.min(...starts);
};

async function sampleWidths(h: ReturnType<typeof setup>['h'], columns: number, ms: number): Promise<number[]> {
	const seen: number[] = [];
	for (let t = 0; t < ms; t += 10) {
		const frame = h.lastFrame();
		for (const row of frame.split('\n')) assert.ok(stringCells(stripStyles(row)) <= columns - 1, row);
		seen.push(panelWidthOf(frame, columns));
		await h.settle(10);
	}
	return seen;
}

test('the console eases open and closed in at most 4 widths while the chat keeps its final width', async () => {
	setMotionPref(false);
	lifecycle.mounts = 0;
	const {h} = setup();
	await h.settle(120);
	assert.equal(lifecycle.mounts, 1);
	h.press('\x14');
	await h.settle(15);
	assert.match(h.lastFrame(), /w60/);
	const opening = [panelWidthOf(h.lastFrame(), 100), ...(await sampleWidths(h, 100, 400))];
	assert.equal(opening.at(-1), 40);
	assert.deepEqual(opening, [...opening].sort((a, b) => a - b));
	assert.ok(new Set(opening.filter(w => w > 0 && w < 40)).size <= 3, opening.join(','));
	h.press('\x14');
	await h.settle(15);
	assert.match(h.lastFrame(), /w100/);
	const closing = await sampleWidths(h, 100, 400);
	assert.equal(closing.at(-1), 0);
	assert.deepEqual(closing, [...closing].sort((a, b) => b - a));
	assert.equal(lifecycle.mounts, 1, 'the main view is never remounted');
	h.unmount();
});

test('a key finishes the console animation at once', async () => {
	setMotionPref(false);
	const {h} = setup();
	await h.settle(120);
	h.press('\x14');
	await h.settle(15);
	assert.ok(panelWidthOf(h.lastFrame(), 100) < 40);
	h.press('a');
	await h.settle(15);
	assert.equal(panelWidthOf(h.lastFrame(), 100), 40);
	h.unmount();
});

test('the narrow swap is instant', async () => {
	setMotionPref(false);
	const {h} = setup([], {columns: 50, rows: 30});
	await h.settle(120);
	h.press('\x14');
	await h.settle(15);
	assert.match(h.lastFrame(), /Console/);
	assert.doesNotMatch(h.lastFrame(), /CHAT\[/);
	h.unmount();
});

test('a question of a line typed in the chat is shown whole; once answered the focus is back in the chat', async () => {
	const answers: string[] = [];
	const asks: Command = {
		name: 'asks',
		description: 'asks',
		run: async (_a, ctx) => {
			for (const title of ['Give this task to Skeptic? It writes no project files. Task: Fix the parser of the console', 'Sure?']) {
				await ctx.mount!(c => <ListPicker title={title} empty="" action="Answer" items={[{id: 'yes', label: 'Yes'}, {id: 'no', label: 'No'}]} onPick={id => void answers.push(id)} close={c.close} host={c.host!} />, {target: 'panel'});
			}
		},
	};
	const {h, type, control} = setup([asks]);
	await h.settle(60);
	const host = control().host as unknown as {runLine(l: string): boolean};
	assert.equal(host.runLine('asks'), true);
	await h.settle(100);
	const frame = stripStyles(h.lastFrame());
	assert.match(frame, /CHAT\[\] idle/);
	for (const word of ['Skeptic?', 'project files.', 'console', 'Yes', 'No']) assert.ok(frame.includes(word), word);
	await type(ENTER);
	assert.match(h.lastFrame(), /CHAT\[\] idle/, 'the second question has the focus');
	await type(ENTER);
	assert.deepEqual(answers, ['yes', 'yes']);
	assert.match(h.lastFrame(), /CHAT\[\] focused/);
	h.unmount();
});

test('the console takes a command with a slash too, and keeps the focus after a question of its own line', async () => {
	let ran = 0;
	const asks: Command = {
		name: 'asks',
		description: 'asks',
		run: async (_a, ctx) => {
			ran++;
			await ctx.mount!(c => <ListPicker title="Sure?" empty="" action="Answer" items={[{id: 'yes', label: 'Yes'}]} onPick={() => {}} close={c.close} host={c.host!} />, {target: 'panel'});
		},
	};
	const {h, type} = setup([asks]);
	await h.settle(60);
	await type('\x14');
	await type('/asks');
	await type(ENTER);
	assert.equal(ran, 1);
	await type(ENTER);
	assert.match(h.lastFrame(), /CHAT\[\] idle/);
	h.unmount();
});
