import type {Command, Logger, PrintOptions, StyledBlock} from '../../../../src/api.js';
import type {RunSource} from '../run-source.js';
import {sanitizeText} from '../hints/sanitize.js';
import {errorLines} from '../error-lines.js';
import {LineError, parseLine} from '../parse-line.js';
import {unknownCommandLines} from '../hints/typo.js';
import {glyph} from '../kit/glyphs.js';
import type {ThemeTone} from '../kit/theme.js';
import {beginSection, endSection, type PanelSection} from '../panel/sections.js';
import {isQuitLine} from '../view/keys.js';
import {newId} from './ids.js';
import type {Registry} from '../commands.js';
import type {Catalog} from '../hints/catalog.js';

export type LineRunnerScope = {
	registry: Registry;
	log: Logger;
	exit: (errorOrResult?: Error | unknown) => void;
	setSections: React.Dispatch<React.SetStateAction<PanelSection[]>>;
	catalog: Catalog;
	setHistory: React.Dispatch<React.SetStateAction<string[]>>;
	panelOpen: boolean;
	side: boolean;
	useAscii: boolean;
	togglePanel: () => boolean;
	printMain: (text: string, tone?: ThemeTone, options?: PrintOptions) => void;
	sideRef: React.RefObject<boolean>;
	printConsole: (text: string, tone?: ThemeTone, options?: PrintOptions, sectionId?: number) => void;
	printConsoleStyled: (blocks: unknown, sectionId?: number) => void;
	runCommand: (command: Command, name: string, args: string[], print: (text: string, tone?: ThemeTone, options?: PrintOptions) => void, styled: (blocks: readonly StyledBlock[]) => void, source?: RunSource) => Promise<boolean>;
};

/** Takes a typed line: finds its command and runs it. */
export function lineRunner({registry, log, exit, setSections, catalog, setHistory, panelOpen, side, useAscii, togglePanel, printMain, sideRef, printConsole, printConsoleStyled, runCommand}: LineRunnerScope) {
	const handleSubmit = async (raw: string, source?: RunSource) => {
		const line = raw.trim();
		if (isQuitLine(line)) {
			if (side && panelOpen) togglePanel();
			else exit();
			return;
		}
		const sectionId = sideRef.current ? newId() : undefined;
		if (sectionId !== undefined) setSections(prev => beginSection(prev, {id: sectionId, echo: raw}, Date.now()));
		else printMain(`${glyph('prompt', {ascii: useAscii})} ${sanitizeText(raw, 4096)}`, 'muted');
		const print = (text: string, tone?: ThemeTone, options?: PrintOptions) => printConsole(text, tone, options, sectionId);
		const printStyled = (blocks: unknown) => printConsoleStyled(blocks, sectionId);
		const end = (status: 'ok' | 'failed', note?: string) => {
			if (sectionId !== undefined) setSections(prev => endSection(prev, sectionId, status, Date.now(), note));
		};
		const failUnexpected = (error: unknown): never => {
			end('failed', error instanceof Error ? error.message : String(error));
			throw error;
		};
		let parsed: ReturnType<typeof parseLine>;
		try {
			parsed = parseLine(raw);
		} catch (error) {
			if (!(error instanceof LineError)) return failUnexpected(error);
			setHistory(prev => (prev.at(-1) === line ? prev : [...prev, line]));
			errorLines(error).forEach((text, i) => print(i === 0 ? `Error: ${text}` : `  ${text}`, 'error'));
			end('failed');
			return;
		}
		if (!parsed) {
			end('ok');
			return;
		}
		const {name, args} = parsed;

		setHistory(prev => (prev.at(-1) === line ? prev : [...prev, line]));

		let command: Command | undefined;
		try {
			// "/clan start", as the chat takes it.
			command = registry.find(name) ?? (name.startsWith('/') ? registry.find(name.slice(1)) : undefined);
		} catch (error) {
			return failUnexpected(error);
		}
		if (!command) {
			log.debug('unknown command', {unknownCommand: true});
			for (const text of unknownCommandLines(catalog, name)) print(text, 'error');
			end('failed');
			return;
		}
		try {
			end((await runCommand(command, name, args, print, printStyled, source)) ? 'ok' : 'failed');
		} catch (error) {
			return failUnexpected(error);
		}
	};

	return {handleSubmit};
}
