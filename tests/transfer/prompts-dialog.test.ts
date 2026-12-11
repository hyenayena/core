import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {CommandContext, PromptRequest} from '../../../../src/api.js';
import {createPrompts} from '../../src/transfer/prompts.js';

const inApp = (answers: (string | undefined)[], asked: PromptRequest[] = [], yes = true): CommandContext => ({
	print() {},
	clear() {},
	exit() {},
	dialog: {
		ask: async () => yes,
		prompt: async req => (asked.push(req), answers.shift()),
		edit: async () => undefined,
	},
});

test('in a yena app the export asks its password twice in hidden prompts, the code word typed back', async () => {
	const p = createPrompts({loadViews: () => Promise.reject(new Error('no views in the app'))});
	const asked: PromptRequest[] = [];
	assert.equal(p.available(inApp([])), true);
	assert.equal(await p.askNewSecret(inApp(['A password I choose', 'short', 'long enough', 'other one', 'long enough', 'long enough'], asked)), 'long enough');
	assert.deepEqual(asked.map(a => a.kind), ['choice', 'secret', 'secret', 'secret', 'secret', 'secret']);
	assert.match(asked[2]!.label, /^At least 8 characters/);
	assert.match(asked[4]!.label, /^The passwords do not match/);
	assert.equal(await p.askNewSecret(inApp(['A code word (generated, shown once)'])), '');
	assert.equal(await p.askNewSecret(inApp([undefined])), undefined);
	await assert.rejects(p.askNewSecret(inApp(['A password I choose', 'a', 'b', 'c'])), /At least 8 characters/);
	assert.equal(await p.askSecret(inApp(['pw']), 'password'), 'pw');
	assert.equal(await p.askSecret(inApp(['']), 'code'), undefined);
	const typed: PromptRequest[] = [];
	assert.equal(await p.showCodeWord(inApp(['word-word-word'], typed), 'word-word-word'), true);
	assert.deepEqual([typed[0]!.kind, typed[0]!.expect], ['typed', 'word-word-word']);
	assert.equal(await p.showCodeWord(inApp([undefined]), 'w'), false);
	assert.equal(await p.confirmApply(inApp([], [], false), 'Replace 3 files.'), false);
	assert.equal(await p.confirmApply(inApp([]), 'Replace 3 files.'), true);
});
