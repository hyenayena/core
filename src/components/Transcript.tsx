import React, {type Ref} from 'react';
import {Box, Text, type DOMElement} from 'ink';
import type {VisibleRow} from '../transcript/scroll.js';
import {sliceStyledCells, stripStyles} from '../transcript/wrap.js';
import {sliceCells, truncateCells} from '../hints/width.js';
import {inkTone} from '../kit/theme.js';
import {scrollHint} from '../transcript/scroll-hint.js';

export type RowMarks = (row: VisibleRow) => [number, number] | undefined;

function Row({row, cells, pressed}: {row: VisibleRow; cells: [number, number] | undefined; pressed: boolean}) {
	if (!cells && pressed) {
		return (
			<Text {...inkTone('press')} wrap="truncate-end">
				{stripStyles(row.text) || ' '}
			</Text>
		);
	}
	if (!cells) {
		return (
			<Text {...(row.tone ? inkTone(row.tone) : {})} wrap="truncate-end">
				{row.text === '' ? ' ' : row.text}
			</Text>
		);
	}
	const [from, to] = cells;
	return (
		<Text {...(row.tone ? inkTone(row.tone) : {})} wrap="truncate-end">
			{sliceStyledCells(row.text, 0, from)}
			<Text inverse>{sliceCells(stripStyles(row.text), from, to - from)}</Text>
			{sliceStyledCells(row.text, to, Number.MAX_SAFE_INTEGER)}
		</Text>
	);
}

export default function Transcript({
	rows,
	newer,
	boxRef,
	marks,
	notice,
	columns,
	pressed,
	fresh = 0,
	hintRef,
}: {
	rows: VisibleRow[];
	newer: number;
	boxRef?: Ref<DOMElement>;
	marks?: RowMarks | undefined;
	notice?: string | undefined;
	columns?: number | undefined;
	pressed?: string | undefined;
	fresh?: number | undefined;
	hintRef?: Ref<DOMElement>;
}) {
	const hint = scrollHint({below: newer, fresh});
	return (
		<>
			<Box ref={boxRef} flexDirection="column" flexGrow={1} flexShrink={1} justifyContent="flex-end" overflow="hidden">
				{rows.map(row => (
					<Box key={row.key} flexShrink={0}>
						<Row row={row} cells={marks?.(row)} pressed={row.key === pressed} />
					</Box>
				))}
				{notice !== undefined && (
					<Box position="absolute" bottom={0} right={1}>
						<Text inverse>{` ${notice} `}</Text>
					</Box>
				)}
			</Box>
			{newer > 0 && (
				<Box ref={hintRef} flexShrink={0}>
					<Text dimColor wrap="truncate-end">
						{columns === undefined ? hint : truncateCells(hint, columns)}
					</Text>
				</Box>
			)}
		</>
	);
}
