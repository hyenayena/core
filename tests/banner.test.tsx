import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import App from '../src/app.js';
import {createRegistry} from '../src/commands.js';
import {createBannerNotes, formatBanner} from '../src/kit/banner.js';
import {withColorDepth} from '../src/kit/theme.js';
import {mountHarness} from './testkit.js';
import type {BuildInfo, Command} from '../../../src/api.js';

const build: BuildInfo = {version: '0.1.0 · yenapi 0.11.6', modules: [{name: 'chat', version: '0.7.47'}, {name: 'task', version: '0.10.6'}]};
const plain = (s: string) => s;

test('the banner names the model for a chat, and none for the console', () => {
	withColorDepth('none', () => {
		const text = (model?: string | null) => formatBanner({build, ...(model !== undefined && {model}), columns: 100}, plain).replace(/\x1b\[[0-9;]*m/g, '');
		assert.match(text('opus'), /model opus/);
		assert.match(text(), /model default/);
		const console = text(null);
		assert.doesNotMatch(console, /model/);
		assert.match(console, /yena 0\.1\.0 · yenapi 0\.11\.6/);
		assert.match(console, /modules {2}chat 0\.7\.47 · task 0\.10\.6/);
	});
});

test('a console that starts on its own shows the banner above the welcome; one that starts a view leaves it to the view', async () => {
	const own = mountHarness(<App registry={createRegistry([])} build={build} />, {columns: 100, rows: 30});
	await own.settle(60);
	const frame = own.lastFrame();
	assert.match(frame, /yenapi 0\.11\.6/);
	assert.match(frame, /chat 0\.7\.47/);
	assert.ok(frame.indexOf('0.11.6') < frame.indexOf('type "help"'), 'the banner is above the welcome');
	own.unmount();

	const view: Command = {name: 'chat', description: 'Chat', autostart: true, run: () => {}};
	const withView = mountHarness(<App registry={createRegistry([view])} build={build} />, {columns: 100, rows: 30});
	await withView.settle(60);
	assert.doesNotMatch(withView.lastFrame(), /yenapi 0\.11\.6/);
	withView.unmount();

	const none = mountHarness(<App registry={createRegistry([])} />, {columns: 100, rows: 30});
	await none.settle(60);
	assert.doesNotMatch(none.lastFrame(), /╭/);
	none.unmount();
});

test('updates offered show in the banner across the box, and the console draws it again when one comes', async () => {
	withColorDepth('none', () => {
		const text = formatBanner({build, model: null, columns: 100, notes: [{text: 'Updates: chat 0.7.47 → 0.7.48', detail: 'Run update to install them'}]}, plain).replace(/\x1b\[[0-9;]*m/g, '');
		assert.match(text, /↑ Updates: chat 0\.7\.47 → 0\.7\.48/);
		assert.match(text, /Run update to install them/);
		assert.ok(text.split('\n').every(l => l.length <= 100), 'every row fits the box');
	});
	const notes = createBannerNotes();
	notes.add({text: 'Yena 0.1.1 is installed; it starts next time (now 0.1.0)'});
	notes.add({text: 'Yena 0.1.1 is installed; it starts next time (now 0.1.0)'});
	assert.equal(notes.get().length, 1, 'the same note once');
	const h = mountHarness(<App registry={createRegistry([])} build={build} bannerNotes={notes} />, {columns: 100, rows: 30});
	await h.settle(60);
	assert.match(h.lastFrame(), /Yena 0\.1\.1 is installed/);
	notes.add({text: 'Updates: task 0.10.6 → 0.10.7'});
	await h.settle(60);
	assert.match(h.lastFrame(), /Updates: task 0\.10\.6 → 0\.10\.7/);
	h.unmount();
});
