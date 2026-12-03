import type {PrintAction} from '../../../../src/api.js';
import type {LineLayout} from './selection.js';

export const MAX_ACTIONS = 200;

export function cleanActions(actions: unknown): PrintAction[] | undefined {
	if (!Array.isArray(actions)) return undefined;
	const out: PrintAction[] = [];
	for (const a of actions as unknown[]) {
		if (out.length >= MAX_ACTIONS) break;
		if (typeof a !== 'object' || a === null) continue;
		const {line, copy, press} = a as Record<string, unknown>;
		if (typeof line !== 'number' || !Number.isSafeInteger(line) || line < 0) continue;
		if (typeof copy === 'string' && copy !== '') out.push({line, copy});
		else if (typeof press === 'function') out.push({line, press: press as () => void});
	}
	return out.length > 0 ? out : undefined;
}

export function actionAt(line: {actions?: readonly PrintAction[] | undefined}, layout: LineLayout, offset: number): PrintAction | undefined {
	if (!line.actions) return undefined;
	let index = 0;
	const end = Math.min(offset, layout.plain.length);
	for (let i = layout.plain.indexOf('\n'); i >= 0 && i < end; i = layout.plain.indexOf('\n', i + 1)) index++;
	return line.actions.find(a => a.line === index);
}
