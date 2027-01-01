import {asciiGlyphs, glyph} from '../kit/glyphs.js';
import {activePanelTab, type PanelTab, panelTabs, panelTabsFolded, tabRows, tabTitle} from '../kit/panel-tabs.js';
import {colorDepth, SGR_ATTR, SGR_RESET, toneSgr} from '../kit/theme.js';
import {stringCells, truncateCells} from '../hints/width.js';

// Under the tabs the console keeps its title, some output and the prompt.
const CONSOLE_MIN = 8;
const FRAME_ROWS = 3;
// Folded: the titles and the rule under them.
const FOLDED_ROWS = 2;

/** The rows the tabs may take of a panel: at most half; 0 when that is too little for anything. */
export const tabsRoom = (panelRows: number): number => {
	const room = Math.min(Math.floor(panelRows / 2), panelRows - CONSOLE_MIN);
	return room > FRAME_ROWS ? room : 0;
};

/** How many rows the tabs take; the same at any time of the clock. */
export function tabsHeight(columns: number, room: number): number {
	const tab = activePanelTab();
	if (!tab || room <= FRAME_ROWS) return 0;
	if (panelTabsFolded()) return FOLDED_ROWS;
	return FRAME_ROWS + Math.max(1, tabRows(tab, {columns, maxRows: room - FRAME_ROWS, now: 0, spinner: ' '}).length);
}

/** `id` is missing for the mark that folds and unfolds them. */
export type TabSpot = {id?: string; from: number; to: number};

/** The row of titles, and where each of them is. The chosen one stays in sight. */
export function tabBar(width: number, tabs: readonly PanelTab[] = panelTabs(), active = activePanelTab()): {text: string; spots: TabSpot[]} {
	const depth = colorDepth();
	const ascii = asciiGlyphs(process.env);
	const folded = panelTabsFolded();
	const mark = `${folded ? (ascii ? '>' : '▸') : ascii ? 'v' : '▾'} `;
	const start = stringCells(mark);
	const cells = tabs.map(t => ({id: t.id, text: ` ${truncateCells(tabTitle(t), Math.max(1, width - start - 2))} `}));
	const size = (from: number, to: number): number => cells.slice(from, to).reduce((n, c) => n + stringCells(c.text), 0);
	const at = Math.max(0, cells.findIndex(c => c.id === active?.id));
	let from = 0;
	while (from < at && start + size(from, at + 1) > width) from++;
	const spots: TabSpot[] = [{from: 0, to: start}];
	let text = depth === 'none' ? mark : `${toneSgr('accent', depth)}${mark}${SGR_RESET}`;
	let x = start;
	for (const c of cells.slice(from)) {
		const wide = stringCells(c.text);
		if (x + wide > width) break;
		const on = !folded && c.id === active?.id;
		// Without colours the chosen one is told by brackets.
		text += depth === 'none' ? (on ? `[${c.text.slice(1, -1)}]` : c.text) : on ? `${toneSgr('surface', depth)}${SGR_ATTR.bold}${c.text}${SGR_RESET}` : `${toneSgr('muted', depth)}${c.text}${SGR_RESET}`;
		spots.push({id: c.id, from: x, to: x + wide});
		x += wide;
	}
	return {text, spots};
}

export const tabsRule = (width: number, ascii: boolean): string => {
	const depth = colorDepth();
	return `${toneSgr('frame', depth)}${glyph('hRule', {ascii}).repeat(Math.max(0, width))}${depth === 'none' ? '' : SGR_RESET}`;
};
