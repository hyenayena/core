import {useEffect, useRef, useState} from 'react';
import {copyToClipboard} from '../view/clipboard.js';
import {SHOW_COPIED_HINT} from '../view/show-plain.js';
import {runSuspended} from '../view/suspend.js';
import {COPY_NOTICE_MS} from './limits.js';
import type {Logger} from '../../../../src/api.js';
import type {AppMouse} from './types.js';
import type {SuspendTerminal} from 'ink';
import type {Mark, Span} from '../transcript/selection.js';

export type UseCopyScope = {
	log: Logger;
	mouse: AppMouse | undefined;
	input: {holdRawModeErrors(): () => unknown} | undefined;
	showPlain: (text: string, out: {write: (s: string) => unknown}) => void;
	suspendTerminal: SuspendTerminal;
	stdout: NodeJS.WritableStream;
	alive: React.RefObject<boolean>;
	setSelection: (span: Span | null) => void;
	dragRef: React.RefObject<{anchor: Mark; moved: boolean} | null>;
};

/** Copies text and tells about it. */
export function useCopy({log, mouse, input, showPlain, suspendTerminal, stdout, alive, setSelection, dragRef}: UseCopyScope) {
	const [copyNotice, setCopyNotice] = useState<string | undefined>(undefined);
	const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
	useEffect(
		() => () => {
			if (noticeTimer.current) clearTimeout(noticeTimer.current);
		},
		[],
	);
	const showCopyNotice = (text: string) => {
		if (noticeTimer.current) clearTimeout(noticeTimer.current);
		setCopyNotice(text);
		noticeTimer.current = setTimeout(() => {
			noticeTimer.current = null;
			if (alive.current) setCopyNotice(undefined);
		}, COPY_NOTICE_MS);
	};
	// Every copy goes through here: it is kept so Ctrl+X can show it where the terminal does not take OSC 52.
	const lastCopied = useRef<string | undefined>(undefined);
	const copyText = (text: string): boolean => {
		const ok = copyToClipboard(stdout, text);
		if (ok) lastCopied.current = text;
		return ok;
	};
	const copiedNotice = (text: string) =>
		showCopyNotice(copyText(text) ? `Copied ${text.length} character${text.length === 1 ? '' : 's'} · not in the clipboard? ${SHOW_COPIED_HINT}` : 'Too long to copy');
	const showCopied = () => {
		const text = lastCopied.current;
		if (text === undefined) return showCopyNotice('Nothing copied yet');
		runSuspended(suspendTerminal, () => showPlain(text, stdout), {mouse, input}).catch((error: unknown) => {
			log.warn('showing the copied text failed', {errClass: error instanceof Error ? error.name : typeof error});
			if (alive.current) showCopyNotice('Could not show the copied text');
		});
	};
	const clearSelection = () => {
		dragRef.current = null;
		setSelection(null);
	};

	return {copyText, clearSelection, showCopied, copiedNotice, copyNotice};
}
