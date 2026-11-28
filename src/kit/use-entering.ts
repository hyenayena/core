import {useRef, useSyncExternalStore} from 'react';
import {colorDepth} from './theme.js';
import {ENTERING_STEPS} from './entering.js';
import {frameClock, type FrameClock} from './frame-clock.js';
import {useReducedMotion} from './use-frame.js';

const noopSubscribe = (): (() => void) => () => {};
const NONE: ReadonlyMap<string, number> = new Map();

export function useEnteringKeys(keys: readonly string[], steps = ENTERING_STEPS, clock: FrameClock = frameClock): ReadonlyMap<string, number> {
	const ref = useRef(new Map<string, number>());
	const reduced = useReducedMotion();
	const off = reduced || colorDepth() === 'none';
	const tick = clock.tick();
	const first = ref.current;
	const present = new Set(keys);
	for (const key of first.keys()) if (!present.has(key)) first.delete(key);
	for (const key of present) if (!first.has(key)) first.set(key, off ? tick - steps : tick);
	let moving = false;
	let result: Map<string, number> | undefined;
	if (!off) {
		for (const [key, at] of first) {
			const step = tick - at;
			if (step >= steps) continue;
			(result ??= new Map()).set(key, step);
			moving = true;
		}
	}
	useSyncExternalStore(moving ? clock.subscribe : noopSubscribe, () => clock.tick());
	return result ?? NONE;
}

export function useEntering(key: string | undefined, steps = ENTERING_STEPS, clock: FrameClock = frameClock): number | undefined {
	const map = useEnteringKeys(key === undefined ? [] : [key], steps, clock);
	return key === undefined ? undefined : map.get(key);
}
