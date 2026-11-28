import {useSyncExternalStore} from 'react';
import type {PressFlash} from './press-flash.js';

const noopSubscribe = (): (() => void) => () => {};
const none = (): undefined => undefined;

export function usePressFlash(store: PressFlash | undefined): string | undefined {
	return useSyncExternalStore(store?.subscribe ?? noopSubscribe, store?.current ?? none);
}
