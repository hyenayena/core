import {useRef, useSyncExternalStore} from 'react';
import {frameClock, type FrameClock} from './frame-clock.js';
import {TWEEN_MS, createTween, type Tween} from './tween.js';
import {useReducedMotion} from './use-frame.js';

const noopSubscribe = (): (() => void) => () => {};

export function useTween(target: number, durationMs = TWEEN_MS, clock: FrameClock = frameClock): number {
	const ref = useRef<Tween | undefined>(undefined);
	ref.current ??= createTween(target, {durationMs, reduced: () => false});
	const tween = ref.current;
	const reduced = useReducedMotion();
	// Tick-based time: clock.time() is stale while the clock idles and would loop the snapshot.
	const now = (): number => clock.tick() * clock.intervalMs;
	if (target !== tween.target) {
		if (reduced) tween.snap(target);
		else tween.retarget(target, now());
	} else if (reduced && !tween.settled(now())) tween.snap(target);
	const moving = !tween.settled(now());
	return useSyncExternalStore(moving ? clock.subscribe : noopSubscribe, () => tween.value(now()));
}

export function useSettled<T>(value: T, settled: boolean): T {
	const ref = useRef(value);
	if (settled) ref.current = value;
	return ref.current;
}
