import test, {afterEach, beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import React, {useEffect, useState} from 'react';
import {Text, useInput} from 'ink';
import App from '../../src/app.js';
import {createRegistry} from '../../src/commands.js';
import {createInputProxy} from '../../src/mouse/input.js';
import {createMouseTerminal} from '../../src/mouse/terminal.js';
import {stringCells} from '../../src/hints/width.js';
import {setMotionPref} from '../../src/kit/motion.js';
import {activePanelTab, addPanelTab, choosePanelTab, foldPanelTabs, nextPanelTab, PANEL_TABS_MAX, panelTabs, panelTabsFolded, panelTabsShown, subscribePanelTabs, tabRows, tabTitle, type PanelTab, type PanelTabHandle} from '../../src/kit/panel-tabs.js';
import {stripStyles} from '../../src/kit/text.js';
import {withColorDepth} from '../../src/kit/theme.js';
import {tabBar, tabsHeight, tabsRoom} from '../../src/panel/tabs.js';
import {createFakeStdout, createFakeTty, mountHarness} from '../testkit.js';
import type {Command, MountControl} from '../../../../src/api.js';

const ESC = '\x1b';
const CTRL_T = '\x14';
const CTRL_N = '\x0e';
const click = (x: number, y: number) => `${ESC}[<0;${x};${y}M`;

let added: PanelTabHandle[] = [];
const add = (id: string, rows: string[] = [`rows of ${id}`], more: Partial<PanelTab> = {}): PanelTabHandle => {
	const h = addPanelTab({id, title: () => id.toUpperCase(), rows: () => rows, ...more});
	added.push(h);
	return h;
};
beforeEach(() => setMotionPref(true));
afterEach(() => {
	for (const h of added) h.remove();
	added = [];
	foldPanelTabs(false);
});

test('tabs come and go; the chosen one is shown while it is there, else the first', () => {
	let told = 0;
	const off = subscribePanelTabs(() => void told++);
	assert.equal(activePanelTab(), undefined);
	nextPanelTab();
	assert.equal(panelTabsFolded(), false, 'without tabs there is nothing to fold');
	add('one');
	const two = add('two');
	assert.equal(activePanelTab()?.id, 'one');
	choosePanelTab('two');
	assert.equal(activePanelTab()?.id, 'two');
	two.update();
	two.remove();
	two.update();
	assert.equal(activePanelTab()?.id, 'one');
	assert.equal(told, 5, 'a tab that is gone tells nothing');
	off();
	const again = add('one', ['new']);
	assert.equal(panelTabs().length, 1);
	added[0]!.remove();
	assert.equal(panelTabs().length, 1, 'the handle of the one before removes nothing');
	again.remove();
	for (let i = 0; i < PANEL_TABS_MAX; i++) add(`t${i}`);
	assert.throws(() => add('more'), /tabs already/);
});

test('Ctrl+N goes over the tabs, then folds them, then begins again; the shown title folds too', () => {
	add('one');
	add('two');
	if (activePanelTab()!.id !== 'one') choosePanelTab('one');
	const seen = Array.from({length: 4}, () => (nextPanelTab(), panelTabsFolded() ? 'folded' : activePanelTab()!.id));
	assert.deepEqual(seen, ['two', 'folded', 'one', 'two']);
	choosePanelTab('two');
	assert.equal(panelTabsFolded(), true);
	choosePanelTab('one');
	assert.equal(panelTabsFolded(), false);
	assert.equal(activePanelTab()?.id, 'one');
});

test('the height: what the tab needs, half of the panel at most, two rows when folded, none in a low panel', () => {
	assert.equal(tabsRoom(40), 20);
	assert.equal(tabsRoom(13), 5);
	assert.equal(tabsRoom(11), 0, 'the console keeps its rows');
	assert.equal(tabsHeight(40, 20), 0, 'no tabs');
	add('one', ['a', 'b']);
	assert.equal(tabsHeight(40, 20), 5);
	add('one', Array.from({length: 99}, String));
	assert.equal(tabsHeight(40, 20), 20);
	foldPanelTabs(true);
	assert.equal(tabsHeight(40, 20), 2);
	assert.equal(tabsHeight(40, 0), 0);
});

test('the titles fit any width, the chosen one stays in sight, and each is found at its place', () => {
	for (const id of ['first', 'second', 'third', 'fourth']) add(id);
	choosePanelTab('fourth');
	for (const depth of ['none', 'truecolor'] as const) {
		for (const width of [10, 16, 24, 60]) {
			const {text, spots} = withColorDepth(depth, () => tabBar(width));
			const shown = stripStyles(text);
			assert.ok(stringCells(shown) <= width, `${width}: ${shown}`);
			assert.match(shown, /FOURTH/);
			for (const s of spots.slice(1)) assert.equal(shown.slice(s.from + 1, s.to - 1), s.id!.toUpperCase());
			assert.deepEqual(spots[0], {from: 0, to: 2}, 'the mark that folds');
		}
	}
});

test('a tab whose code throws is a note, not a broken screen', () => {
	const bad = (): never => {
		throw new Error('no');
	};
	const tab: PanelTab = {id: 'bad', title: bad, rows: bad, live: bad};
	assert.equal(tabTitle(tab), 'bad');
	assert.deepEqual(tabRows(tab, {columns: 20, maxRows: 5, now: 0, spinner: ''}), ['This tab cannot be shown.']);
	assert.equal(tabTitle({...tab, title: () => `a${ESC}[2Jb\nc`}).includes(ESC), false);
});

function Chat({control}: {control: MountControl}) {
	const host = control.host!;
	const [typed, setTyped] = useState('');
	const [focused, setFocused] = useState(host.isFocused());
	useEffect(() => host.subscribe(() => setFocused(host.isFocused())), [host]);
	useInput((input, key) => void (host.isHostKey(input, key) || setTyped(t => t + input)), {isActive: focused});
	return <Text>{`CHAT[${typed}]`}</Text>;
}

async function setup(size = {columns: 100, rows: 30}) {
	const commands: Command[] = [
		{name: 'hello', description: 'prints', run: (_a, ctx) => ctx.print('hello-x')},
		{name: 'chat', description: 'open the chat', autostart: true, run: (_a, ctx) => ctx.mount!(c => <Chat control={c} />) as Promise<void>},
	];
	const tty = createFakeTty();
	const stdout = createFakeStdout(size);
	const proxy = createInputProxy(tty, {size: () => ({columns: stdout.columns, rows: stdout.rows})});
	const h = mountHarness(<App registry={createRegistry(commands)} mouse={createMouseTerminal(stdout, proxy)} />, size, {tty, stdin: proxy.stream, stdout});
	await h.settle(60);
	const rows = () => stripStyles(h.lastFrame()).split('\n');
	return {
		h,
		rows,
		send: async (text: string) => {
			h.press(text);
			await h.settle(80);
		},
		/** The 1-based cell of a text on the screen. */
		at: (text: string): [number, number] => {
			const y = rows().findIndex(r => r.includes(text));
			assert.ok(y >= 0, `${text} is not on the screen:\n${rows().join('\n')}`);
			return [rows()[y]!.indexOf(text) + 1, y + 1];
		},
	};
}

test('the panel: all console without tabs, tabs over the console with them, folded to their titles', async () => {
	const t = await setup();
	await t.send(CTRL_T);
	const top = t.at('Console')[1];
	assert.equal(panelTabsShown(), false);
	const pressed: number[][] = [];
	add('plan', ['step one', 'step two'], {press: (x, y) => void pressed.push([x, y])});
	add('notes', ['a note']);
	await t.h.settle(60);
	assert.equal(panelTabsShown(), true);
	assert.match(t.rows()[top - 1]!, /▾ +PLAN +NOTES/);
	assert.equal(t.at('step one')[1], top + 2);
	assert.equal(t.at('Console')[1], top + 5);
	assert.ok(t.rows().length <= 30);
	await t.send(click(...t.at('step two')));
	assert.deepEqual(pressed, [[0, 1]]);
	await t.send(click(...t.at('NOTES')));
	assert.match(t.rows().join('\n'), /a note/);
	assert.doesNotMatch(t.rows().join('\n'), /step one/);
	await t.send('\x1b[1;2D');
	await t.send(CTRL_N);
	assert.match(t.rows().join('\n'), /CHAT\[\]/, 'the key reaches no view');
	assert.doesNotMatch(t.rows().join('\n'), /a note/);
	assert.match(t.rows()[top - 1]!, /▸ +PLAN +NOTES/);
	assert.equal(t.at('Console')[1], top + 2);
	assert.equal(panelTabsShown(), true, 'folded tabs are on the screen');
	await t.send(click(...t.at('▸')));
	assert.match(t.rows().join('\n'), /a note/, 'the one that was shown is back');
	for (const h of added) h.remove();
	await t.h.settle(60);
	assert.equal(t.at('Console')[1], top);
	assert.equal(panelTabsShown(), false);
	t.h.unmount();
});

test('the console works under the tabs; a closed panel shows none', async () => {
	add('plan', Array.from({length: 50}, (_, i) => `step-${i}`));
	const t = await setup();
	assert.equal(panelTabsShown(), false, 'a tab does not open the panel');
	await t.send(CTRL_T);
	assert.ok(t.rows().filter(r => /step-\d/.test(r)).length <= 12);
	await t.send('hello');
	await t.send('\r');
	assert.match(t.rows().join('\n'), /hello-x/);
	assert.ok(t.rows().length <= 30);
	await t.send(CTRL_T);
	await t.h.settle(60);
	assert.equal(panelTabsShown(), false);
	t.h.unmount();
	const narrow = await setup({columns: 50, rows: 30});
	assert.equal(panelTabsShown(), false);
	await narrow.send(CTRL_T);
	assert.equal(panelTabsShown(), true, 'the console covers the chat there, and has its tabs');
	assert.ok(narrow.rows().length <= 30);
	narrow.h.unmount();
	assert.equal(panelTabsShown(), false);
});
