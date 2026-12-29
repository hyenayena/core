import type {Command, CommandBridge, CommandContext, Logger, PrintOptions, StyledBlock} from '../../../../src/api.js';
import {type RunSource, withRunSource} from '../run-source.js';
import {errorLines, errorLogFields, stackFrames} from '../error-lines.js';
import type {ThemeTone} from '../kit/theme.js';
import {runSuspended} from '../view/suspend.js';
import type {AppMouse} from './types.js';
import type {SuspendTerminal} from 'ink';

export type CommandRunnerScope = {
	log: Logger;
	mouse: AppMouse | undefined;
	input: {holdRawModeErrors(): () => unknown} | undefined;
	exit: (errorOrResult?: Error | unknown) => void;
	suspendTerminal: SuspendTerminal;
	refreshCatalog: () => void;
	copyText: (text: string) => boolean;
	printMain: (text: string, tone?: ThemeTone, options?: PrintOptions) => void;
	printMainStyled: (blocks: unknown) => void;
	mount: (fallbackPrint: (text: string) => void, onMain: () => void) => NonNullable<CommandContext['mount']>;
	clearAll: () => void;
	commandBridge: CommandBridge;
};

/** Runs a command with its context and prints its error. */
export function commandRunner({log, mouse, input, exit, suspendTerminal, refreshCatalog, copyText, printMain, printMainStyled, mount, clearAll, commandBridge}: CommandRunnerScope) {
	const makeCtx = (
		print: (text: string, tone?: ThemeTone, options?: PrintOptions) => void,
		styled: (blocks: readonly StyledBlock[]) => void,
		source?: RunSource,
	): CommandContext => {
		let ownsMain = false;
		const out = (text: string, tone?: ThemeTone, options?: PrintOptions) => (ownsMain ? printMain : print)(text, tone, options);
		const ctx: CommandContext = {
			print: (text, options) => out(text, undefined, options),
			printStyled: blocks => (ownsMain ? printMainStyled : styled)(blocks),
			clear: clearAll,
			exit,
			copyToClipboard: copyText,
			suspend: fn => runSuspended(suspendTerminal, fn, {mouse, input}),
			mount: mount(
				text => out(text),
				() => {
					ownsMain = true;
				},
			),
			commandBridge,
		};
		return source ? withRunSource(ctx, source) : ctx;
	};

	const runCommand = async (
		command: Command,
		name: string,
		args: string[],
		print: (text: string, tone?: ThemeTone, options?: PrintOptions) => void,
		styled: (blocks: readonly StyledBlock[]) => void,
		source?: RunSource,
	): Promise<boolean> => {
		try {
			await command.run(args, makeCtx(print, styled, source));
			return true;
		} catch (error) {
			const fields = errorLogFields(error);
			if (fields.kind === 'usage') log.info('command failed', {command: name, ...fields});
			else {
				const frames = stackFrames(error);
				log.warn('command failed', {command: name, ...fields, ...(frames !== undefined && {stack: frames})});
			}
			errorLines(error).forEach((text, i) => print(i === 0 ? `Error: ${text}` : `  ${text}`, 'error'));
			return false;
		} finally {
			refreshCatalog();
		}
	};

	return {runCommand};
}
