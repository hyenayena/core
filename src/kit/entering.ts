import {stripStyles} from '../transcript/wrap.js';
import type {SpanRow} from './boxes.js';
import {
	SGR_ATTR,
	SGR_RESET,
	THEME_TONES,
	activeTheme,
	colorDepth,
	inkTone,
	layerInk,
	layerOf,
	layerParams,
	paintTone,
	toneSgr,
	type ColorDepth,
	type Hex,
	type InkToneProps,
	type Layer,
	type Theme,
	type ThemeTone,
} from './theme.js';
import {TONE_THEME} from './types.js';

export const ENTERING_STEPS = 2;
export const HIGHLIGHT_STEPS = 3;

const WHITE: Hex = '#ffffff';
const ESC = String.fromCharCode(27);
const SGR_SEQ = new RegExp('\\u001b\\[([0-9;]{0,64})m', 'g');

type Rgb = readonly [number, number, number];

const validStep = (step: unknown, count: number): step is number => typeof step === 'number' && Number.isInteger(step) && step >= 0 && step < count;

function rgbOf(hex: Hex): Rgb {
	const n = parseInt(hex.slice(1), 16);
	return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mixRgb(from: Rgb, to: Rgb, t: number): Rgb {
	return [0, 1, 2].map(i => Math.round(from[i]! + (to[i]! - from[i]!) * t)) as unknown as Rgb;
}

function hexOf(rgb: Rgb): Hex {
	return `#${rgb.map(v => v.toString(16).padStart(2, '0')).join('')}`;
}

const mixHex = (from: Hex, to: Hex, t: number): Hex => hexOf(mixRgb(rgbOf(from), rgbOf(to), t));

const fadeShare = (step: number): number => (step + 1) / (ENTERING_STEPS + 1);

const memos = new WeakMap<Theme, Map<string, unknown>>();

function memo<T>(key: string, build: (theme: Theme) => T): T {
	const theme = activeTheme();
	let byKey = memos.get(theme);
	if (!byKey) memos.set(theme, (byKey = new Map()));
	let value = byKey.get(key) as T | undefined;
	if (value === undefined) byKey.set(key, (value = build(theme)));
	return value;
}

const sgrOf = (params: string): string => (params === '' ? '' : `${ESC}[${params}m`);

function fadeLayer(theme: Theme, tone: ThemeTone | null, step: number): Layer {
	const own: Layer = tone === null ? {} : layerOf(theme[tone], 'truecolor');
	const muted = theme.muted.truecolor.fg;
	if (muted === undefined) return own;
	return {...own, fg: own.fg === undefined ? muted : mixHex(muted, own.fg as Hex, fadeShare(step))};
}

type FadeTable = {sgr: Record<ThemeTone, string>; ink: Record<ThemeTone, Readonly<InkToneProps>>; plainSgr: string; plainInk: Readonly<InkToneProps>};

function fadeTable(depth: ColorDepth, step: number): FadeTable {
	return memo(`fade:${depth}:${step}`, theme => {
		const sgr = {} as Record<ThemeTone, string>;
		const ink = {} as Record<ThemeTone, Readonly<InkToneProps>>;
		const build = (tone: ThemeTone | null): {sgr: string; ink: Readonly<InkToneProps>} => {
			if (depth === 'truecolor') {
				const layer = fadeLayer(theme, tone, step);
				return {sgr: sgrOf(layerParams(layer, depth)), ink: Object.freeze(layerInk(layer, depth))};
			}
			const from = step === 0 ? 'muted' : tone;
			return from === null ? {sgr: '', ink: Object.freeze({})} : {sgr: toneSgr(from, depth), ink: inkTone(from, depth)};
		};
		for (const tone of THEME_TONES) ({sgr: sgr[tone], ink: ink[tone]} = build(tone));
		const plain = build(null);
		return {sgr, ink, plainSgr: plain.sgr, plainInk: plain.ink};
	});
}

export function fadeTone(tone: ThemeTone | null, step: number, depth: ColorDepth = colorDepth()): string {
	if (!validStep(step, ENTERING_STEPS) || depth === 'none') return tone === null ? '' : toneSgr(tone, depth);
	const table = fadeTable(depth, step);
	return tone === null ? table.plainSgr : table.sgr[tone];
}

export function fadeInkTone(tone: ThemeTone | null, step: number | undefined, depth: ColorDepth = colorDepth()): Readonly<InkToneProps> {
	if (!validStep(step, ENTERING_STEPS) || depth === 'none') return tone === null ? {} : inkTone(tone, depth);
	const table = fadeTable(depth, step);
	return tone === null ? table.plainInk : table.ink[tone];
}

function highlightLayer(theme: Theme, tone: ThemeTone, step: number, depth: ColorDepth): Layer {
	const own = layerOf(theme[tone], depth);
	if (depth !== 'truecolor' || own.fg === undefined) return {...own, bold: true};
	return {...own, bold: true, fg: mixHex(own.fg as Hex, WHITE, (0.5 * (HIGHLIGHT_STEPS - step)) / HIGHLIGHT_STEPS)};
}

export function highlightTone(tone: ThemeTone, step: number, depth: ColorDepth = colorDepth()): string {
	if (!validStep(step, HIGHLIGHT_STEPS) || depth === 'none') return toneSgr(tone, depth);
	const table = memo(`highlight:${depth}:${step}`, theme => {
		const t = {} as Record<ThemeTone, string>;
		for (const name of THEME_TONES) t[name] = sgrOf(layerParams(highlightLayer(theme, name, step, depth), depth));
		return t;
	});
	return table[tone];
}

function fadeSequence(params: string, muted: Rgb | undefined, share: number): string {
	const parts = params.split(';');
	const out: string[] = [];
	let fgDefault = false;
	for (let i = 0; i < parts.length; i++) {
		const p = parts[i]!;
		if (p === '' || p === '0' || p === '39') {
			fgDefault = true;
			out.push(p);
		} else if (p === '38' && parts[i + 1] === '2') {
			const rgb = parts.slice(i + 2, i + 5).map(Number);
			if (muted !== undefined && rgb.length === 3 && rgb.every(v => Number.isInteger(v) && v >= 0 && v <= 255)) {
				out.push('38', '2', ...mixRgb(muted, rgb as unknown as Rgb, share).map(String));
			} else out.push(...parts.slice(i, i + 5));
			fgDefault = false;
			i += 4;
		} else if (p === '38' || p === '48') {
			const take = parts[i + 1] === '2' ? 5 : parts[i + 1] === '5' ? 3 : 1;
			out.push(...parts.slice(i, i + take));
			if (p === '38') fgDefault = false;
			i += take - 1;
		} else {
			out.push(p);
			if ((Number(p) >= 30 && Number(p) <= 37) || (Number(p) >= 90 && Number(p) <= 97)) fgDefault = false;
		}
	}
	const seq = `${ESC}[${out.join(';')}m`;
	return fgDefault && muted !== undefined ? `${seq}${ESC}[38;2;${muted.join(';')}m` : seq;
}

export function fadeStyled(text: string, step: number | undefined, depth: ColorDepth = colorDepth()): string {
	if (!validStep(step, ENTERING_STEPS) || depth === 'none' || typeof text !== 'string' || text === '') return text;
	if (depth !== 'truecolor') return step === 0 ? paintTone(stripStyles(text), 'muted', depth) : text;
	const mutedHex = activeTheme().muted.truecolor.fg;
	if (mutedHex === undefined) return text;
	const muted = rgbOf(mutedHex);
	const share = fadeShare(step);
	return `${ESC}[38;2;${muted.join(';')}m${text.replace(SGR_SEQ, (_m, params: string) => fadeSequence(params, muted, share))}`;
}

export function paintSpanRow(row: SpanRow, depth: ColorDepth = colorDepth()): string {
	let out = '';
	for (const span of row) {
		const tone = TONE_THEME[span.tone ?? 'plain'];
		let open = span.fade !== undefined ? fadeTone(tone, span.fade, depth) : tone === null ? '' : toneSgr(tone, depth);
		if (span.bold === true) open += SGR_ATTR.bold;
		if (span.inverse === true) open += SGR_ATTR.inverse;
		out += open === '' ? span.text : `${open}${span.text}${SGR_RESET}`;
	}
	return out;
}
