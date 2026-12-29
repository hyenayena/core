import test, {afterEach, beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import React, {useEffect, useState} from 'react';
import {Text} from 'ink';
import App from '../src/app.js';
import {panelGeometry} from '../src/app/geometry.js';
import {createRegistry} from '../src/commands.js';
import {frameClock} from '../src/kit/frame-clock.js';
import {setMotionPref} from '../src/kit/motion.js';
import {getPrefs} from '../src/view/prefs.js';
import {stringCells, stripStyles} from '../src/kit/text.js';
import {mountHarness} from './testkit.js';
import type {Command, MountControl} from '../../../src/api.js';

beforeEach(() => setMotionPref(false));
afterEach(() => setMotionPref(false));

const CTRL_T = '\x14';

function Chat({control}: {control: MountControl}) {
	const host = control.host!;
	const [width, setWidth] = useState(host.columns());
	useEffect(() => host.subscribe(() => setWidth(host.columns())), [host]);
	return <Text>{`CHAT w${width}`}</Text>;
}

function setup(size = {columns: 100, rows: 30}) {
	let control: MountControl | undefined;
	const commands: Command[] = [
		{
			name: 'chat',
			description: 'open the chat',
			autostart: true,
			run: async (_a, ctx) => {
				await ctx.mount!(c => {
					control = c;
					return <Chat control={c} />;
				});
			},
		},
	];
	const h = mountHarness(<App registry={createRegistry(commands)} />, size);
	return {h, control: () => control!};
}

const panelWidthOf = (frame: string, columns: number): number => {
	const starts = frame
		.split('\n')
		.map(row => row.indexOf('│'))
		.filter(i => i >= 0);
	return starts.length === 0 ? 0 : columns - Math.min(...starts);
};

test('a terminal resize during the console animation snaps to the final layout', async () => {
	const {h} = setup();
	await h.settle(120);
	h.press(CTRL_T);
	await h.settle(15);
	assert.ok(panelWidthOf(h.lastFrame(), 100) < 40);
	h.resize(80, 30);
	await h.settle(15);
	const final = panelGeometry(80, 30, true, getPrefs().panelShare).panelColumns;
	assert.equal(panelWidthOf(h.lastFrame(), 80), final);
	for (let t = 0; t < 400; t += 10) {
		const frame = h.lastFrame();
		assert.equal(panelWidthOf(frame, 80), final);
		for (const row of frame.split('\n')) assert.ok(stringCells(stripStyles(row)) <= 79, row);
		await h.settle(10);
	}
	h.unmount();
});

test('a resize during the closing animation leaves no gap or panel', async () => {
	const {h} = setup();
	await h.settle(120);
	h.press(CTRL_T);
	await h.settle(400);
	assert.equal(panelWidthOf(h.lastFrame(), 100), 40);
	h.press(CTRL_T);
	await h.settle(15);
	h.resize(90, 30);
	await h.settle(300);
	assert.equal(panelWidthOf(h.lastFrame(), 90), 0);
	assert.match(h.lastFrame(), /CHAT w90/);
	h.unmount();
});

test('toggling the console back and forth during the animation ends closed with the clock idle', async () => {
	const {h, control} = setup();
	await h.settle(120);
	const idle = frameClock.size();
	const host = control().host!;
	host.togglePanel?.();
	await h.settle(70);
	const mid = panelWidthOf(h.lastFrame(), 100);
	assert.ok(mid > 0 && mid < 40, String(mid));
	host.togglePanel?.();
	const seen: number[] = [];
	for (let t = 0; t < 600; t += 10) {
		seen.push(panelWidthOf(h.lastFrame(), 100));
		await h.settle(10);
	}
	assert.ok(seen.every(w => w <= 40));
	assert.equal(seen.at(-1), 0);
	assert.match(h.lastFrame(), /CHAT w100/);
	assert.equal(frameClock.size(), idle, 'no leftover frame clock subscriber');
	h.unmount();
});

test('toggling twice by key during the opening ends closed, and opening again works', async () => {
	const {h} = setup();
	await h.settle(120);
	const idle = frameClock.size();
	h.press(CTRL_T);
	await h.settle(40);
	h.press(CTRL_T);
	await h.settle(500);
	assert.equal(panelWidthOf(h.lastFrame(), 100), 0);
	assert.equal(frameClock.size(), idle);
	h.press(CTRL_T);
	await h.settle(500);
	assert.equal(panelWidthOf(h.lastFrame(), 100), 40);
	assert.equal(frameClock.size(), idle);
	h.unmount();
});
