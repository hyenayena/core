import {effectiveHidden, type Anchor, type Line, type RowsOf} from './scroll.js';
import {stripStyles} from './wrap.js';

/** The tail is always the last line, so its id is above every printed line's. */
export const TAIL_ID = Number.MAX_SAFE_INTEGER;

const MAX_LOOK = 400;

export function tailLine(rows: readonly string[], width: number): Line | null {
	return rows.length === 0 ? null : {id: TAIL_ID, text: rows.join('\n'), wrapped: {width, rows: [...rows]}};
}

/** The row that shows `text` nearest to `at`; `at` itself (kept in range) for a blank text or one that is gone. */
function nearest(rows: readonly string[], text: string, at: number): number {
	const near = Math.max(0, Math.min(rows.length - 1, at));
	const want = stripStyles(text).trim();
	if (want === '') return near;
	for (let d = 0; d <= MAX_LOOK; d++) {
		for (const i of d === 0 ? [near] : [near - d, near + d]) {
			if (i >= 0 && i < rows.length && stripStyles(rows[i]!).trim() === want) return i;
		}
	}
	return near;
}

/**
 * Where a reader who stopped inside the tail stays once the tail changed: at the same text in the new tail, or, when
 * the view printed the tail for good, in the lines printed instead of it.
 */
export function followTail(from: Line, anchor: Anchor, to: Line | null, printed: readonly Line[], rowsOf: RowsOf, width: number): Anchor | null {
	const old = rowsOf(from, width);
	const bottom = old.length - 1 - effectiveHidden(anchor, old.length);
	const text = old[bottom] ?? '';
	const lines = to ? [to] : printed;
	const rows = lines.flatMap(l => rowsOf(l, width));
	if (rows.length === 0) return null;
	let left = nearest(rows, text, bottom);
	for (const line of lines) {
		const of = rowsOf(line, width).length;
		if (left < of) return {id: line.id, hidden: of - 1 - left, of};
		left -= of;
	}
	return null;
}
