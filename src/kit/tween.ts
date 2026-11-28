import {reducedMotion} from './motion.js';

export const TWEEN_MS = 300;

export function ease(t: number): number {
	if (!Number.isFinite(t)) return 1;
	const c = Math.min(1, Math.max(0, t));
	return 1 - (1 - c) ** 3;
}

export type TweenOptions = {durationMs?: number; easing?: (t: number) => number; reduced?: () => boolean};

export type Tween = {
	readonly target: number;
	value(now: number): number;
	settled(now: number): boolean;
	retarget(to: number, now: number): void;
	snap(to: number): void;
};

export function createTween(initial: number, options: TweenOptions = {}): Tween {
	const duration = options.durationMs ?? TWEEN_MS;
	const easing = options.easing ?? ease;
	const reduced = options.reduced ?? reducedMotion;
	let from = initial;
	let to = initial;
	let start = 0;
	let snapped = true;

	const value = (now: number): number => {
		if (snapped || now - start >= duration) return to;
		return from + (to - from) * easing((now - start) / duration);
	};

	return {
		get target() {
			return to;
		},
		value,
		settled: now => snapped || now - start >= duration,
		retarget(next, now) {
			if (next === to) return;
			if (reduced() || !(duration > 0) || !Number.isFinite(next) || !Number.isFinite(value(now))) {
				from = next;
				to = next;
				snapped = true;
				return;
			}
			from = value(now);
			start = now;
			to = next;
			snapped = false;
		},
		snap(next) {
			from = next;
			to = next;
			snapped = true;
		},
	};
}
