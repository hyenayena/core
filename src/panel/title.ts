import {SGR_ATTR, SGR_RESET, colorDepth, toneSgr, type ColorDepth} from '../kit/theme.js';
import {sliceStyledCells, styledCells} from '../transcript/wrap.js';

export type PanelTitleOptions = {
	focused: boolean;
	split: boolean;
	folds?: 'unfold' | 'fold';
	width: number;
	depth?: ColorDepth;
	ascii?: boolean;
};

export function panelTitleRow(o: PanelTitleOptions): string {
	const depth = o.depth ?? colorDepth();
	const open = SGR_ATTR.bold + toneSgr(o.focused ? 'focus' : 'frame', depth);
	const text = styledCells('Console') <= o.width ? 'Console' : sliceStyledCells('Console', 0, Math.max(0, o.width));
	return `${open}${text}${SGR_RESET}`;
}
