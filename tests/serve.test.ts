import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import type {Command, CommandContext, Logger, ServiceClient, ServiceHandler, ServiceIo, Yena} from '../../../src/api.js';
import {createRegistry, viaService} from '../src/commands.js';
import headless from '../src/headless.js';

const log: Logger = {error() {}, warn() {}, info() {}, debug() {}, child: () => log, addRedactor() {}};
const ctxOf = (over: Partial<CommandContext> = {}) => {
	const lines: string[] = [];
	return {lines, ctx: {print: (t: string) => void lines.push(t), clear() {}, exit() {}, ...over} as CommandContext};
};

function serviceCommand(name: string, calls: string[]): Command {
	return {
		name,
		description: name,
		autostart: true,
		service: true,
		subcommands: [{name: 'link', usage: `${name} link`, description: 'A link'}],
		run: (args, ctx) => {
			calls.push(`${name}:${args.join(' ')}${ctx.caller ? ` by ${ctx.caller}` : ''}${ctx.confirm ? ' (can ask)' : ''}`);
			ctx.print(`${name} ran`);
		},
	};
}

test('in a window with the service a service command goes there, keeps its help, and does not autostart', async () => {
	const local: string[] = [];
	const sent: unknown[] = [];
	const client: ServiceClient = {
		run: async (run, ctx) => {
			sent.push(run);
			ctx.print('from the service');
		},
	};
	const registry = createRegistry([serviceCommand('web', local), {name: 'echo2', description: 'x', run: () => void local.push('echo2')}], log, {service: client});
	const web = registry.find('web')!;
	assert.equal(web.autostart, false, 'the service starts it');
	assert.equal(registry.find('echo2')!.autostart, undefined);
	const {ctx, lines} = ctxOf({caller: 'chat-1'});
	await web.run(['link'], ctx);
	assert.deepEqual(sent, [{name: 'web', args: ['link'], caller: 'chat-1'}]);
	assert.deepEqual(lines, ['from the service']);
	assert.deepEqual(local, []);
	const help = ctxOf();
	await registry.find('web')!.run(['help'], help.ctx);
	assert.equal(sent.length, 1, 'help is answered in the window');
});

test('when the service is gone the command runs in the window; other errors are the command’s', async () => {
	const local: string[] = [];
	let error: Error = Object.assign(new Error('gone'), {code: 'ESERVICEDOWN'});
	const command = viaService(serviceCommand('doer', local), {
		run: async () => {
			throw error;
		},
	});
	await command.run(['status'], ctxOf().ctx);
	assert.deepEqual(local, ['doer:status']);
	error = new Error('Usage: doer status');
	await assert.rejects(Promise.resolve(command.run(['status'], ctxOf().ctx)), /Usage: doer status/);
	assert.equal(local.length, 1);
});

test('the service starts only the service commands and runs only those for a window', async () => {
	const calls: string[] = [];
	const other: Command = {name: 'chatty', description: 'x', autostart: true, run: () => void calls.push('chatty')};
	let handler: ServiceHandler | undefined;
	const written: string[] = [];
	const original = process.stdout.write;
	process.stdout.write = ((chunk: string | Uint8Array) => (written.push(String(chunk)), true)) as typeof process.stdout.write;
	try {
		const yena: Yena = {commands: [serviceCommand('web', calls), serviceCommand('scheduler', calls), other], dataDir: mkdtempSync(join(tmpdir(), 'core-serve-')), events: {} as never, log};
		await headless(yena, {args: [], serve: {listen: h => void (handler = h)}});
	} finally {
		process.stdout.write = original;
	}
	assert.deepEqual(calls, ['web:', 'scheduler:'], 'autostart of the service commands only');
	assert.ok(written.join('').includes('web ran'), 'their output goes to the service log');
	assert.ok(handler);

	const printed: string[] = [];
	const io: ServiceIo = {print: t => void printed.push(t), printStyled() {}, confirm: async () => true, signal: new AbortController().signal};
	await handler({name: 'web', args: ['link'], caller: 'chat-2'}, io);
	assert.equal(calls.at(-1), 'web:link by chat-2 (can ask)');
	assert.deepEqual(printed, ['web ran']);
	await assert.rejects(handler({name: 'chatty', args: []}, io), /does not run in the yena service/);
	await assert.rejects(handler({name: 'nope', args: []}, io), /does not run in the yena service/);
	assert.ok(!calls.includes('chatty'));
});

test('the service runs any console line a ui sends, as the user, and refuses a bad line with the reason', async () => {
	const calls: string[] = [];
	const other: Command = {name: 'chatty', description: 'x', run: (args, ctx) => (calls.push(`chatty:${args.join(' ')}${ctx.caller ? ' by a caller' : ''}${ctx.origin ? ` from the ${ctx.origin}` : ''}`), ctx.print('hi \u001b[31mthere'), void ctx.copyToClipboard?.('copied'))};
	let runner: import('../../../src/api.js').LineRunner | undefined;
	let catalog: import('../../../src/api.js').UiCatalogProvider | undefined;
	const original = process.stdout.write;
	process.stdout.write = (() => true) as typeof process.stdout.write;
	try {
		const yena: Yena = {commands: [other], dataDir: mkdtempSync(join(tmpdir(), 'core-serve-')), events: {} as never, log};
		await headless(yena, {args: [], serve: {listen() {}, lines: r => void (runner = r), catalog: p => void (catalog = p)}});
	} finally {
		process.stdout.write = original;
	}
	assert.ok(runner);
	const listed = catalog?.() as {name: string; complete?: unknown; index?: unknown}[];
	assert.ok(listed.some(c => c.name === 'chatty') && listed.some(c => c.name === 'help'));
	assert.ok(listed.every(c => !('complete' in c) && !('index' in c)), 'no functions or positions');
	assert.doesNotThrow(() => JSON.stringify(listed));
	const printed: string[] = [];
	const clips: string[] = [];
	const io = {print: (t: string) => void printed.push(t), printStyled() {}, signal: new AbortController().signal, copyToClipboard: (t: string) => (clips.push(t), true)};
	await runner('chatty a "b c"', io);
	assert.deepEqual(calls, ['chatty:a b c from the ui']);
	assert.equal(printed.length, 1);
	assert.doesNotMatch(printed[0] as string, /\u001b/, 'control characters are cleaned');
	assert.deepEqual(clips, ['copied']);
	await assert.rejects(runner('nope', io), (e: Error & {exitCode?: number}) => e.exitCode === 2 && /nope/.test(e.message));
	await assert.rejects(runner('', io), /empty/);
	await assert.rejects(runner('chatty \u0007', io), /control or formatting/);
});

test('a reload swap puts the new commands where the old stood and starts a new service command', async () => {
	const {serve} = await import('../src/serve.js');
	const calls: string[] = [];
	const plain = (name: string): Command => ({name, description: name, run: () => void calls.push(name)});
	const oldWeb = serviceCommand('web', calls);
	const registry = createRegistry([plain('a'), oldWeb, plain('b')], log);
	let swap: ((removed: readonly Command[], added: readonly Command[]) => Promise<void>) | undefined;
	await serve({registry, catalog: () => ({commands: [], byName: new Map()}), log, listen() {}, write() {}, swap: s => void (swap = s)});
	assert.deepEqual(calls, ['web:']);
	const newWeb = serviceCommand('web', calls);
	await swap!([oldWeb], [newWeb, plain('c')]);
	const names = registry.commands.map(c => c.name);
	assert.deepEqual(names.slice(names.indexOf('a'), names.indexOf('b') + 1), ['a', 'web', 'c', 'b']);
	assert.equal(registry.find('web')?.subcommands, newWeb.subcommands);
	assert.deepEqual(calls, ['web:', 'web:'], 'the new web started');
	// Commands that replace none go where the extra ones end.
	const d = plain('d');
	await swap!([], [d]);
	const after = registry.commands.map(c => c.name);
	assert.equal(after[after.indexOf('b') + 1], 'd');
	await swap!([d], []);
	assert.equal(registry.find('d'), undefined);
});
