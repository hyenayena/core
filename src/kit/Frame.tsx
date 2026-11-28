import React from 'react';
import {Box, Text} from 'ink';
import {sanitizeBlock} from '../hints/sanitize.js';
import {fadeInkTone, fadeStyled} from './entering.js';
import {sanitizeStyled} from './styled-sanitize.js';
import {TONE_THEME, type FrameRow} from './types.js';
import {colorDepth, inkTone} from './theme.js';

export function Frame({rows, width, fade}: {rows: FrameRow[]; width: number; fade?: number}) {
	const depth = colorDepth();
	const rule = '─'.repeat(Math.max(2, Math.min(width, 72)));
	return (
		<Box flexDirection="column">
			<Text dimColor wrap="truncate">{`┌${rule}`}</Text>
			{rows.map((row, i) =>
				row.styled === true ? (
					<Text key={i} wrap="truncate">{`│ ${fadeStyled(sanitizeStyled(row.text), fade, depth)}`}</Text>
				) : (
					<Text
						key={i}
						wrap="truncate"
						{...(fade !== undefined ? fadeInkTone(TONE_THEME[row.tone], fade, depth) : TONE_THEME[row.tone] === null ? {} : inkTone(TONE_THEME[row.tone]!, depth))}
					>
						{`│ ${sanitizeBlock(row.text).replace(/\n/g, ' ')}`}
					</Text>
				),
			)}
			<Text dimColor wrap="truncate">{`└${rule}`}</Text>
		</Box>
	);
}
