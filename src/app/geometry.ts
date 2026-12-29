import {COLUMN_BREAKPOINTS} from '../kit/layout.js';
import {DEFAULT_PREFS} from '../view/prefs.js';

export const SPLIT_MIN_COLUMNS = COLUMN_BREAKPOINTS.normal;

export type PanelGeometry = {split: boolean; panelColumns: number; mainColumns: number; panelRows: number};

export function panelGeometry(columns: number, rows: number, open: boolean, share = DEFAULT_PREFS.panelShare): PanelGeometry {
	const panelRows = Math.max(3, rows);
	if (!open) return {split: false, panelColumns: 0, mainColumns: columns, panelRows};
	if (columns < SPLIT_MIN_COLUMNS) return {split: false, panelColumns: columns, mainColumns: 0, panelRows};
	const panelColumns = Math.min(columns - 30, Math.max(28, Math.round(columns * share)));
	return {split: true, panelColumns, mainColumns: columns - panelColumns, panelRows};
}

// Without the side panel the main column ends at the terminal's last column; a full-width row there can wrap and scroll the frame.
export function titleColumns(geo: PanelGeometry): number {
	return geo.split ? geo.mainColumns : Math.max(1, geo.mainColumns - 1);
}

export function shareAtBorder(columns: number, x: number): number {
	const {panelColumns} = panelGeometry(columns, 0, true, (columns - x) / columns);
	return panelColumns / columns;
}
