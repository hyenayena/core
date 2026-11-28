import {FRAME_MS, frameClock, type FrameClock} from './frame-clock.js';
import {reducedMotion} from './motion.js';
import {createTween, ease} from './tween.js';

export const SCROLL_EASE_MS = 3 * FRAME_MS;
export const WHEEL_BURST_MS = 80;
export const WHEEL_MAX_ROWS = 6;

export const wheelBurstRows = (streak: number, maxRows = WHEEL_MAX_ROWS): number =>
	Math.max(1, Math.min(maxRows, 1 + Math.floor(Math.max(0, streak) / 2)));

export type WheelAccelOptions = {now?: () => number; reduced?: () => boolean; burstMs?: number; maxRows?: number};

export type WheelAccel = {
	rows(direction: 1 | -1, key?: string): number;
	reset(): void;
};

export function createWheelAccel({now = Date.now, reduced = reducedMotion, burstMs = WHEEL_BURST_MS, maxRows = WHEEL_MAX_ROWS}: WheelAccelOptions = {}): WheelAccel {
	let streak = 0;
	let lastAt = Number.NEGATIVE_INFINITY;
	let lastDirection = 0;
	let lastKey: string | undefined;
	return {
		rows(direction, key) {
			if (reduced()) return 1;
			const at = now();
			const continues = direction === lastDirection && key === lastKey && at - lastAt <= burstMs;
			streak = continues ? streak + 1 : 0;
			lastAt = at;
			lastDirection = direction;
			lastKey = key;
			return wheelBurstRows(streak, maxRows);
		},
		reset() {
			streak = 0;
			lastAt = Number.NEGATIVE_INFINITY;
			lastDirection = 0;
			lastKey = undefined;
		},
	};
}

export type ScrollEase = {
	by(rows: number): void;
	finish(): void;
	cancel(): void;
	moving(): boolean;
	remaining(): number;
};

export type ScrollEaseOptions = {clock?: FrameClock; durationMs?: number; reduced?: () => boolean};

export function createScrollEase(
	apply: (rows: number, last: boolean) => boolean,
	{clock = frameClock, durationMs = SCROLL_EASE_MS, reduced = reducedMotion}: ScrollEaseOptions = {},
): ScrollEase {
	const tween = createTween(0, {durationMs, easing: ease, reduced: () => false});
	let total = 0;
	let applied = 0;
	let unsubscribe: (() => void) | undefined;

	const now = (): number => clock.tick() * clock.intervalMs;
	const reset = (): void => {
		total = 0;
		applied = 0;
		tween.snap(0);
		unsubscribe?.();
		unsubscribe = undefined;
	};
	const step = (): void => {
		const at = now();
		const goal = tween.settled(at) ? total : Math.round(tween.value(at));
		const left = total - applied;
		const rows = left > 0 ? Math.min(left, Math.max(0, goal - applied)) : Math.max(left, Math.min(0, goal - applied));
		if (rows !== 0) {
			applied += rows;
			const last = applied === total;
			if (!apply(rows, last)) {
				reset();
				return;
			}
		}
		if (applied === total) reset();
	};
	const onTick = (): void => {
		if (reduced()) store.finish();
		else step();
	};

	const store: ScrollEase = {
		by(raw) {
			const rows = Math.trunc(raw);
			if (!Number.isFinite(rows) || rows === 0) return;
			if (reduced() || !(durationMs > 0)) {
				const pending = total - applied;
				reset();
				apply(rows + pending, true);
				return;
			}
			if (applied === total) {
				total = rows;
				applied = 0;
				tween.snap(0);
				tween.retarget(total, now() - clock.intervalMs);
				unsubscribe ??= clock.subscribe(onTick);
				step();
				return;
			}
			total += rows;
			tween.retarget(total, now());
		},
		finish() {
			const rows = total - applied;
			if (rows === 0) return;
			reset();
			apply(rows, true);
		},
		cancel: reset,
		moving: () => applied !== total,
		remaining: () => total - applied,
	};
	return store;
}

export function scrollEaseSteps(rows: number, durationMs = SCROLL_EASE_MS, intervalMs = FRAME_MS): number[] {
	const total = Math.trunc(rows);
	if (!Number.isFinite(total) || total === 0) return [];
	if (!(durationMs > 0) || !(intervalMs > 0)) return [total];
	const tween = createTween(0, {durationMs, easing: ease, reduced: () => false});
	tween.retarget(total, -intervalMs);
	const steps: number[] = [];
	let applied = 0;
	for (let t = 0; ; t += intervalMs) {
		const goal = tween.settled(t) ? total : Math.round(tween.value(t));
		steps.push(goal - applied);
		applied = goal;
		if (applied === total) return steps;
	}
}
