import type {FocusDirection} from '../../../../src/api.js';

type KeyLike = {ctrl?: boolean; shift?: boolean; meta?: boolean; leftArrow?: boolean; rightArrow?: boolean};

export function isConsoleToggle(input: string, key?: KeyLike): boolean {
	return input === '§' || (Boolean(key?.ctrl) && input === 't');
}

export function focusMove(key?: KeyLike): FocusDirection | undefined {
	if (!key?.shift || key.ctrl || key.meta) return undefined;
	return key.leftArrow ? 'left' : key.rightArrow ? 'right' : undefined;
}

// Shows the last copied text on the plain terminal, for terminals the copy does not reach.
export const isShowCopied = (input: string, key?: KeyLike): boolean => Boolean(key?.ctrl) && input === 'x';

/** The next tab over the console; after the last one they fold. */
export const isTabKey = (input: string, key?: KeyLike): boolean => Boolean(key?.ctrl) && input === 'n';

export const isHostKey = (input: string, key?: KeyLike): boolean => isTabKey(input, key) || isConsoleToggle(input, key) || focusMove(key) !== undefined || isShowCopied(input, key);

const QUIT_LINES = new Set([':q', ':q!']);

export const isQuitLine = (line: string): boolean => QUIT_LINES.has(line.trim());

export const isFoldToggle = (input: string, key?: KeyLike): boolean => Boolean(key?.ctrl) && input === 'o';
