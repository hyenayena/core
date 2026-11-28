import {scrollHint} from '../transcript/scroll-hint.js';
import {FRAME_MS} from '../kit/frame-clock.js';
import type {GalleryRenderer} from '../kit/gallery.js';
import {glyph} from '../kit/glyphs.js';
import {scrollEaseSteps, wheelBurstRows} from '../kit/scroll-ease.js';
import {paintTone} from '../kit/theme.js';
import {sliceStyledCells, styledCells} from '../transcript/wrap.js';

const TOTAL = 120;
const VIEW = 6;

export const scrollRenderer: GalleryRenderer = ({width, depth, ascii}) => {
	const fit = (text: string): string => (styledCells(text) <= width ? text : sliceStyledCells(text, 0, width));
	const dot = ascii ? '-' : '·';
	const title = (text: string): string => paintTone(text, 'muted', depth);

	const perEvent = (events: number): string => Array.from({length: events}, (_, i) => wheelBurstRows(i)).join(' ');
	const window = (label: string, rows: number): string[] => {
		let top = TOTAL - VIEW;
		return [
			title(label),
			...scrollEaseSteps(rows).map((step, i) => {
				top -= step;
				return `t=${i * FRAME_MS}ms  ${step >= 0 ? '+' : ''}${step} rows ${dot} view rows ${top + 1}-${top + VIEW} of ${TOTAL}`;
			}),
		];
	};

	const rows = [
		title('rows per wheel event'),
		`one notch ${dot} ${perEvent(1)}`,
		`fast spin of 10 events ${dot} ${perEvent(10)}`,
		...window('wheel burst of 8 events (20 rows), one frame per 50 ms tick', 20),
		...window('Page Up (view height less one), one frame per 50 ms tick', VIEW - 1),
		title('hint while scrolled up'),
		scrollHint({below: 30, fresh: 0}),
		scrollHint({below: 30, fresh: 12}),
		`${glyph('prompt', {ascii})} End or a click on the hint eases to the bottom`,
	];
	return rows.map(fit);
};
