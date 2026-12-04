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
