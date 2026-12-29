import {stripStyles} from '../transcript/wrap.js';
import {FRAME_MS, frameClock, type FrameClock} from './frame-clock.js';
import {reducedMotion} from './motion.js';
import {SGR_RESET, colorDepth, toneSgr, type ColorDepth} from './theme.js';

export const PRESS_FLASH_MS = 2 * FRAME_MS;

export type PressFlash = {
	current(): string | undefined;
	flash(key: string): void;
	clear(): void;
	subscribe(fn: () => void): () => void;
};

export type PressFlashOptions = {clock?: Pick<FrameClock, 'schedule'>; reduced?: () => boolean};

export function createPressFlash({clock = frameClock, reduced = reducedMotion}: PressFlashOptions = {}): PressFlash {
	const listeners = new Set<() => void>();
	let key: string | undefined;
	let cancel: (() => void) | undefined;

	const notify = (): void => {
		for (const fn of [...listeners]) {
			try {
				fn();
			} catch {
				// quiet: one listener's failure must not stop the others
			}
		}
	};
	const stop = (): void => {
		cancel?.();
		cancel = undefined;
	};
	const reset = (): void => {
		stop();
		if (key === undefined) return;
		key = undefined;
		notify();
	};

	return {
		current: () => key,
		flash(next) {
			if (reduced()) return;
			stop();
			key = next;
			cancel = clock.schedule(() => {
				cancel = undefined;
				reset();
			}, PRESS_FLASH_MS);
			notify();
		},
		clear: reset,
		subscribe(fn) {
			listeners.add(fn);
			return () => {
				listeners.delete(fn);
			};
		},
	};
}

export function pressedRow(text: string, depth: ColorDepth = colorDepth()): string {
	const plain = stripStyles(text);
	const open = toneSgr('press', depth);
	return open === '' || plain === '' ? plain : `${open}${plain}${SGR_RESET}`;
}
