import React, {useState} from 'react';
import {Box, Text, useInput} from 'ink';
import {useTerminalSize} from './terminal-size.js';
import type {ViewHost} from '../../../../src/api.js';
import {sanitizeText} from '../hints/sanitize.js';
import {stringCells, truncateCells} from '../hints/width.js';
import {useViewHost} from '../view/use-view-host.js';
import type {PickerItem} from './types.js';
import {windowStart} from './window.js';
import {hangingRows} from './hanging.js';

export interface ListPickerProps {
	title: string;
	empty: string;
	action: string;
	items: PickerItem[];
	scrub?: (s: string) => string;
	onPick: (id: string) => void;
	close: () => void;
	host?: ViewHost;
}

const identity = (s: string) => s;

export function ListPicker({title, empty, action, items, scrub = identity, onPick, close, host}: ListPickerProps) {
	const terminal = useTerminalSize();
	const {focused, columns} = useViewHost(host);
	const rows = host?.rows?.() ?? terminal.rows - 1;
	const [cursor, setCursor] = useState(0);

	useInput(
		(input, key) => {
			if (host?.isHostKey(input, key)) return;
			if (key.escape || (key.ctrl && input === 'c')) return close();
			if (key.upArrow) return setCursor(i => Math.max(0, i - 1));
			if (key.downArrow) return setCursor(i => Math.min(items.length - 1, i + 1));
			if (key.return) {
				const item = items[cursor];
				if (item) {
					close();
					onPick(item.id);
				}
			}
		},
		{isActive: focused},
	);

	const clean = (s: string) => sanitizeText(scrub(s), 200);
	const width = Math.max(1, columns - 1);
	// The whole question is read before it is answered: a long title takes more rows, two stay for the items.
	const titleRows = hangingRows('', sanitizeText(items.length === 0 ? empty : title, 1000), width).slice(0, Math.max(1, rows - 3));
	const budget = Math.max(1, rows - 1 - titleRows.length);
	const at = items[cursor];
	const selectedRows = at
		? hangingRows('› ', `${clean(at.label)}${at.meta ? ` · ${clean(at.meta)}` : ''}`, width).slice(0, budget)
		: [];
	const itemBudget = Math.max(1, budget - Math.max(0, selectedRows.length - 1));
	const start = windowStart(items.length, itemBudget, cursor);
	const visible = items.slice(start, start + itemBudget);

	return (
		<Box flexDirection="column">
			<Box flexDirection="column" flexShrink={0}>
				{titleRows.map((text, r) => (
					<Text key={r} bold wrap="truncate-end">
						{text}
					</Text>
				))}
			</Box>
			{visible.map((item, i) => {
				const selected = start + i === cursor;
				if (selected && selectedRows.length > 1) {
					return (
						<Box key={item.id} flexDirection="column" flexShrink={0}>
							{selectedRows.map((text, r) => (
								<Text key={r} wrap="truncate-end" inverse={focused}>
									{text}
								</Text>
							))}
						</Box>
					);
				}
				const meta = item.meta ? ` · ${clean(item.meta)}` : '';
				const label = truncateCells(`${selected ? '›' : ' '} ${clean(item.label)}`, Math.max(1, width - stringCells(meta)));
				return (
					<Box key={item.id} flexShrink={0}>
						<Text wrap="truncate-end" inverse={selected && focused}>
							{label}
							<Text dimColor>{meta}</Text>
						</Text>
					</Box>
				);
			})}
			<Box flexShrink={0}>
				<Text dimColor wrap="truncate-end">
					{truncateCells(items.length === 0 ? 'Esc close' : `↑↓ select · Enter ${action} · Esc close`, width)}
				</Text>
			</Box>
		</Box>
	);
}
