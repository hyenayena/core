import React from 'react';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {SettingsTab} from '../../../src/api.js';
import Settings from '../src/components/Settings.js';
import {mountHarness} from './testkit.js';

const DOWN = `${String.fromCharCode(27)}[B`;

const tabs: SettingsTab[] = [
	{
		title: 'Chat',
		settings: [
			{
				key: 'mode',
				label: 'Permission mode',
				options: [
					{value: '', label: 'Default', description: 'asks first'},
					{value: 'auto', label: 'Auto', description: 'decides itself', details: ['first point', 'second point']},
				],
				get: () => '',
				set: () => {},
			},
		],
	},
];

test("the selected option's points show under it, and only while it is selected", async () => {
	const h = mountHarness(<Settings tabs={tabs} control={{close() {}}} />);
	await h.settle();
	assert.match(h.lastFrame(), /○ Auto/);
	assert.doesNotMatch(h.lastFrame(), /first point/);
	h.press(DOWN);
	await h.settle();
	const frame = h.lastFrame();
	assert.match(frame, /› ○ Auto[^\n]*\n[^\n]*· first point[^\n]*\n[^\n]*· second point/);
	h.unmount();
});
