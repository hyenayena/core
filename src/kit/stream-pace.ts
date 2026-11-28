import {graphemes} from '../hints/width.js';
import {FRAME_MS} from './frame-clock.js';

export const STREAM_PACE = {catchUpMs: 250, lagMs: 900, minCharsPerSec: 30, longWordChars: 24} as const;

export interface PaceConfig {
	catchUpMs: number;
	lagMs: number;
	minCharsPerSec: number;
	longWordChars: number;
}

export interface PaceArrival {
	end: number;
	at: number;
}

export interface PaceState {
	shown: number;
	credit: number;
	at: number;
	arrivals: PaceArrival[];
}

export interface PaceOptions {
	hold?: (text: string, shown: number, cut: number) => number;
	pace?: Partial<PaceConfig>;
}

const ESC = 0x1b;
const C1_CSI = 0x9b;
const BEL = 0x07;
const ESCAPE_WINDOW = 1024;
const CLUSTER_WINDOW = 128;
const MAX_CLOCK_STEP = 4 * FRAME_MS;

export function newPace(): PaceState {
	return {shown: 0, credit: 0, at: 0, arrivals: []};
}

function knownLength(s: PaceState): number {
	return s.arrivals.at(-1)?.end ?? s.shown;
}

export function paceArrive(s: PaceState, length: number, now: number): void {
	const last = knownLength(s);
	if (length === last) return;
	if (length < last) {
		s.shown = 0;
		s.credit = 0;
		s.at = now;
		s.arrivals = [{end: length, at: now}];
		return;
	}
	if (s.arrivals.length === 0) {
		s.credit = 0;
		s.at = now;
	}
	const tail = s.arrivals.at(-1);
	if (tail && now - tail.at < FRAME_MS) tail.end = length;
	else s.arrivals.push({end: length, at: now});
}

export function paceFlush(s: PaceState, length: number): number {
	s.shown = length;
	s.credit = 0;
	s.arrivals = [];
	return length;
}

export function pacePending(s: PaceState, length: number): boolean {
	return length > s.shown;
}

const isWs = (code: number): boolean => code === 32 || (code >= 9 && code <= 13);

function runEnd(text: string, from: number): number {
	let i = from;
	while (i < text.length && isWs(text.charCodeAt(i))) i++;
	return i;
}

function wordEnd(text: string, from: number): number {
	let i = from;
	while (i < text.length && !isWs(text.charCodeAt(i))) i++;
	return i;
}

function csiEnd(text: string, from: number): number {
	for (let i = from; i < text.length; i++) {
		const c = text.charCodeAt(i);
		if (c >= 0x40 && c <= 0x7e) return i + 1;
		if (c < 0x20 || c > 0x3f) return i;
	}
	return text.length + 1;
}

function escapeEnd(text: string, start: number): number {
	if (text.charCodeAt(start) === C1_CSI) return csiEnd(text, start + 1);
	if (start + 1 >= text.length) return text.length + 1;
	const next = text[start + 1]!;
	if (next === '[') return csiEnd(text, start + 2);
	if (next === ']') {
		for (let i = start + 2; i < text.length; i++) {
			const c = text.charCodeAt(i);
			if (c === BEL) return i + 1;
			if (c === ESC && text[i + 1] === '\\') return i + 2;
		}
		return text.length + 1;
	}
	return start + 2;
}

function insideEscape(text: string, at: number): {start: number; end: number} | undefined {
	for (let i = at - 1; i >= 0 && i >= at - ESCAPE_WINDOW; i--) {
		const c = text.charCodeAt(i);
		if (c !== ESC && c !== C1_CSI) continue;
		const end = escapeEnd(text, i);
		if (end > at) return {start: i, end};
	}
	return undefined;
}

function insideCluster(text: string, at: number): {start: number; end: number} | undefined {
	const from = Math.max(0, at - CLUSTER_WINDOW);
	const to = Math.min(text.length, at + CLUSTER_WINDOW);
	const low = text.charCodeAt(from);
	const base = from > 0 && low >= 0xdc00 && low <= 0xdfff ? from - 1 : from;
	let pos = base;
	for (const g of graphemes(text.slice(base, to))) {
		const end = pos + g.length;
		if (pos < at && at < end) return {start: pos, end};
		if (pos >= at) break;
		pos = end;
	}
	return undefined;
}

export function safeCut(text: string, at: number, direction: 'back' | 'forward'): number {
	let cut = Math.min(Math.max(0, at), text.length);
	for (let round = 0; round < 8; round++) {
		if (cut === 0 || cut === text.length) return cut;
		const inside = insideEscape(text, cut) ?? insideCluster(text, cut);
		if (!inside) return cut;
		cut = direction === 'back' ? inside.start : Math.min(inside.end, text.length);
	}
	return direction === 'back' ? 0 : text.length;
}

function wordCut(text: string, shown: number, target: number, longWord: number): number {
	const len = text.length;
	for (let i = Math.min(target, len); i > shown; i--) {
		if (isWs(text.charCodeAt(i - 1)) && (i === len || !isWs(text.charCodeAt(i)))) return i;
	}
	const start = runEnd(text, shown);
	if (start === len) return len;
	const end = wordEnd(text, start);
	if (end - start > longWord) {
		const cut = safeCut(text, Math.max(shown + 1, Math.min(target, end)), 'back');
		return cut > shown ? cut : safeCut(text, shown + 1, 'forward');
	}
	return end === len ? shown : runEnd(text, end);
}

export function paceStep(s: PaceState, text: string, now: number, options: PaceOptions = {}): number {
	const cfg = {...STREAM_PACE, ...options.pace};
	const len = text.length;
	while (s.arrivals.length > 0 && s.arrivals[0]!.end <= s.shown) s.arrivals.shift();
	if (s.shown >= len) {
		s.shown = len;
		s.credit = 0;
		s.at = now;
		s.arrivals = [];
		return len;
	}
	const elapsed = Math.min(Math.max(0, now - s.at), MAX_CLOCK_STEP);
	s.at = now;
	const backlog = len - s.shown;
	const rate = Math.max(cfg.minCharsPerSec / 1000, backlog / cfg.catchUpMs);
	s.credit = Math.min(s.credit + rate * elapsed, Math.max(rate * MAX_CLOCK_STEP, backlog));
	const before = s.shown;
	let cut = wordCut(text, before, before + Math.floor(s.credit), cfg.longWordChars);
	if (options.hold) cut = Math.min(len, Math.max(before, options.hold(text, before, cut)));
	cut = Math.max(before, safeCut(text, cut, 'back'));
	let forcedEnd = 0;
	for (const a of s.arrivals) {
		if (now - a.at < cfg.lagMs) break;
		forcedEnd = a.end;
	}
	let forced = false;
	if (forcedEnd > cut) {
		cut = safeCut(text, forcedEnd, 'forward');
		forced = true;
	}
	s.credit = forced || cut - before > s.credit ? 0 : s.credit - (cut - before);
	s.shown = cut;
	while (s.arrivals.length > 0 && s.arrivals[0]!.end <= s.shown) s.arrivals.shift();
	return cut;
}
