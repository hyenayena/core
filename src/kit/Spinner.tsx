import React from 'react';
import {Text} from 'ink';
import {asciiGlyphs, SPINNER_STYLES, spinnerFrame, type SpinnerStyle} from './glyphs.js';
import {useFrame, useReducedMotion} from './use-frame.js';

export const SPINNER_REDUCED_PACE_MS = 1000;

export function useSpinnerTick(active = true, style: SpinnerStyle = 'braille'): number {
	const reduced = useReducedMotion();
	const every = SPINNER_STYLES[style].intervalMs;
	const t = useFrame(active, reduced ? SPINNER_REDUCED_PACE_MS : every);
	return reduced ? 0 : Math.floor(t / every);
}

export function useSpinner(active = true, style: SpinnerStyle = 'braille'): string {
	return spinnerFrame(useSpinnerTick(active, style), {ascii: asciiGlyphs(process.env), style});
}

export function Spinner({active = true}: {active?: boolean} = {}) {
	return <Text>{useSpinner(active)}</Text>;
}
