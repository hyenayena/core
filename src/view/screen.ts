import {graphemes, stringCells} from '../hints/width.js';

const ESC = String.fromCharCode(27);
const ENTER = `${ESC}[?1049h`;
const LEAVE = `${ESC}[?1049l`;
const NO_WRAP = `${ESC}[?7l`;
const WRAP = `${ESC}[?7h`;
// What makes one emoji of several characters: VS16, a joiner, a keycap, a skin tone.
const JOINED = /[\ufe0f\u200d\u20e3]|\ud83c[\udffb-\udfff]/;

/**
 * Terminals disagree on the width of emoji made of several characters: macOS Terminal draws `⚠️` one cell wide, a
 * family eight, where Ink counts two. One such glyph shifts the rest of its row, and a full row wraps and pushes the
 * rows below it. So its first character goes out alone, with spaces up to the counted width.
 */
export function steadyGlyphs(text: string): string {
	if (!JOINED.test(text)) return text;
	let out = '';
	for (const g of graphemes(text)) {
		if (g.length === 1 || !JOINED.test(g)) {
			out += g;
			continue;
		}
		const base = String.fromCodePoint(g.codePointAt(0)!);
		// A tone or a joiner on its own is drawn as it is.
		if (base === g) out += g;
		else out += base + ' '.repeat(Math.max(0, stringCells(g) - stringCells(base)));
	}
	return out;
}

/** What goes to the terminal: no line wrap while the full screen shows, so a row can never push the ones below it. */
export function screenText(text: string): string {
	return steadyGlyphs(text).replaceAll(ENTER, ENTER + NO_WRAP).replaceAll(LEAVE, WRAP + LEAVE);
}

/** The terminal's output as Ink gets it: everything passes to `stdout`, the text through `screenText`. */
export function createScreen<T extends NodeJS.WriteStream>(stdout: T): T {
	const write = (chunk: unknown, ...rest: unknown[]): boolean =>
		(stdout.write as (...args: unknown[]) => boolean).call(stdout, typeof chunk === 'string' ? screenText(chunk) : chunk, ...rest);
	return new Proxy(stdout, {
		get(target, key) {
			if (key === 'write') return write;
			const value: unknown = Reflect.get(target, key, target);
			return typeof value === 'function' ? value.bind(target) : value;
		},
		set: (target, key, value) => Reflect.set(target, key, value, target),
	});
}
