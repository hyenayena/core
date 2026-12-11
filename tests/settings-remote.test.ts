import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import type {SettingsTab} from '../../../src/api.js';
import {createRegistry, settingsTabs} from '../src/commands.js';
import {noopLog} from '../src/noop-log.js';
import {getPrefs, loadPrefs} from '../src/view/prefs.js';
import {settingsCalls, type RemoteTab} from '../src/view/settings-remote.js';

test('a yena app reads the service\'s tabs with their values and sets them by calls', async () => {
	let mode = 'a';
	const tab: SettingsTab = {
		title: 'Demo',
		settings: [
			{key: 'mode', label: 'Mode', options: [{value: 'a', label: 'A'}, {value: 'b', label: 'B'}], get: () => mode, set: v => void (mode = v)},
			{key: 'broken', label: 'Broken', options: [{value: 'x', label: 'X'}], get: () => Promise.reject(new Error('no disk')), set: () => {}},
			{key: 'fixed', label: 'Fixed', options: [{value: 'x', label: 'X'}], get: () => 'x', set: () => {}, readOnly: 'Set by the env'},
		],
		actions: [{key: 'add', label: 'Add…', open: () => ({}), line: 'demo new'}],
	};
	const calls = settingsCalls(() => [tab]);
	const tabs = (await calls['tabs']!(undefined)) as RemoteTab[];
	assert.deepEqual(tabs, [
		{
			title: 'Demo',
			settings: [
				{key: 'mode', label: 'Mode', options: [{value: 'a', label: 'A'}, {value: 'b', label: 'B'}], value: 'a'},
				{key: 'broken', label: 'Broken', options: [{value: 'x', label: 'X'}], error: 'no disk'},
				{key: 'fixed', label: 'Fixed', options: [{value: 'x', label: 'X'}], readOnly: 'Set by the env', value: 'x'},
			],
			actions: [{key: 'add', label: 'Add…', line: 'demo new'}],
		},
	]);
	await calls['set']!({tab: 'Demo', key: 'mode', value: 'b'});
	assert.equal(mode, 'b');
	await assert.rejects(Promise.resolve(calls['set']!({tab: 'Demo', key: 'mode', value: 'c'})), /not one of its options/);
	await assert.rejects(Promise.resolve(calls['set']!({tab: 'Demo', key: 'fixed', value: 'x'})), /Set by the env/);
	await assert.rejects(Promise.resolve(calls['set']!({tab: 'Nope', key: 'mode', value: 'a'})), /No settings tab/);
	await assert.rejects(Promise.resolve(calls['set']!({tab: 'Demo', key: 1, value: 'a'})), /Invalid settings call/);
});

test('the service\'s time zone is a text the app asks for; Appearance stays the app\'s', async () => {
	const dir = mkdtempSync(path.join(tmpdir(), 'yena-core-'));
	try {
		loadPrefs(dir);
		const registry = createRegistry([], noopLog);
		const calls = settingsCalls(() => settingsTabs(registry.commands.filter(c => c.name !== 'settings')));
		const tabs = (await calls['tabs']!(undefined)) as RemoteTab[];
		assert.ok(!tabs.some(t => t.title === 'Appearance'));
		const time = tabs.find(t => t.title === 'Time')!;
		assert.equal(time.actions[0]!.text?.label, 'Time zone');
		await calls['text']!({tab: 'Time', key: 'timeZone', value: 'Europe/Kyiv'});
		assert.equal(getPrefs().timeZone, 'Europe/Kyiv');
		await assert.rejects(Promise.resolve(calls['text']!({tab: 'Time', key: 'timeZone', value: 'Mars/Base'})), /Unknown time zone/);
		await calls['text']!({tab: 'Time', key: 'timeZone', value: ''});
		assert.equal(getPrefs().timeZone, undefined);
	} finally {
		rmSync(dir, {recursive: true, force: true});
	}
});
