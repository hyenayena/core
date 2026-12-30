import type {
	AgentPolicy,
	Command,
	CommandBridge,
	CommandContext,
	CommandInfo,
	CommandInfoSub,
	CommandRunRequest,
	CommandRunResult,
	CommandRunStatus,
	Logger,
	MountControl,
	UiElement,
} from '../../../../src/api.js';
import type {Catalog, CatalogCommand, CatalogSub} from '../hints/catalog.js';
import {policyOf, walkPath} from '../hints/path.js';
import {sanitizeBlock, sanitizeText, sanitizeToken} from '../hints/sanitize.js';
import {unknownCommandLines} from '../hints/typo.js';
import {errorLines, errorLogFields} from '../error-lines.js';
import {BUFFERED_OUTPUT_CHARS, BUFFERED_OUTPUT_LINES, createCapture} from './capture.js';
import {normalizeStyled, plainLines, type NormalStyled} from '../kit/styled.js';
import type {ThemeTone} from '../kit/theme.js';
import {LineError, parseLine} from '../parse-line.js';
import {isQuitLine} from '../view/keys.js';
import type {AgentMode} from '../view/prefs.js';

export const MAX_LINE = 4096;
export const BUFFERED_CALLER = 'yena';
export {MAX_OUTPUT_CHARS, MAX_OUTPUT_LINES} from './capture.js';
export const DEFAULT_TIMEOUT_MS = 60_000;
export const MIN_TIMEOUT_MS = 1_000;
export const MAX_TIMEOUT_MS = 600_000;

const UNSAFE_LINE = new RegExp('[\\p{Cc}\\p{Cf}]', 'u');

export const hasUnsafeChars = (line: string): boolean => UNSAFE_LINE.test(line);

export type AgentViewHandle = {done: Promise<void>; close: () => void};

export type BridgeSection = {
	tee: (text: string, tone?: ThemeTone) => void;
	teeStyled?: (blocks: NormalStyled) => void;
	end: (status: 'ok' | 'failed', note?: string) => void;
};

export type BridgeDeps = {
	find: (name: string) => Command | undefined;
	catalog: () => Catalog;
	mode: () => AgentMode;
	tee: (text: string, tone?: ThemeTone) => void;
	teeStyled?: (blocks: NormalStyled) => void;
	section?: (start: {line: string; caller: string}) => BridgeSection | undefined;
	clear: () => void;
	exit: () => void;
	mountView?: (build: (control: MountControl) => UiElement, print: (text: string) => void) => AgentViewHandle;
	afterRun?: () => void;
	beforeRun?: () => void;
	endRun?: () => void;
	log: Logger;
	now?: () => number;
};

type Resolved = {policy: AgentPolicy; subcommand?: string};

function resolvePolicy(cmd: CatalogCommand | undefined, args: readonly string[]): Resolved {
	if (!cmd) return {policy: 'confirm'};
	const {path} = walkPath(cmd, args);
	const resolved: Resolved = {policy: policyOf(cmd, path)};
	if (path.length > 0) resolved.subcommand = path.map(s => s.name).join(' ');
	return resolved;
}

const effective = (policy: AgentPolicy, mode: AgentMode): AgentPolicy => (mode === 'ask' && policy === 'safe' ? 'confirm' : policy);

const clampTimeout = (ms: number | undefined): number =>
	typeof ms === 'number' && Number.isFinite(ms) ? Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, Math.floor(ms))) : DEFAULT_TIMEOUT_MS;

export function createCommandBridge(deps: BridgeDeps): CommandBridge {
	const now = deps.now ?? Date.now;
	let busy = false;

	const list = (): CommandInfo[] => {
		const mode = deps.mode();
		if (mode === 'off') return [];
		return deps.catalog().commands.map(cmd => {
			const subsOf = (subs: readonly CatalogSub[], inherited: AgentPolicy): CommandInfoSub[] =>
				subs.map(s => {
					const own = s.agent ?? inherited;
					const sub: CommandInfoSub = {
						name: s.name,
						aliases: [...s.aliases],
						usage: s.usage,
						description: s.description,
						policy: effective(own, mode),
					};
					if (s.subs.length > 0) sub.subcommands = subsOf(s.subs, own);
					return sub;
				});
			const info: CommandInfo = {
				name: cmd.name,
				description: cmd.description,
				policy: effective(cmd.agent, mode),
				subcommands: subsOf(cmd.subs, cmd.agent),
			};
			if (cmd.usage !== undefined) info.usage = cmd.usage;
			return info;
		});
	};

	const run = async (req: CommandRunRequest): Promise<CommandRunResult> => {
		const started = now();
		const caller = sanitizeToken(typeof req?.caller === 'string' ? req.caller : '', 40) || 'agent';
		const meta: {command?: string; subcommand?: string; policy?: AgentPolicy; confirmed?: boolean} = {};
		let outputChars = 0;
		const output = createCapture(caller === BUFFERED_CALLER ? {chars: BUFFERED_OUTPUT_CHARS, lines: BUFFERED_OUTPUT_LINES} : undefined);
		let mounted = false;
		let viewForced = false;
		let running = false;
		let section: BridgeSection | undefined;

		const finish = (status: CommandRunStatus, text = '', reason?: string, error?: unknown): CommandRunResult => {
			outputChars = text.length;
			const truncated = output.truncated;
			const result: CommandRunResult = {status, output: text, truncated, ms: Math.max(0, now() - started)};
			if (reason !== undefined) result.reason = reason;
			if (status !== 'off') {
				try {
					const fields = status === 'error' ? errorLogFields(error) : undefined;
					deps.log[status === 'ok' || fields?.kind === 'usage' ? 'info' : 'warn']('agent command', {
						caller,
						...(meta.command !== undefined && {command: meta.command}),
						...(meta.subcommand !== undefined && {subcommand: meta.subcommand}),
						...(meta.policy !== undefined && {policy: meta.policy}),
						status,
						...(meta.confirmed !== undefined && {confirmed: meta.confirmed}),
						ms: result.ms,
						outputChars,
						truncated,
						...(mounted && {mounted: true}),
						...(viewForced && {viewForced: true}),
						...fields,
					});
				} catch {
					// quiet: the logger itself failed
				}
			}
			const failedNote =
				status !== 'ok' && status !== 'off'
					? `${meta.command ?? 'command'}: ${status}${reason === undefined ? '' : ` (${sanitizeText(reason, 200)})`}`
					: undefined;
			if (section) {
				const open = section;
				section = undefined;
				try {
					if (failedNote === undefined) open.end('ok');
					else open.end('failed', failedNote);
				} catch (err) {
					deps.log.debug('command section not closed', {err});
				}
			} else if (failedNote !== undefined) {
				safeTee(`[${caller}] ${failedNote}`, 'muted');
			}
			if (running) {
				running = false;
				try {
					deps.endRun?.();
				} catch (err) {
					deps.log.warn('end of an agent command not handled', {err});
				}
			}
			return result;
		};

		const safeTee = (text: string, tone?: ThemeTone) => {
			try {
				(section ?? deps).tee(text, tone);
			} catch (err) {
				deps.log.debug('command line not shown', {err});
			}
		};

		try {
			const mode = deps.mode();
			if (mode === 'off') return finish('off', '', 'agent commands are turned off in the settings');

			const raw = req?.line;
			if (typeof raw !== 'string') return finish('invalid', '', 'the line must be a string');
			const echo = sanitizeText(raw, MAX_LINE);
			try {
				section = deps.section?.({line: echo, caller});
			} catch (err) {
				deps.log.debug('command section not opened', {err});
			}
			if (!section) safeTee(`[${caller}] > ${echo}`, 'accent');
			if (raw.trim() === '') return finish('invalid', '', 'the line is empty');
			if (raw.length > MAX_LINE) return finish('invalid', '', `the line is longer than ${MAX_LINE} characters`);
			if (hasUnsafeChars(raw)) return finish('invalid', '', 'the line contains control or formatting characters');
			let parsed: ReturnType<typeof parseLine>;
			try {
				parsed = parseLine(raw);
			} catch (error) {
				if (!(error instanceof LineError)) throw error;
				return finish('invalid', '', error.message.charAt(0).toLowerCase() + error.message.slice(1));
			}
			if (!parsed || isQuitLine(parsed.line)) return finish('invalid', '', 'the line is not a runnable command');

			const catalog = deps.catalog();
			const command = deps.find(parsed.name);
			if (!command) {
				const [unknown, hint] = unknownCommandLines(catalog, parsed.name);
				return finish('unknown', '', hint === undefined ? unknown : `${unknown}. ${hint}`);
			}
			const catalogCommand = catalog.byName.get(parsed.name);
			if (catalogCommand) meta.command = catalogCommand.name;
			const resolved = resolvePolicy(catalogCommand, parsed.args);
			if (resolved.subcommand !== undefined) meta.subcommand = resolved.subcommand;
			const policy = effective(resolved.policy, mode);
			meta.policy = policy;

			if (policy === 'deny') return finish('denied', '', 'this command is not available to assistants');

			const signal = req.signal;
			if (signal?.aborted) return finish('aborted');
			if (busy) return finish('busy', '', 'another assistant command is still running');

			if (policy === 'confirm') {
				if (typeof req.confirm !== 'function') {
					meta.confirmed = false;
					return finish('declined', '', 'this caller cannot ask the user');
				}
				let answer: boolean | 'aborted';
				try {
					answer = await raceAbort(
						req.confirm({
							line: parsed.line,
							command: meta.command ?? parsed.name,
							...(meta.subcommand !== undefined && {subcommand: meta.subcommand}),
							caller,
						}),
						signal,
					);
				} catch {
					answer = false;
				}
				if (answer === 'aborted') return finish('aborted');
				meta.confirmed = answer === true;
				if (!meta.confirmed) return finish('declined', '', 'the user declined');
				if (busy) return finish('busy', '', 'another assistant command is still running');
			}

			busy = true;
			running = true;
			try {
				deps.beforeRun?.();
			} catch (err) {
				deps.log.warn('start of an agent command not handled', {err});
			}
			const controller = new AbortController();
			const budget = createBudget(clampTimeout(req.timeoutMs));
			let capturing = true;
			let ended = false;
			const views = new Set<AgentViewHandle>();

			const closeViews = (forced: boolean) => {
				if (forced && views.size > 0) viewForced = true;
				for (const handle of [...views]) {
					try {
						handle.close();
					} catch {
						// quiet: a view that is closed already
					}
				}
			};

			const capture = (text: string) => {
				for (const line of text.split('\n')) output.push(line);
			};

			const ctx: CommandContext = {
				print: text => {
					const clean = sanitizeBlock(typeof text === 'string' ? text : String(text));
					safeTee(clean);
					if (capturing) capture(clean);
				},
				printStyled: blocks => {
					const styled = normalizeStyled(blocks);
					const plain = plainLines(styled).join('\n');
					const teeStyled = section?.teeStyled ?? (section ? undefined : deps.teeStyled);
					if (teeStyled) {
						try {
							teeStyled(styled);
						} catch (err) {
							deps.log.debug('command output not shown', {err});
						}
					} else if (plain !== '') safeTee(plain);
					if (capturing && plain !== '') capture(plain);
				},
				clear: deps.clear,
				exit: deps.exit,
				signal: controller.signal,
				caller,
				confirm: async question => {
					const ask = req.confirm;
					if (typeof ask !== 'function' || ended || controller.signal.aborted) return false;
					const answered = budget.hold();
					try {
						const answer = await raceAbort(
							ask({
								line: parsed.line,
								command: meta.command ?? parsed.name,
								...(meta.subcommand !== undefined && {subcommand: meta.subcommand}),
								caller,
								question: sanitizeText(String(question), 600),
							}),
							controller.signal,
						);
						return answer === true;
					} catch {
						return false;
					} finally {
						answered();
					}
				},
			};

			const mountView = deps.mountView;
			if (mountView) {
				ctx.mount = (build, options) => {
					if (ended) return Promise.reject(new Error('The assistant command has ended'));
					if (typeof build !== 'function') return Promise.reject(new Error('A view needs a build function'));
					let panel = false;
					try {
						panel = options?.target === 'panel';
					} catch {
						// quiet: a command's object may throw on any read
					}
					if (!panel) return Promise.reject(new Error('Assistant commands can only show views in the console panel'));
					let handle: AgentViewHandle;
					try {
						handle = mountView(build, ctx.print);
					} catch (error) {
						return Promise.reject(error instanceof Error ? error : new Error(String(error)));
					}
					views.add(handle);
					mounted = true;
					const cleanup = () => void views.delete(handle);
					handle.done.then(cleanup, cleanup);
					return handle.done;
				};
			}

			let failure: string[] | undefined;
			let thrown: unknown;
			const execution = Promise.resolve()
				.then(() => command.run(parsed.args, ctx))
				.then(
					() => undefined,
					(error: unknown) => {
						thrown = error;
						failure = errorLines(error);
					},
				)
				.finally(() => {
					ended = true;
					closeViews(true);
					busy = false;
					try {
						deps.afterRun?.();
					} catch (err) {
						deps.log.warn('agent command not followed up', {err});
					}
				});

			const outcome = await raceRun(execution, budget, signal);
			capturing = false;
			if (outcome !== 'done') {
				ended = true;
				controller.abort();
				closeViews(true);
				return finish(outcome, output.text());
			}
			if (failure) {
				const shown = failure.map((text, i) => (i === 0 ? `Error: ${text}` : `  ${text}`));
				// Muted, not red: the assistant's wrong call is its to fix, and red reads to the user as something broken.
				for (const text of shown) safeTee(text, 'muted');
				capture(shown.join('\n'));
				capturing = false;
				return finish('error', output.text(), failure[0], thrown);
			}
			return finish('ok', output.text());
		} catch (error) {
			return finish('error', '', sanitizeText(error instanceof Error ? error.message : String(error), 200), error);
		}
	};

	return {list, run};
}

function raceAbort<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T | 'aborted'> {
	if (!signal) return promise;
	return new Promise((resolve, reject) => {
		const onAbort = () => resolve('aborted');
		signal.addEventListener('abort', onAbort, {once: true});
		promise.then(
			v => {
				signal.removeEventListener('abort', onAbort);
				resolve(v);
			},
			e => {
				signal.removeEventListener('abort', onAbort);
				reject(e);
			},
		);
	});
}

type Budget = {start(onEnd: () => void): void; stop(): void; hold(): () => void};

/** The time a command may take. It stands still while the user is asked: they may answer hours later. */
function createBudget(timeoutMs: number): Budget {
	let left = timeoutMs;
	let held = 0;
	let since = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let end: (() => void) | undefined;
	const go = (): void => {
		if (!end || held > 0) return;
		since = performance.now();
		timer = setTimeout(end, left);
	};
	const pause = (): void => {
		if (timer === undefined) return;
		clearTimeout(timer);
		timer = undefined;
		left = Math.max(0, left - (performance.now() - since));
	};
	return {
		start(onEnd) {
			end = onEnd;
			go();
		},
		stop() {
			pause();
			end = undefined;
		},
		hold() {
			held++;
			pause();
			let over = false;
			return () => {
				if (over) return;
				over = true;
				held--;
				go();
			};
		},
	};
}

function raceRun(execution: Promise<void>, budget: Budget, signal: AbortSignal | undefined): Promise<'done' | 'timeout' | 'aborted'> {
	return new Promise(resolve => {
		const onAbort = () => finish('aborted');
		const finish = (v: 'done' | 'timeout' | 'aborted') => {
			budget.stop();
			signal?.removeEventListener('abort', onAbort);
			resolve(v);
		};
		if (signal?.aborted) return finish('aborted');
		signal?.addEventListener('abort', onAbort, {once: true});
		budget.start(() => finish('timeout'));
		void execution.then(() => finish('done'));
	});
}
