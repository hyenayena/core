import React from 'react';
import {Box, Text} from 'ink';
import {sanitizeBlock} from '../hints/sanitize.js';
import {tailRows} from './tail.js';
import {inkTone} from './theme.js';

// `mark` leads the title in the muted tone (a spinner, say), so the title keeps its own weight.
export type OutputTailProps = {lines: readonly string[]; width: number; rows: number; title?: string; mark?: string};

export function OutputTail({lines, width, rows, title, mark}: OutputTailProps) {
	const titleRows = title !== undefined && rows > 1 ? 1 : 0;
	const clean = lines.map(line => sanitizeBlock(typeof line === 'string' ? line : String(line)));
	const tail = tailRows(clean, Math.max(1, width), rows - titleRows);
	const cut = tail.hiddenLines > 0;
	return (
		<Box flexDirection="column" flexShrink={0}>
			{titleRows > 0 && (
				<Text bold wrap="truncate-end">
					{mark !== undefined && <Text {...inkTone('muted')} bold={false}>{`${sanitizeBlock(mark).replace(/\n/g, ' ')} `}</Text>}
					{sanitizeBlock(title!).replace(/\n/g, ' ')}
				</Text>
			)}
			{tail.rows.map((row, i) => (
				<Text key={i} dimColor={cut && i === 0} wrap="truncate-end">
					{row}
				</Text>
			))}
		</Box>
	);
}
