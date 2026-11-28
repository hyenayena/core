import {useSyncExternalStore} from 'react';
import type {EasedSize} from './eased-size.js';

const noopSubscribe = (): (() => void) => () => {};

export function useEasedSize(store: EasedSize | undefined): number | undefined {
	return useSyncExternalStore(store?.subscribe ?? noopSubscribe, () => store?.shown());
}
