import type {Command, CommandContext, CommandSwap, LineRunner, Logger, ServiceHandler, StyledBlock, UiCatalogProvider} from '../../../src/api.js';
import {createCommandBridge} from './agent/bridge.js';
import {isServiceCommand, type Registry} from './commands.js';
import {errorLogFields} from './error-lines.js';
import type {Catalog} from './hints/catalog.js';
import {sanitizeBlock} from './hints/sanitize.js';
import {commandError} from './kit/command-error.js';
import {plainLines} from './kit/styled.js';
import {resolveLine} from './resolve-line.js';
import {getPrefs} from './view/prefs.js';

export type ServeDeps = {
	registry: Registry;
	catalog: () => Catalog;
	log: Logger;
	listen: (handler: ServiceHandler) => void;
	/** The host's ui link: it runs any console line a paired ui sends, as the user. */
	lines?: (runner: LineRunner) => void;
	/** The host's ui link asks for the catalogue (help and completion in the yena app). */
	exposeCatalog?: (provider: UiCatalogProvider) => void;
	/** The host reloads modules: their old commands leave the registry and the new ones are started like at the start. */
	swap?: (swap: CommandSwap) => void;
	// Where the service's own output goes (its log on stdout: ./yenapi logs).
	write?: (line: string) => void;
};

/**
 * The background service: starts the service commands (web, doer, scheduler: their autostart) and runs the ones
 * the windows send. Only service commands run here; every other command stays in the window that typed it.
 */
export async function serve(deps: ServeDeps): Promise<void> {
	const {registry, log} = deps;
	const write = deps.write ?? ((line: string) => void process.stdout.write(`${line}\n`));
	const print = (text: unknown) => write(sanitizeBlock(typeof text === 'string' ? text : String(text)));
	const printStyled = (blocks: readonly StyledBlock[]) => {
		for (const line of plainLines(blocks)) write(line);
	};
	const bridge = createCommandBridge({
		find: name => registry.find(name),
		catalog: deps.catalog,
		mode: () => getPrefs().agentCommands,
		tee() {},
		clear() {},
		exit() {},
		log,
	});
	const base: CommandContext = {print, printStyled, clear() {}, exit() {}, commandBridge: bridge};

	const autostart = async (commands: readonly Command[]): Promise<void> => {
		for (const command of commands) {
			let name = 'unknown';
			try {
				if (!isServiceCommand(command) || command.autostart !== true || typeof command.run !== 'function') continue;
				name = String(command.name);
				await command.run([], base);
				log.info('service command started', {command: name});
			} catch (error) {
				log.warn('service command failed to start', {command: name, ...errorLogFields(error)});
				print(`Warning: ${name} did not start: ${error instanceof Error ? error.message : String(error)}`);
			}
		}
	};
	await autostart(registry.commands);
	deps.swap?.(async (removed, added) => {
		await autostart(registry.replace(removed, added));
	});

	deps.listen(async (run, io) => {
		const command: Command | undefined = registry.find(run.name);
		if (!command || !isServiceCommand(command)) throw commandError('not-found', `"${run.name.slice(0, 64)}" does not run in the yena service`);
		await command.run(run.args, {
			print: text => io.print(String(text)),
			printStyled: io.printStyled,
			clear() {},
			exit() {},
			signal: io.signal,
			commandBridge: bridge,
			...(run.caller !== undefined && {caller: run.caller}),
			...(io.confirm && {confirm: io.confirm}),
		});
	});

	deps.exposeCatalog?.(() => deps.catalog().commands.map(({complete: _complete, index: _index, ...rest}) => rest));

	deps.lines?.(async (line, io) => {
		const {command, args} = resolveLine(line, deps.registry, deps.catalog);
		const started = Date.now();
		const name = String(command.name);
		try {
			await command.run(args, {
				print: text => io.print(sanitizeBlock(typeof text === 'string' ? text : String(text))),
				printStyled: io.printStyled,
				clear() {},
				exit() {},
				signal: io.signal,
				commandBridge: bridge,
				origin: 'ui',
				...(io.copyToClipboard && {copyToClipboard: io.copyToClipboard}),
				...(io.terminal && {terminal: io.terminal}),
				...(io.dialog && {dialog: io.dialog}),
				...(io.view && {view: io.view}),
			});
			log.info('ui command', {command: name, status: 'ok', ms: Date.now() - started});
		} catch (error) {
			log.info('ui command', {command: name, status: 'error', ms: Date.now() - started, ...errorLogFields(error)});
			throw error;
		}
	});
}
