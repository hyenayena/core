import {FRAME_MS, frameClock, type FrameClock} from './frame-clock.js';
import {reducedMotion} from './motion.js';
import {createTween, ease} from './tween.js';

export const EASED_SIZE_MS = 4 * FRAME_MS;

const whole = (n: number): number => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);

export function easedSizeSteps(from: number, to: number, durationMs = EASED_SIZE_MS, intervalMs = FRAME_MS): number[] {
	const start = whole(from);
	const end = whole(to);
	if (start === end) return [];
	if (!(durationMs > 0) || !(intervalMs > 0)) return [end];
	const tween = createTween(start, {durationMs, easing: ease, reduced: () => false});
	tween.retarget(end, 0);
	const steps: number[] = [];
	for (let t = intervalMs; ; t += intervalMs) {
		steps.push(tween.settled(t) ? end : Math.round(tween.value(t)));
		if (tween.settled(t)) return steps;
	}
}

export type EasedSize = {
	set(target: number, key?: string): void;
	shown(): number;
	target(): number;
	ceiling(): number;
	moving(): boolean;
	finish(): void;
	subscribe(fn: () => void): () => void;
};

export type EasedSizeOptions = {clock?: FrameClock; durationMs?: number; reduced?: () => boolean};

export function createEasedSize(
	initial = 0,
	{clock = frameClock, durationMs = EASED_SIZE_MS, reduced = reducedMotion}: EasedSizeOptions = {},
): EasedSize {
	const tween = createTween(whole(initial), {durationMs, easing: ease, reduced: () => false});
	const listeners = new Set<() => void>();
	let start = whole(initial);
	let lastKey: string | undefined;
	let first = true;
	let unsubscribe: (() => void) | undefined;
	let seenShown = start;
	let seenCeiling = start;

	const now = (): number => clock.tick() * clock.intervalMs;
	const moving = (): boolean => !tween.settled(now());
	const shown = (): number => {
		const value = Math.round(tween.value(now()));
		return Math.min(Math.max(value, Math.min(start, tween.target)), Math.max(start, tween.target));
	};
	const ceiling = (): number => (moving() ? Math.max(start, tween.target) : tween.target);

	const notify = (): void => {
		seenShown = shown();
		seenCeiling = ceiling();
		for (const fn of [...listeners]) {
			try {
				fn();
			} catch {
				// quiet: one listener's failure must not stop the frame for the others
			}
		}
	};
	const stop = (): void => {
		unsubscribe?.();
		unsubscribe = undefined;
	};
	const onTick = (): void => {
		if (reduced()) {
			store.finish();
			return;
		}
		const settled = !moving();
		if (settled) stop();
		if (settled || shown() !== seenShown || ceiling() !== seenCeiling) notify();
	};
	const snap = (target: number): void => {
		tween.snap(target);
		start = target;
	};

	const store: EasedSize = {
		set(raw, key) {
			const target = whole(raw);
			const keyChanged = key !== lastKey;
			lastKey = key;
			if (first || keyChanged || reduced() || !(durationMs > 0)) {
				first = false;
				if (target !== tween.target || moving()) snap(target);
				return;
			}
			if (target === tween.target) return;
			start = shown();
			tween.retarget(target, now());
			if (start === target) {
				snap(target);
				return;
			}
			unsubscribe ??= clock.subscribe(onTick);
		},
		shown,
		target: () => tween.target,
		ceiling,
		moving,
		finish() {
			const was = moving();
			snap(tween.target);
			stop();
			if (was) notify();
		},
		subscribe(fn) {
			listeners.add(fn);
			return () => {
				listeners.delete(fn);
			};
		},
	};
	return store;
}
