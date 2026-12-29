import type {CommandContext, HeadlessMain} from '../../../src/api.js';
import {createCommandBridge} from './agent/bridge.js';
import {errorLogFields} from './error-lines.js';
import {createRegistry, settingsTabs} from './commands.js';
import {settingsCalls} from './view/settings-remote.js';
import {resolveLine} from './resolve-line.js';
import {serve} from './serve.js';
import {buildCatalog} from './hints/catalog.js';
import {completionLines} from './hints/catalog-lines.js';
import {walkPath} from './hints/path.js';
import {sanitizeBlock} from './hints/sanitize.js';
import {plainLines} from './kit/styled.js';
import {joinWords} from './parse-line.js';
import {getPrefs, loadPrefs} from './view/prefs.js';

const headless: HeadlessMain = async (yena, request) => {
	const registry = createRegistry(yena.commands, yena.log, {
		transfer: {modules: yena.modules, build: yena.build, dataDir: yena.dataDir, log: yena.log},
		...(yena.service && {service: yena.service}),
	});
	const catalog = () => buildCatalog(registry.commands);
	if (request.catalog) {
		const lines = completionLines(catalog());
		if (lines.length > 0) process.stdout.write(`${lines.join('\n')}\n`);
		return;
	}
	loadPrefs(yena.dataDir);
	if (request.serve) {
		// A yena app's settings: every tab but Appearance (the app's own).
		yena.registerUi?.(settingsCalls(() => settingsTabs(registry.commands.filter(c => c.name !== 'settings'))));
		return serve({
			registry,
			catalog,
			log: yena.log,
			listen: request.serve.listen,
			...(request.serve.lines && {lines: request.serve.lines}),
			...(request.serve.catalog && {exposeCatalog: request.serve.catalog}),
			...(request.serve.swap && {swap: request.serve.swap}),
		});
	}

	const resolved = resolveLine(joinWords(request.args), registry, catalog);
	const {command} = resolved;
	const parsed = {name: resolved.name, args: resolved.args};

	const print = (text: unknown) => {
		process.stdout.write(`${sanitizeBlock(typeof text === 'string' ? text : String(text))}\n`);
	};
	const ctx: CommandContext = {
		print,
		printStyled: blocks => {
			const lines = plainLines(blocks);
			if (lines.length > 0) process.stdout.write(`${lines.join('\n')}\n`);
		},
		clear() {},
		exit() {},
		headless: true,
		suspend: fn => Promise.resolve().then(fn),
		commandBridge: createCommandBridge({
			find: name => registry.find(name),
			catalog,
			mode: () => getPrefs().agentCommands,
			tee() {},
			clear() {},
			exit() {},
			log: yena.log,
		}),
	};

	const catalogCommand = catalog().byName.get(parsed.name);
	const subPath = catalogCommand ? walkPath(catalogCommand, parsed.args).path.map(s => s.name).join(' ') : '';
	const started = Date.now();
	const done = (status: 'ok' | 'error', error?: unknown) => {
		try {
			yena.log.info('headless command', {
				command: catalogCommand?.name ?? 'unknown',
				...(subPath !== '' && {subcommand: subPath}),
				status,
				ms: Date.now() - started,
				...(status === 'error' && errorLogFields(error)),
			});
		} catch {
			// quiet: the logger itself failed
		}
	};
	try {
		await command.run(parsed.args, ctx);
	} catch (error) {
		done('error', error);
		throw error;
	}
	done('ok');
};

export default headless;
