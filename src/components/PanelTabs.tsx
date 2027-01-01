import React, {type Ref} from 'react';
import {Box, Text, type DOMElement} from 'ink';
import {asciiGlyphs} from '../kit/glyphs.js';
import {activePanelTab, panelTabsFolded, tabLive, tabRows} from '../kit/panel-tabs.js';
import {useSpinner} from '../kit/Spinner.js';
import {sliceStyledCells, styledCells} from '../transcript/wrap.js';
import {tabBar, tabsRule} from '../panel/tabs.js';

/** The upper part of the side panel: the titles of the tabs and the rows of the chosen one. */
export default function PanelTabs({boxRef, width, height}: {boxRef: Ref<DOMElement>; width: number; height: number}) {
	const tab = activePanelTab();
	const folded = panelTabsFolded();
	// Its blinks draw the clocks again too.
	const spinner = useSpinner(!folded && tabLive(tab), 'blink');
	const ascii = asciiGlyphs(process.env);
	const body = tab && !folded ? tabRows(tab, {columns: width, maxRows: height - 3, now: Date.now(), spinner}) : [];
	const rows = folded ? [tabBar(width).text, tabsRule(width, ascii)] : [tabBar(width).text, tabsRule(width, ascii), ...body, ...Array<string>(Math.max(0, height - 3 - body.length)).fill(''), tabsRule(width, ascii)];
	return (
		<Box ref={boxRef} flexDirection="column" height={height} flexShrink={0} overflow="hidden">
			{rows.map((row, i) => (
				<Text key={i} wrap="truncate">
					{row === '' ? ' ' : styledCells(row) > width ? sliceStyledCells(row, 0, width) : row}
				</Text>
			))}
		</Box>
	);
}
