import React, {useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import {Box, Text, measureElement, useApp, useInput, useStdout, type DOMElement} from 'ink';
import {useTerminalSize} from './kit/terminal-size.js';
import {COLUMN_BREAKPOINTS} from './kit/layout.js';
import Prompt from './components/Prompt.js';
import MountBoundary from './components/MountBoundary.js';
import TitleBar from './components/TitleBar.js';
import ConsolePanel from './components/ConsolePanel.js';
import Transcript from './components/Transcript.js';
import type {
	Command,
	CommandBridge,
	CommandContext,
	EventBus,
	FocusDirection,
	Logger,
	MountControl,
	MountTarget,
	PrintAction,
	PrintOptions,
	RenderedPrint,
	StyledBlock,
	UiElement,
	ViewHost,
	BuildInfo,
} from '../../../src/api.js';
import {noopLog} from './noop-log.js';
import type {Registry} from './commands.js';
import {withRunSource, type RunSource} from './run-source.js';
import {buildCatalog, type CatalogSub} from './hints/catalog.js';
import {sanitizeText} from './hints/sanitize.js';
import {sliceStyledCells, styledCells} from './transcript/wrap.js';
import {errorLines, errorLogFields, stackFrames} from './error-lines.js';
import {LineError, parseLine} from './parse-line.js';
import {createCommandBridge, type AgentViewHandle} from './agent/bridge.js';
import {unknownCommandLines} from './hints/typo.js';
import {asciiGlyphs, glyph} from './kit/glyphs.js';
import {
	ACTIVITY_TOPIC,
	EMPTY_ACTIVITY,
	applyActivity,
	nextActivityChange,
	readActivity,
	visibleActivity,
} from './kit/activity.js';
import {colorDepth, type ThemeTone} from './kit/theme.js';
import {formatBanner, type BannerNotes} from './kit/banner.js';
import {appendEntries, beginSection, endSection, hasFolds, sectionRows, toggleFold, type PanelEntry, type PanelRow, type PanelSection } from './panel/sections.js';
import {normalizeStyled, plainLines, renderStyled} from './kit/styled.js';
import {focusMove, isConsoleToggle, isFoldToggle, isHostKey, isQuitLine, isShowCopied} from './view/keys.js';
import type {ViewCommandHost, ViewCommandInfo} from './view/view-commands.js';
import {ViewLayoutContext} from './view/use-view-host.js';
import {copyToClipboard} from './view/clipboard.js';
import {SHOW_COPIED_HINT, showPlain as plainTerminal} from './view/show-plain.js';
import {actionAt, cleanActions} from './transcript/actions.js';
import {runSuspended} from './view/suspend.js';
import {frameMetrics} from './kit/frame-metrics.js';
import {createPressFlash} from './kit/press-flash.js';
import {createEasedSize, type EasedSize} from './kit/eased-size.js';
import {createScrollEase, createWheelAccel, type ScrollEase} from './kit/scroll-ease.js';
import {useEasedSize} from './kit/use-eased-size.js';
import {usePressFlash} from './kit/use-press-flash.js';
import {DEFAULT_PREFS, getPrefs, setPrefs, subscribePrefs} from './view/prefs.js';
import {areaAt, inside, toLocal, wheelDelta, type Rect} from './mouse/hit.js';
import type {MouseInputEvent} from './mouse/sgr.js';
import type {ViewMouseEvent, ViewMouseHost} from './mouse/view-mouse.js';
import type {ViewHeaderHost} from './view/header.js';
import type {ViewTailHost} from './view/tail.js';
import {followTail, TAIL_ID, tailLine} from './transcript/tail.js';
import {createRowCache, normalizeAnchor, renderedLine, sameAnchor, scrollAnchor, visibleWindow, type Anchor, type VisibleRow} from './transcript/scroll.js';
import {
	createLayoutCache,
	emptySpan,
	lineSpan,
	markAt,
	rowCells,
	selectedText,
	spanOf,
	wordSpan,
	type Mark,
	type Span,
} from './transcript/selection.js';

type Line = {id: number; text: string; tone?: ThemeTone; welcome?: boolean; alert?: boolean; banner?: boolean; actions?: readonly PrintAction[]; render?: (width: number) => string | RenderedPrint; wrapped?: {width: number; rows: string[]} | undefined};

type Pending = {id: number; resolve: () => void; reject: (error: Error) => void};

type Mounted = {id: number; element: UiElement; activity?: boolean};

type ActivityInfo = {agent: boolean};

type Focus = 'main' | 'panel';

type MouseListener = {mountId: number; fn: (event: ViewMouseEvent) => boolean | void};

export type AppMouse = {
	onMouse(listener: (e: MouseInputEvent) => void): () => void;
	setWanted(on: boolean): void;
	pause(): void;
	resume(): void;
};

const ACTIVITY_FLUSH_MS = 100;
const MAX_TIMER_MS = 2 ** 31 - 1;
export const MAX_LINES = 5000;
const TITLE_MAX = 200;
const SPLIT_MIN_COLUMNS = COLUMN_BREAKPOINTS.normal;
const MAX_MOUSE_LISTENERS = 8;
const RUN_LINE_MAX = 4096;
const MULTI_CLICK_MS = 400;
const COPY_NOTICE_MS = 4000;
export const AUTO_PANEL_GRACE_MS = 3000;
// A view may print its first lines late (the chat's banner intro); the welcome waits so it does not jump below them.
export const WELCOME_HOLD_MS = 2000;

export const WELCOME = 'yena — type "help" for the list of commands';
export const WELCOME_WITH_VIEW = [
	'press Tab (or Ctrl+T) to open the console',
	'Shift+← / Shift+→ move the focus between the chat and the console',
	'in the console: "help" lists the commands, "settings" opens the settings',
].join('\n');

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

const autostartCommands = (commands: Command[]): Command[] =>
	commands.filter(command => {
		try {
			return command?.autostart === true && typeof command.run === 'function';
		} catch {
			return false;
		}
	});

const subInfo = (s: CatalogSub): ViewCommandInfo => ({
	name: s.name,
	description: s.description,
	...(s.usage !== '' && {usage: s.usage}),
	...(s.aliases.length > 0 && {aliases: [...s.aliases]}),
	...(s.subs.length > 0 && {subcommands: s.subs.map(subInfo)}),
});

let nextId = 0;

/** The Yena banner as a console line: the logo, the versions and the modules, drawn again at each width. */
function bannerLine(build: BuildInfo, notes?: BannerNotes): Line {
	const scrub = (s: string) => sanitizeText(s, 400);
	const draw = (columns: number) => formatBanner({build, model: null, columns, ...(notes && {notes: notes.get()})}, scrub);
	return {id: nextId++, text: draw(80), render: w => draw(w), banner: true};
}

const MAX_ALERTS = 5;
const ALERT_CHARS = 300;

/** A notice the host or a module sends after start ({text, detail?}), printed like a startup alert but calmer. */
export const NOTICE_TOPIC = 'yena.notice';

export function alertLines(alerts: unknown, mark: {sign: string; tone: ThemeTone} = {sign: '!', tone: 'warn'}): {text: string; tone?: ThemeTone}[] {
	if (!Array.isArray(alerts)) return [];
	const lines: {text: string; tone?: ThemeTone}[] = [];
	for (const alert of alerts.slice(0, MAX_ALERTS) as {text?: unknown; detail?: unknown}[]) {
		const text = sanitizeText(alert?.text, ALERT_CHARS);
		if (!text) continue;
		lines.push({text: `${mark.sign} ${text}`, tone: mark.tone});
		const detail = sanitizeText(alert?.detail, ALERT_CHARS);
		if (detail) lines.push({text: `  ${detail}`, tone: 'muted'});
	}
	return lines;
}
let nextMountId = 0;

export default function App({
	registry,
	log = noopLog,
	mouse,
	input,
	graceMs = AUTO_PANEL_GRACE_MS,
	alerts,
	events,
	showPlain = plainTerminal,
	build,
	bannerNotes,
}: {
	registry: Registry;
	log?: Logger;
	mouse?: AppMouse;
	input?: {holdRawModeErrors(): () => unknown};
	graceMs?: number;
	alerts?: unknown;
	events?: EventBus;
	showPlain?: (text: string, out: {write: (s: string) => unknown}) => void;
	/** The build the banner shows when the console starts on its own (no view opens at the start). */
	build?: BuildInfo;
	/** Updates the banner offers; it is drawn again when they change. */
	bannerNotes?: BannerNotes;
}) {
	const {exit, suspendTerminal} = useApp();
	const {stdout} = useStdout();
	const [, setPrefsTick] = useState(0);
	useEffect(() => subscribePrefs(() => setPrefsTick(n => n + 1)), []);
	const mouseWanted = getPrefs().mouse;
	useEffect(() => {
		if (!mouse) return;
		mouse.setWanted(mouseWanted);
		return () => mouse.setWanted(false);
	}, [mouse, mouseWanted]);
	const {columns, rows} = useTerminalSize();
	const [lines, setLines] = useState<Line[]>(() => [
		// A console that starts on its own shows the banner a view (the chat) would show.
		...(build && autostartCommands(registry.commands).length === 0 ? [bannerLine(build, bannerNotes)] : []),
		{
			id: nextId++,
			...(autostartCommands(registry.commands).length > 0
				? {text: WELCOME_WITH_VIEW, tone: 'muted' as const}
				: {text: WELCOME, tone: 'ok' as const}),
			welcome: true,
		},
		...alertLines(alerts).map(l => ({id: nextId++, ...l, alert: true})),
	]);
	const [sections, setSections] = useState<PanelSection[]>([]);
	const [tail, setTail] = useState<Line | null>(null);
	const [expandAll, setExpandAll] = useState(false);
	const expandAllRef = useRef(expandAll);
	expandAllRef.current = expandAll;
	const [catalogTick, setCatalogTick] = useState(0);
	const refreshCatalog = () => setCatalogTick(n => n + 1);
	const catalog = useMemo(() => buildCatalog(registry.commands), [registry, catalogTick]);
	const [history, setHistory] = useState<string[]>([]);

	const [main, setMain] = useState<Mounted | null>(null);
	const [mainTitle, setMainTitle] = useState<{title: string; detail: string} | undefined>(undefined);
	const [mainHeader, setMainHeader] = useState<{id: number; element: unknown} | undefined>(undefined);
	const [panelView, setPanelView] = useState<Mounted | null>(null);
	const [panelOpen, setPanelOpen] = useState(false);
	const [focus, setFocus] = useState<Focus>('main');
	const pending = useRef<Record<MountTarget, Pending | null>>({main: null, panel: null});

	const side = main !== null;
	const [dragShare, setDragShare] = useState<number | null>(null);
	const panelShare = dragShare ?? getPrefs().panelShare;
	const geo = panelGeometry(columns, rows, panelOpen, panelShare);
	const panelEase = useRef<EasedSize | undefined>(undefined);
	panelEase.current ??= createEasedSize();
	panelEase.current.set(geo.split && panelOpen ? geo.panelColumns : 0, `${columns}x${rows}:${panelShare}`);
	const panelShown = useEasedSize(panelEase.current) ?? 0;
	const lastOpenGeo = useRef(geo);
	if (panelOpen && geo.split) lastOpenGeo.current = geo;
	const drawGeo = !panelOpen && panelShown > 0 ? lastOpenGeo.current : geo;
	const consoleShown = !side || panelOpen;
	const active: Focus = !side ? 'panel' : !panelOpen ? 'main' : focus;
	const panelInner = side ? Math.max(1, drawGeo.panelColumns - 2) : columns;
	useEffect(() => {
		if (active === 'panel') refreshCatalog();
	}, [active]);

	const feedRef = useRef(EMPTY_ACTIVITY);
	const [, setActivityTick] = useState(0);
	const activityItems = visibleActivity(feedRef.current, Date.now());
	const activityShown = side && panelOpen && panelView === null && activityItems.length > 0;
	const useAscii = asciiGlyphs(process.env);

	const panelViewRows = side ? Math.max(1, drawGeo.panelRows - 1) : Math.max(1, rows - 1);
	const panelOutputRows = Math.max(0, drawGeo.panelRows - 4 - (activityShown ? 1 : 0));
	const snapshot = {
		columns,
		active,
		side,
		split: geo.split,
		panelOpen,
		hasPanelView: panelView !== null,
		hasHeader: mainHeader !== undefined,
		mainColumns: geo.mainColumns,
		panelInner,
		rows,
		panelViewRows,
		panelOutputRows,
	};
	const live = useRef(snapshot);
	live.current = snapshot;
	const mainLayout = useMemo(() => ({focused: active === 'main', columns: geo.mainColumns}), [active, geo.mainColumns]);
	const panelLayout = useMemo(() => ({focused: active === 'panel', columns: panelInner}), [active, panelInner]);
	const listeners = useRef<Set<() => void>>(new Set());
	useEffect(() => {
		for (const l of [...listeners.current]) {
			try {
				l();
			} catch {
				continue;
			}
		}
	}, [active, geo.mainColumns, panelInner, panelOpen, side, rows, panelViewRows]);

	const panelEpoch = useRef(0);
	const activityMounts = useRef(new Map<number, ActivityInfo>());
	const autoOpened = useRef(false);
	const autoEpoch = useRef(0);
	const owners = useRef(0);
	const graceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const alive = useRef(true);
	const clearGrace = () => {
		if (graceTimer.current) clearTimeout(graceTimer.current);
		graceTimer.current = null;
	};
	useEffect(
		() => () => {
			alive.current = false;
			clearGrace();
		},
		[],
	);

	useEffect(() => {
		if (!events) return;
		let flush: ReturnType<typeof setTimeout> | null = null;
		let expiry: ReturnType<typeof setTimeout> | null = null;
		const schedule = () => {
			if (expiry) clearTimeout(expiry);
			expiry = null;
			const wait = nextActivityChange(feedRef.current, Date.now());
			if (wait === undefined) return;
			expiry = setTimeout(() => {
				expiry = null;
				feedRef.current = {items: visibleActivity(feedRef.current, Date.now())};
				if (alive.current) setActivityTick(n => n + 1);
				schedule();
			}, Math.min(MAX_TIMER_MS, wait + 1));
		};
		const off = events.on(ACTIVITY_TOPIC, payload => {
			const report = readActivity(payload);
			if (!report) return;
			feedRef.current = applyActivity(feedRef.current, report, Date.now());
			if (flush) return;
			flush = setTimeout(() => {
				flush = null;
				if (alive.current) setActivityTick(n => n + 1);
				schedule();
			}, ACTIVITY_FLUSH_MS);
		});
		return () => {
			off();
			if (flush) clearTimeout(flush);
			if (expiry) clearTimeout(expiry);
		};
	}, [events]);

	const startOwner = () => {
		owners.current++;
		clearGrace();
		const l = live.current;
		if (!l.side || l.panelOpen || autoOpened.current) return;
		autoOpened.current = true;
		autoEpoch.current = panelEpoch.current;
		setPanelOpen(true);
		refreshCatalog();
		setFocus(l.columns >= SPLIT_MIN_COLUMNS ? 'main' : 'panel');
	};
	const endOwner = () => {
		owners.current = Math.max(0, owners.current - 1);
		if (owners.current > 0 || !autoOpened.current) return;
		if (panelEpoch.current !== autoEpoch.current) {
			autoOpened.current = false;
			return;
		}
		clearGrace();
		graceTimer.current = setTimeout(() => {
			graceTimer.current = null;
			if (!alive.current || owners.current > 0 || !autoOpened.current) return;
			autoOpened.current = false;
			if (panelEpoch.current !== autoEpoch.current) return;
			setPanelOpen(false);
			setFocus('main');
		}, graceMs);
	};

	const moveFocus = (direction: FocusDirection): boolean => {
		const l = live.current;
		if (!l.side || !l.panelOpen || !l.split) return false;
		const to: Focus = direction === 'right' ? 'panel' : 'main';
		if (l.active === to) return false;
		panelEpoch.current++;
		setFocus(to);
		return true;
	};

	const submitRef = useRef<(raw: string, source?: RunSource) => Promise<void>>(async () => {});

	const togglePanel = (): boolean => {
		const l = live.current;
		if (!l.side) return false;
		panelEpoch.current++;
		autoOpened.current = false;
		const open = !l.panelOpen;
		if (open) refreshCatalog();
		setPanelOpen(open);
		setFocus(open ? 'panel' : 'main');
		return true;
	};

	const openMounts = useRef(new Set<number>());
	const mouseListeners = useRef<Record<MountTarget, Set<MouseListener>>>({main: new Set(), panel: new Set()});
	const dropMount = (target: MountTarget, mountId: number) => {
		openMounts.current.delete(mountId);
		for (const l of [...mouseListeners.current[target]]) if (l.mountId === mountId) mouseListeners.current[target].delete(l);
	};

	const makeHost = (target: MountTarget, mountId: number): ViewHost & ViewMouseHost & ViewCommandHost & ViewHeaderHost & ViewTailHost => ({
		runLine: line => {
			if (typeof line !== 'string' || line.length > RUN_LINE_MAX || /[\p{Cc}\p{Cf}]/u.test(line)) return false;
			let parsed: ReturnType<typeof parseLine>;
			try {
				parsed = parseLine(line);
			} catch (error) {
				if (error instanceof LineError) return false;
				throw error;
			}
			if (!parsed || !registry.find(parsed.name)) return false;
			const l = live.current;
			if (l.side && !l.panelOpen) {
				refreshCatalog();
				setPanelOpen(true);
			}
			void submitRef.current(line, {view: target});
			return true;
		},
		listCommands: () =>
			buildCatalog(registry.commands).commands.map(c => ({
				name: c.name,
				description: c.description,
				...(c.usage !== undefined && {usage: c.usage}),
				...(c.subs.length > 0 && {subcommands: c.subs.map(subInfo)}),
			})),
		subscribeMouse: fn => {
			const set = mouseListeners.current[target];
			if (typeof fn !== 'function' || !openMounts.current.has(mountId) || set.size >= MAX_MOUSE_LISTENERS) return () => {};
			const entry: MouseListener = {mountId, fn};
			set.add(entry);
			return () => {
				set.delete(entry);
			};
		},
		isFocused: () => live.current.active === target,
		columns: () => (target === 'main' ? live.current.mainColumns : live.current.panelInner),
		rows: () => (target === 'main' ? live.current.rows : live.current.panelViewRows),
		subscribe: listener => {
			listeners.current.add(listener);
			return () => {
				listeners.current.delete(listener);
			};
		},
		move: (direction: FocusDirection) => {
			if ((target === 'main' && direction !== 'right') || (target === 'panel' && direction !== 'left')) return false;
			return moveFocus(direction);
		},
		isHostKey,
		togglePanel,
		quit: () => exit(),
		setTitle: (title, detail) => {
			if (target !== 'main' || pending.current.main?.id !== mountId) return;
			const clean = typeof title === 'string' ? sanitizeText(title, TITLE_MAX) : '';
			const extra = typeof detail === 'string' ? sanitizeText(detail, TITLE_MAX) : '';
			setMainTitle(prev =>
				clean === '' ? undefined : prev?.title === clean && prev.detail === extra ? prev : {title: clean, detail: extra},
			);
		},
		setHeader: element => {
			if (target !== 'main' || pending.current.main?.id !== mountId) return;
			setMainHeader(element === null || element === undefined || element === false ? undefined : {id: mountId, element});
		},
		setTail: rows => {
			if (target !== 'main' || pending.current.main?.id !== mountId || !Array.isArray(rows)) return;
			const next = tailLine(rows.map(String), widthRef.current) as Line | null;
			setTail(prev => (prev?.text === next?.text && prev?.wrapped?.width === next?.wrapped?.width ? prev : next));
		},
	});

	// A question of a line typed in the main view: the focus goes back there once it is answered.
	const focusBack = useRef<number | undefined>(undefined);

	const settle = (target: MountTarget, id: number, error?: Error) => {
		const current = pending.current[target];
		if (!current || current.id !== id) return;
		pending.current[target] = null;
		dropMount(target, id);
		let agentView = false;
		if (target === 'main') {
			setMain(null);
			setMainTitle(undefined);
			setMainHeader(undefined);
			setTail(null);
			setFocus('panel');
		} else {
			setPanelView(null);
			if (focusBack.current === id) {
				focusBack.current = undefined;
				setFocus('main');
				live.current = {...live.current, active: 'main'};
			}
			const info = activityMounts.current.get(id);
			activityMounts.current.delete(id);
			agentView = info?.agent === true;
			if (info) endOwner();
		}
		if (error) {
			log.warn('view failed', {id, err: error});
			current.reject(error);
		} else {
			log.debug('view closed', {id, ...(agentView && {agent: true})});
			current.resolve();
		}
	};

	useEffect(
		() => () => {
			for (const target of ['main', 'panel'] as const) {
				pending.current[target]?.resolve();
				pending.current[target] = null;
			}
		},
		[],
	);

	const [heldAnchor, setAnchor] = useState<Anchor | null>(null);
	let anchor = heldAnchor;
	const anchorRef = useRef<Anchor | null>(null);
	anchorRef.current = anchor;
	const sinceRef = useRef<number | undefined>(undefined);
	const newerRef = useRef(0);
	const toBottomRef = useRef(false);
	const wheel = useRef(createWheelAccel()).current;
	const rowCache = useRef(createRowCache()).current;
	const layoutOf = useRef(createLayoutCache(rowCache)).current;
	const [selection, setSelectionState] = useState<Span | null>(null);
	const selectionRef = useRef<Span | null>(null);
	const setSelection = (span: Span | null) => {
		if (selectionRef.current === span) return;
		selectionRef.current = span;
		setSelectionState(span);
	};
	const dragRef = useRef<{anchor: Mark; moved: boolean} | null>(null);
	const clicksRef = useRef({at: 0, x: -1, y: -1, count: 0});
	const shownRowsRef = useRef<VisibleRow[]>([]);
	const [press] = useState(() => createPressFlash());
	const pressed = usePressFlash(press);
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
	// The live end of the main view (a streaming answer) scrolls with the printed lines, as their last one.
	const shownLines = useMemo(() => (tail ? [...lines, tail] : lines), [lines, tail]);
	const linesRef = useRef(shownLines);
	linesRef.current = shownLines;
	const widthRef = useRef(Math.max(1, columns - 1));
	const shownWidth = side ? geo.mainColumns : columns;
	if (shownWidth > 0) widthRef.current = Math.max(1, shownWidth - 1);
	const width = widthRef.current;
	const seenTail = useRef<{line: Line | null; lastId: number}>({line: null, lastId: -1});
	if (seenTail.current.line !== tail && seenTail.current.line && anchor?.id === TAIL_ID) {
		const {line, lastId} = seenTail.current;
		anchor = followTail(line, anchor, tail, lines.filter(l => l.id > lastId), rowCache, width);
		anchorRef.current = anchor;
		setAnchor(anchor);
	}
	seenTail.current = {line: tail, lastId: lines.at(-1)?.id ?? -1};
	const transcriptBoxRef = useRef<DOMElement>(null);
	const viewportHeight = () => {
		const height = transcriptBoxRef.current ? measureElement(transcriptBoxRef.current).height : 0;
		return height > 0 ? height : Math.max(1, rows - 6);
	};
	const hintShown = useRef(false);
	const anchoredViewport = () => Math.max(1, viewportHeight() - (hintShown.current ? 0 : 1));
	const welcomeBelowNext = useRef(false);
	const heldWelcome = useRef<Line[]>([]);
	const welcomeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const holdWelcome = () => {
		welcomeBelowNext.current = true;
		setLines(prev => {
			const welcome = prev.filter(l => l.welcome);
			if (welcome.length > 0) heldWelcome.current = welcome;
			return prev.filter(l => !l.welcome && l.alert);
		});
		clearTimeout(welcomeTimer.current);
		welcomeTimer.current = setTimeout(() => releaseWelcome(), WELCOME_HOLD_MS);
	};
	const releaseWelcome = (line?: Line) => {
		welcomeBelowNext.current = false;
		clearTimeout(welcomeTimer.current);
		welcomeTimer.current = undefined;
		const held = heldWelcome.current;
		heldWelcome.current = [];
		// The printed line shows first, so it takes an id below the held lines to keep `lines` sorted by id.
		setLines(prev => {
			const rest = [...held, ...prev];
			if (!line) return rest.slice(-MAX_LINES);
			const id = rest.length > 0 ? Math.min(line.id, rest[0]!.id - 1) : line.id;
			return [{...line, id}, ...rest].slice(-MAX_LINES);
		});
	};
	useEffect(() => () => clearTimeout(welcomeTimer.current), []);
	const printMain = (text: string, tone?: ThemeTone, options?: PrintOptions) => {
		const actions = cleanActions(options?.actions);
		const render = typeof options?.render === 'function' ? options.render : undefined;
		const line = {id: nextId++, text, tone, ...(actions && {actions}), ...(render && {render})};
		if (welcomeBelowNext.current) releaseWelcome(line);
		else setLines(prev => [...prev, line].slice(-MAX_LINES));
	};
	const printRef = useRef(printMain);
	printRef.current = printMain;
	useEffect(() => {
		if (!events) return;
		return events.on(NOTICE_TOPIC, payload => {
			for (const l of alertLines([payload], {sign: '•', tone: 'accent'})) printRef.current(l.text, l.tone);
		});
	}, [events]);
	// A new object misses the render and row caches (both keyed by the line), so the print is drawn again.
	const redrawLines = (which: (l: Line) => boolean) => setLines(prev => prev.map(l => (l.render && which(l) ? {...l} : l)));
	useEffect(() => bannerNotes?.subscribe(() => redrawLines(l => l.banner === true)), [bannerNotes]);
	const printMainStyled = (blocks: unknown) => {
		const styled = normalizeStyled(blocks);
		const plain = plainLines(styled);
		if (plain.length === 0) return;
		printMain(plain.join('\n'), undefined, {render: w => renderStyled(styled, w, {color: colorDepth()})});
	};
	const applyTranscript = (delta: number, last: boolean): boolean => {
		const from = anchorRef.current;
		let next = scrollAnchor(linesRef.current, from, delta, rowCache, widthRef.current, anchoredViewport());
		if (last && toBottomRef.current) next = null;
		if (last) toBottomRef.current = false;
		const moved = !sameAnchor(next, from);
		if (moved) {
			anchorRef.current = next;
			setAnchor(next);
		}
		return moved;
	};
	const applyTranscriptRef = useRef(applyTranscript);
	applyTranscriptRef.current = applyTranscript;
	const transcriptScroll = useRef<ScrollEase | undefined>(undefined);
	transcriptScroll.current ??= createScrollEase((rows, last) => applyTranscriptRef.current(rows, last));
	const scrollBy = (delta: number) => void applyTranscript(delta, false);
	const scrollMain = (delta: number) => {
		toBottomRef.current = false;
		transcriptScroll.current?.by(delta);
	};
	const mainToBottom = () => {
		const store = transcriptScroll.current;
		const left = newerRef.current + (store?.remaining() ?? 0);
		if (!store || left <= 0) return;
		toBottomRef.current = true;
		store.by(-left);
	};
	useEffect(() => {
		const next = normalizeAnchor(shownLines, anchor, rowCache, width, anchoredViewport());
		if (!sameAnchor(next, anchor)) setAnchor(next);
	}, [shownLines, width, anchor, rows, main]);
	const [panelScroll, setPanelScroll] = useState(0);
	const panelScrollRef = useRef(0);
	panelScrollRef.current = panelScroll;
	const panelRowCache = useRef(createRowCache()).current;
	const panelWidth = Math.max(1, panelInner - 1);
	const panelRows = useMemo(
		() => sectionRows(sections, panelRowCache, {width: panelWidth, expandAll, ascii: useAscii}),
		[sections, panelWidth, expandAll, useAscii],
	);
	const panelRowsRef = useRef(panelRows);
	panelRowsRef.current = panelRows;
	const rowsSeen = useRef({count: 0, sections});
	const panelFresh = useRef(0);
	if (panelScroll === 0) panelFresh.current = 0;
	useLayoutEffect(() => {
		const grew = panelRows.length - rowsSeen.current.count;
		const changed = rowsSeen.current.sections !== sections;
		rowsSeen.current = {count: panelRows.length, sections};
		if (changed && grew > 0 && panelScrollRef.current > 0) {
			panelFresh.current += grew;
			setPanelScroll(s => s + grew);
		}
	});
	const printPanel = (text: string, tone?: ThemeTone, options?: PrintOptions, sectionId?: number) => {
		const render = typeof options?.render === 'function' ? options.render : undefined;
		const added: PanelEntry[] = render ? [{id: nextId++, text, tone, render}] : text.split(/\r?\n/).map(part => ({id: nextId++, text: part, tone}));
		setSections(prev => appendEntries(prev, sectionId, added, Date.now()));
	};
	const printPanelStyled = (blocks: unknown, sectionId?: number) => {
		const styled = normalizeStyled(blocks);
		const plain = plainLines(styled);
		if (plain.length === 0) return;
		printPanel(plain.join('\n'), undefined, {render: w => renderStyled(styled, w, {color: colorDepth()})}, sectionId);
	};
	const panelToBottomRef = useRef(false);
	const applyOutput = (delta: number, last: boolean): boolean => {
		const from = panelScrollRef.current;
		const max = Math.max(0, panelRowsRef.current.length - live.current.panelOutputRows);
		let next = Math.max(0, Math.min(max, from + delta));
		if (last && panelToBottomRef.current) next = 0;
		if (last) panelToBottomRef.current = false;
		if (next === from) return false;
		panelScrollRef.current = next;
		setPanelScroll(next);
		return true;
	};
	const applyOutputRef = useRef(applyOutput);
	applyOutputRef.current = applyOutput;
	const outputScroll = useRef<ScrollEase | undefined>(undefined);
	outputScroll.current ??= createScrollEase((rows, last) => applyOutputRef.current(rows, last));
	const scrollPanel = (delta: number) => {
		panelToBottomRef.current = false;
		outputScroll.current?.by(delta);
	};
	const panelToBottom = () => {
		const store = outputScroll.current;
		const left = panelScrollRef.current + (store?.remaining() ?? 0);
		if (!store || left <= 0) return;
		panelToBottomRef.current = true;
		store.by(-left);
	};
	const cancelScrolls = () => {
		toBottomRef.current = false;
		panelToBottomRef.current = false;
		transcriptScroll.current?.cancel();
		outputScroll.current?.cancel();
		wheel.reset();
	};
	useEffect(() => cancelScrolls, []);
	const sideRef = useRef(side);
	sideRef.current = side;
	const printConsole = (text: string, tone?: ThemeTone, options?: PrintOptions, sectionId?: number) =>
		sideRef.current ? printPanel(text, tone, options, sectionId) : printMain(text, tone, options);
	const printConsoleStyled = (blocks: unknown, sectionId?: number) => (sideRef.current ? printPanelStyled(blocks, sectionId) : printMainStyled(blocks));
	const openBridgeSection: NonNullable<Parameters<typeof createCommandBridge>[0]['section']> = start => {
		if (!sideRef.current) return undefined;
		const id = nextId++;
		setSections(prev => beginSection(prev, {id, echo: start.line, caller: start.caller}, Date.now()));
		return {
			tee: (text, tone) => printPanel(text, tone, undefined, id),
			teeStyled: blocks => printPanelStyled(blocks, id),
			end: (status, note) => setSections(prev => endSection(prev, id, status, Date.now(), note)),
		};
	};

	const mountActivity = (
		build: (control: MountControl) => UiElement,
		print: (text: string) => void,
		agent: boolean,
	): AgentViewHandle => {
		const refused = (error: Error): AgentViewHandle => ({done: Promise.reject(error), close: () => {}});
		if (pending.current.panel) return refused(new Error('A view is already mounted'));
		const id = nextMountId++;
		openMounts.current.add(id);
		const control: MountControl = {close: () => settle('panel', id), print, host: makeHost('panel', id)};
		let element: UiElement;
		try {
			element = build(control);
		} catch (error) {
			dropMount('panel', id);
			return refused(error instanceof Error ? error : new Error(String(error)));
		}
		let resolve!: () => void;
		let reject!: (error: Error) => void;
		const done = new Promise<void>((res, rej) => {
			resolve = res;
			reject = rej;
		});
		pending.current.panel = {id, resolve, reject};
		activityMounts.current.set(id, {agent});
		log.debug('view mounted', {id, ...(agent ? {agent: true} : {activity: true})});
		setPanelView({id, element, activity: true});
		startOwner();
		return {done, close: () => settle('panel', id)};
	};

	const mount =
		(fallbackPrint: (text: string) => void, onMain: () => void): NonNullable<CommandContext['mount']> =>
		(build, options) => {
			if (options?.activity === true) {
				if (options.target !== 'panel') return Promise.reject(new Error('Activity views can only be shown in the console panel'));
				return mountActivity(build, fallbackPrint, false).done;
			}
			return new Promise<void>((resolve, reject) => {
				const target: MountTarget = options?.target === 'panel' ? 'panel' : 'main';
				if (pending.current[target]) {
					reject(new Error('A view is already mounted'));
					return;
				}
				const id = nextMountId++;
				openMounts.current.add(id);
				const control: MountControl = {
					close: () => settle(target, id),
					print: target === 'main' ? (text, options) => printMain(text, undefined, options) : fallbackPrint,
					host: makeHost(target, id),
					copyToClipboard: copyText,
					...(target === 'main' && {refresh: () => redrawLines(() => true)}),
				};
				let element: UiElement;
				try {
					element = build(control);
				} catch (error) {
					dropMount(target, id);
					reject(error instanceof Error ? error : new Error(String(error)));
					return;
				}
				pending.current[target] = {id, resolve, reject};
				log.debug('view mounted', {id});
				if (target === 'main') {
					onMain();
					holdWelcome();
					transcriptScroll.current?.cancel();
					toBottomRef.current = false;
					setAnchor(null);
					clearSelection();
					setMain({id, element});
					setFocus('main');
				} else {
					setPanelView({id, element});
					if (pending.current.main && live.current.active === 'main') focusBack.current = id;
					setFocus('panel');
				}
			});
		};

	const clearAll = () => {
		clearSelection();
		setLines([]);
		setSections([]);
		cancelScrolls();
		anchorRef.current = null;
		panelScrollRef.current = 0;
		setAnchor(null);
		setPanelScroll(0);
	};

	const mountAgentView = (build: (control: MountControl) => UiElement, print: (text: string) => void) => mountActivity(build, print, true);
	const bridgeDeps = useRef({tee: printConsole, teeStyled: printConsoleStyled, section: openBridgeSection, clear: clearAll, afterRun: refreshCatalog, mountView: mountAgentView, beforeRun: startOwner, endRun: endOwner});
	bridgeDeps.current = {tee: printConsole, teeStyled: printConsoleStyled, section: openBridgeSection, clear: clearAll, afterRun: refreshCatalog, mountView: mountAgentView, beforeRun: startOwner, endRun: endOwner};
	const bridgeRef = useRef<CommandBridge | null>(null);
	bridgeRef.current ??= createCommandBridge({
		find: name => registry.find(name),
		catalog: () => buildCatalog(registry.commands),
		mode: () => getPrefs().agentCommands,
		tee: (text, tone) => bridgeDeps.current.tee(text, tone),
		teeStyled: blocks => bridgeDeps.current.teeStyled(blocks),
		section: start => bridgeDeps.current.section(start),
		clear: () => bridgeDeps.current.clear(),
		exit,
		mountView: (build, print) => bridgeDeps.current.mountView(build, print),
		afterRun: () => bridgeDeps.current.afterRun(),
		beforeRun: () => bridgeDeps.current.beforeRun(),
		endRun: () => bridgeDeps.current.endRun(),
		log,
	});
	const commandBridge = bridgeRef.current;

	const makeCtx = (
		print: (text: string, tone?: ThemeTone, options?: PrintOptions) => void,
		styled: (blocks: readonly StyledBlock[]) => void,
		source?: RunSource,
	): CommandContext => {
		let ownsMain = false;
		const out = (text: string, tone?: ThemeTone, options?: PrintOptions) => (ownsMain ? printMain : print)(text, tone, options);
		const ctx: CommandContext = {
			print: (text, options) => out(text, undefined, options),
			printStyled: blocks => (ownsMain ? printMainStyled : styled)(blocks),
			clear: clearAll,
			exit,
			copyToClipboard: copyText,
			suspend: fn => runSuspended(suspendTerminal, fn, {mouse, input}),
			mount: mount(
				text => out(text),
				() => {
					ownsMain = true;
				},
			),
			commandBridge,
		};
		return source ? withRunSource(ctx, source) : ctx;
	};

	const runCommand = async (
		command: Command,
		name: string,
		args: string[],
		print: (text: string, tone?: ThemeTone, options?: PrintOptions) => void,
		styled: (blocks: readonly StyledBlock[]) => void,
		source?: RunSource,
	): Promise<boolean> => {
		try {
			await command.run(args, makeCtx(print, styled, source));
			return true;
		} catch (error) {
			const fields = errorLogFields(error);
			if (fields.kind === 'usage') log.info('command failed', {command: name, ...fields});
			else {
				const frames = stackFrames(error);
				log.warn('command failed', {command: name, ...fields, ...(frames !== undefined && {stack: frames})});
			}
			errorLines(error).forEach((text, i) => print(i === 0 ? `Error: ${text}` : `  ${text}`, 'error'));
			return false;
		} finally {
			refreshCatalog();
		}
	};

	useEffect(() => {
		for (const command of autostartCommands(registry.commands)) {
			let name = 'unknown';
			try {
				name = String(command.name);
			} catch {}
			void runCommand(command, name, [], printMain, printMainStyled);
		}
	}, [registry]);

	const handleSubmit = async (raw: string, source?: RunSource) => {
		const line = raw.trim();
		if (isQuitLine(line)) {
			if (side && panelOpen) togglePanel();
			else exit();
			return;
		}
		const sectionId = sideRef.current ? nextId++ : undefined;
		if (sectionId !== undefined) setSections(prev => beginSection(prev, {id: sectionId, echo: raw}, Date.now()));
		else printMain(`${glyph('prompt', {ascii: useAscii})} ${sanitizeText(raw, 4096)}`, 'muted');
		const print = (text: string, tone?: ThemeTone, options?: PrintOptions) => printConsole(text, tone, options, sectionId);
		const printStyled = (blocks: unknown) => printConsoleStyled(blocks, sectionId);
		const end = (status: 'ok' | 'failed', note?: string) => {
			if (sectionId !== undefined) setSections(prev => endSection(prev, sectionId, status, Date.now(), note));
		};
		const failUnexpected = (error: unknown): never => {
			end('failed', error instanceof Error ? error.message : String(error));
			throw error;
		};
		let parsed: ReturnType<typeof parseLine>;
		try {
			parsed = parseLine(raw);
		} catch (error) {
			if (!(error instanceof LineError)) return failUnexpected(error);
			setHistory(prev => (prev.at(-1) === line ? prev : [...prev, line]));
			errorLines(error).forEach((text, i) => print(i === 0 ? `Error: ${text}` : `  ${text}`, 'error'));
			end('failed');
			return;
		}
		if (!parsed) {
			end('ok');
			return;
		}
		const {name, args} = parsed;

		setHistory(prev => (prev.at(-1) === line ? prev : [...prev, line]));

		let command: Command | undefined;
		try {
			// "/clan start", as the chat takes it.
			command = registry.find(name) ?? (name.startsWith('/') ? registry.find(name.slice(1)) : undefined);
		} catch (error) {
			return failUnexpected(error);
		}
		if (!command) {
			log.debug('unknown command', {unknownCommand: true});
			for (const text of unknownCommandLines(catalog, name)) print(text, 'error');
			end('failed');
			return;
		}
		try {
			end((await runCommand(command, name, args, print, printStyled, source)) ? 'ok' : 'failed');
		} catch (error) {
			return failUnexpected(error);
		}
	};

	submitRef.current = handleSubmit;

	useInput((input, key) => {
		panelEase.current?.finish();
		if (!(key.pageUp || key.pageDown || key.end || (key.shift && (key.upArrow || key.downArrow)))) {
			transcriptScroll.current?.finish();
			outputScroll.current?.finish();
		}
		if (selectionRef.current || dragRef.current) clearSelection();
		if (isShowCopied(input, key)) {
			showCopied();
			return;
		}
		const direction = focusMove(key);
		if (direction) {
			moveFocus(direction);
			return;
		}
		if (!isConsoleToggle(input, key)) {
			if (isFoldToggle(input, key) && active === 'panel' && !panelView) {
				setExpandAll(v => !v);
				return;
			}
			if (side && active === 'panel') {
				panelEpoch.current++;
				return;
			}
			const page = Math.max(1, viewportHeight() - 1);
			if (key.pageUp) scrollMain(page);
			else if (key.pageDown) scrollMain(-page);
			else if (key.shift && key.upArrow) scrollMain(1);
			else if (key.shift && key.downArrow) scrollMain(-1);
			else if (key.end) mainToBottom();
			return;
		}
		togglePanel();
	});

	const panelRef = useRef<DOMElement>(null);
	const promptMouse = useRef<((e: MouseInputEvent) => boolean) | null>(null);
	const mainViewRef = useRef<DOMElement>(null);
	const headerRef = useRef<DOMElement>(null);
	const consoleBodyRef = useRef<DOMElement>(null);
	const panelOutputRef = useRef<DOMElement>(null);
	const panelHintRef = useRef<DOMElement>(null);
	const transcriptHintRef = useRef<DOMElement>(null);
	// The dynamic part of the screen; the transcript takes the remaining rows.
	useEffect(() => {
		const height = (ref: {current: DOMElement | null}): number => (ref.current ? measureElement(ref.current).height : 0);
		return frameMetrics().setLiveHeightProbe(() => (mainViewRef.current ? height(headerRef) + height(mainViewRef) : height(consoleBodyRef)));
	}, []);
	const shownPanelRows = useRef<readonly PanelRow[]>([]);
	const dispatchToView = (target: MountTarget, e: MouseInputEvent, rect: Rect, region?: 'header'): boolean => {
		const mountId = pending.current[target]?.id;
		if (mountId === undefined || e.kind === 'drag') return false;
		const local = toLocal(rect, e.x, e.y);
		const event: ViewMouseEvent = Object.freeze({
			kind: e.kind,
			button: e.button,
			...(e.wheel !== undefined && {wheel: e.wheel}),
			x: local.x,
			y: local.y,
			width: rect.width,
			height: rect.height,
			shift: e.shift,
			meta: e.meta,
			ctrl: e.ctrl,
			...(region !== undefined && {region}),
		});
		for (const l of [...mouseListeners.current[target]]) {
			if (l.mountId !== mountId) continue;
			try {
				if (l.fn(event) === true) return true;
			} catch {
				continue;
			}
		}
		return false;
	};
	const rowUnder = (e: MouseInputEvent, rect: Rect): VisibleRow | undefined => {
		const shown = shownRowsRef.current;
		if (shown.length === 0 || rect.height <= 0) return undefined;
		const y = Math.max(0, Math.min(rect.height - 1, e.y - rect.y));
		const index = Math.max(0, Math.min(shown.length - 1, shown.length - (rect.height - y)));
		return shown[index]!;
	};
	const markUnder = (e: MouseInputEvent, rect: Rect): Mark | undefined => {
		const row = rowUnder(e, rect);
		if (!row) return undefined;
		const line = linesRef.current.find(x => x.id === row.id);
		if (!line) return undefined;
		const x = Math.max(0, Math.min(rect.width, e.x - rect.x));
		return markAt(row.id, layoutOf(line, widthRef.current), row.row, x);
	};

	const copySelection = (span: Span) => {
		const text = selectedText(linesRef.current, span, layoutOf, widthRef.current);
		if (text === '') return;
		copiedNotice(text);
	};

	const selectionMouse = (e: MouseInputEvent): boolean => {
		const box = transcriptBoxRef.current;
		const drag = dragRef.current;
		if (e.kind === 'drag') {
			if (!drag || !box) return false;
			const abs: Rect = measureElement(box);
			transcriptScroll.current?.finish();
			if (e.y < abs.y) scrollBy(1);
			else if (e.y >= abs.y + abs.height) scrollBy(-1);
			const head = markUnder(e, abs);
			if (!head) return true;
			drag.moved = true;
			setSelection(spanOf(drag.anchor, head));
			return true;
		}
		if (e.kind === 'release') {
			if (!drag) return false;
			dragRef.current = null;
			const current = selectionRef.current;
			if (drag.moved && current && !emptySpan(current)) copySelection(current);
			return true;
		}
		if (e.kind !== 'press' || e.button !== 'left' || !box) return false;
		const abs: Rect = measureElement(box);
		if (!inside(abs, e.x, e.y)) {
			clearSelection();
			return false;
		}
		const mark = markUnder(e, abs);
		if (!mark) {
			clearSelection();
			return true;
		}
		const now = Date.now();
		const c = clicksRef.current;
		const count = now - c.at <= MULTI_CLICK_MS && c.x === e.x && c.y === e.y ? (c.count % 3) + 1 : 1;
		clicksRef.current = {at: now, x: e.x, y: e.y, count};
		if (count === 1) {
			const line = linesRef.current.find(x => x.id === mark.id);
			const action = line && actionAt(renderedLine(line, widthRef.current), layoutOf(line, widthRef.current), mark.offset);
			if (action) {
				clearSelection();
				const under = rowUnder(e, abs);
				if (under) press.flash(under.key);
				if ('press' in action) {
					try {
						action.press();
					} catch (error) {
						log.warn('print action failed', {errClass: error instanceof Error ? error.name : typeof error});
					}
					redrawLines(l => l.id === line.id);
					return true;
				}
				copiedNotice(action.copy);
				return true;
			}
			dragRef.current = {anchor: mark, moved: false};
			setSelection(null);
			return true;
		}
		const line = linesRef.current.find(x => x.id === mark.id);
		if (!line) return true;
		const layout = layoutOf(line, widthRef.current);
		const span = count === 2 ? wordSpan(layout, mark) : lineSpan(layout, mark.id);
		dragRef.current = null;
		setSelection(emptySpan(span) ? null : span);
		if (!emptySpan(span)) copySelection(span);
		return true;
	};

	const resizeRef = useRef<number | null>(null);
	const resizeMouse = (e: MouseInputEvent, l: typeof snapshot, panelRect: Rect | undefined): boolean => {
		if (resizeRef.current !== null) {
			if (e.kind === 'drag') {
				resizeRef.current = shareAtBorder(l.columns, e.x);
				setDragShare(resizeRef.current);
			} else if (e.kind === 'release') {
				setPrefs({panelShare: resizeRef.current});
				resizeRef.current = null;
				setDragShare(null);
			}
			return true;
		}
		if (e.kind !== 'press' || e.button !== 'left' || !l.split || !panelRect) return false;
		if (e.x !== panelRect.x || !inside(panelRect, e.x, e.y)) return false;
		clearSelection();
		panelEpoch.current++;
		resizeRef.current = shareAtBorder(l.columns, e.x);
		setDragShare(resizeRef.current);
		return true;
	};

	const panelHeaderClick = (e: MouseInputEvent): boolean => {
		const box = panelOutputRef.current;
		const shown = shownPanelRows.current;
		if (!box || shown.length === 0) return false;
		const rect = measureElement(box);
		if (!inside(rect, e.x, e.y)) return false;
		const row = shown[e.y - (rect.y + rect.height - shown.length)];
		if (!row?.header || row.sectionId === undefined) return false;
		const id = row.sectionId;
		setSections(prev => toggleFold(prev, id, expandAllRef.current));
		return true;
	};

	const handleMouse = (e: MouseInputEvent) => {
		if (!getPrefs().mouse) return;
		if (panelEase.current?.moving() && (e.kind === 'press' || e.wheel !== undefined)) {
			panelEase.current.finish();
			return;
		}
		const l = live.current;
		const touchedConsole = (e.kind === 'press' || e.wheel !== undefined) && l.side && l.panelOpen;
		const panelRect = l.split && panelRef.current ? measureElement(panelRef.current) : undefined;
		if (resizeMouse(e, l, panelRect)) return;
		const area = areaAt(e, {side: l.side, panelOpen: l.panelOpen, split: l.split, panelRect});
		if (touchedConsole && area === 'panel') panelEpoch.current++;
		if (e.kind === 'press' && e.button === 'left') {
			if (l.side && l.panelOpen && l.split && area !== l.active) {
				panelEpoch.current++;
				setFocus(area);
				live.current = {...l, active: area};
			}
		}
		if (e.kind === 'press' && e.button === 'left') {
			const hit = (ref: {current: DOMElement | null}): boolean => !!ref.current && inside(measureElement(ref.current), e.x, e.y);
			if (area === 'main' && hit(transcriptHintRef)) return mainToBottom();
			if (area === 'panel' && !l.hasPanelView && hit(panelHintRef)) return panelToBottom();
			if (area === 'main' && transcriptScroll.current?.moving() && hit(transcriptBoxRef)) return transcriptScroll.current.finish();
			if (area === 'panel' && outputScroll.current?.moving() && hit(panelOutputRef)) return outputScroll.current.finish();
		}
		if (selectionMouse(e)) return;
		if (e.kind === 'drag') return;
		if (area === 'main' && l.side && l.hasHeader && headerRef.current) {
			const headerRect = measureElement(headerRef.current);
			if (inside(headerRect, e.x, e.y)) {
				dispatchToView('main', e, headerRect, 'header');
				return;
			}
		}
		const hasView = area === 'main' ? l.side : l.hasPanelView;
		const box = area === 'main' ? mainViewRef.current : consoleBodyRef.current;
		if (hasView && box) {
			const rect = measureElement(box);
			if (inside(rect, e.x, e.y)) {
				if (dispatchToView(area, e, rect)) return;
				if (area === 'panel') return;
			}
		}
		if (e.kind === 'press' && e.button === 'left') {
			if (area === 'panel' && !l.hasPanelView && panelHeaderClick(e)) return;
			if (area === 'panel' && !l.hasPanelView) promptMouse.current?.(e);
			return;
		}
		const delta = wheelDelta(e);
		if (delta === 0) return;
		const sign = delta > 0 ? 1 : -1;
		if (!l.side || area === 'main') scrollMain(sign * wheel.rows(sign, 'main'));
		else if (!l.hasPanelView) scrollPanel(sign * wheel.rows(sign, 'panel'));
	};
	const mouseHandler = useRef(handleMouse);
	mouseHandler.current = handleMouse;
	useEffect(() => mouse?.onMouse(e => mouseHandler.current(e)), [mouse]);

	const consoleBody = (inner: number, height?: number) => {
		const view = panelView && (
			<ViewLayoutContext.Provider value={panelLayout}>
				<MountBoundary key={panelView.id} onError={error => settle('panel', panelView.id, error)}>
					{panelView.element as ReactNode}
				</MountBoundary>
			</ViewLayoutContext.Provider>
		);
		if (panelView && !panelView.activity) return view;
		const prompt = (
			<Prompt
				history={history}
				catalog={catalog}
				onSubmit={handleSubmit}
				onInterrupt={exit}
				mouseRef={promptMouse}
				columns={inner}
				{...(height !== undefined && {rows: height - 1})}
				active={active === 'panel' && !panelView}
				isHostKey={isHostKey}
				{...(side && {onIdleTab: () => void togglePanel()})}
			/>
		);
		return (
			<>
				{view}
				<Box key="prompt" flexDirection="column" paddingBottom={height !== undefined ? 1 : 0} display={panelView ? 'none' : 'flex'}>
					{prompt}
				</Box>
			</>
		);
	};

	const panel = () => {
		const newer = Math.min(panelScroll, Math.max(0, panelRows.length - panelOutputRows));
		const outputRows = Math.max(0, panelOutputRows - (newer > 0 ? 1 : 0));
		const end = Math.max(0, panelRows.length - newer);
		const shown = panelRows.slice(Math.max(0, end - outputRows), end);
		shownPanelRows.current = shown;
		return (
			<ConsolePanel
				panelRef={panelRef}
				bodyRef={consoleBodyRef}
				outputRef={panelOutputRef}
				columns={drawGeo.panelColumns}
				height={drawGeo.panelRows}
				width={panelWidth}
				focused={active === 'panel'}
				dragging={dragShare !== null}
				split={drawGeo.split}
				folds={hasFolds(sections) ? (expandAll ? 'fold' : 'unfold') : undefined}
				activity={activityShown ? activityItems : []}
				hasView={panelView !== null}
				rows={shown}
				newer={newer}
				fresh={Math.min(panelFresh.current, newer)}
				hintRef={panelHintRef}
			>
				{consoleBody(panelInner, drawGeo.panelRows - 1)}
			</ConsolePanel>
		);
	};

	if (anchor === null) sinceRef.current = undefined;
	else sinceRef.current ??= lines.at(-1)?.id;
	const view = visibleWindow(shownLines, anchor, rowCache, width, rows, sinceRef.current);
	hintShown.current = view.newer > 0;
	newerRef.current = view.newer;
	shownRowsRef.current = view.rows;
	const tailGone = !tail && (selection?.from.id === TAIL_ID || selection?.to.id === TAIL_ID);
	useEffect(() => {
		if (tailGone) clearSelection();
	}, [tailGone]);
	const marks = selection && !tailGone
		? (row: VisibleRow) => {
				if (row.id < selection.from.id || row.id > selection.to.id) return undefined;
				const line = shownLines.find(x => x.id === row.id);
				return line ? rowCells(row, selection, layoutOf(line, width)) : undefined;
			}
		: undefined;
	const transcript = <Transcript pressed={pressed} rows={view.rows} newer={view.newer} fresh={view.fresh} hintRef={transcriptHintRef} boxRef={transcriptBoxRef} marks={marks} notice={copyNotice} columns={width} />;

	const mainOuter = geo.mainColumns > 0 ? Math.min(geo.mainColumns, columns - panelShown) : undefined;
	const gap = mainOuter === undefined ? 0 : columns - mainOuter - panelShown;
	// The clipped panel must not reach the terminal's last column.
	const panelBoxWidth = panelShown < drawGeo.panelColumns ? Math.max(0, panelShown - 1) : panelShown;

	return (
		<Box flexDirection="column" width={columns} height={rows}>
			{main ? (
				<Box flexDirection="row" flexGrow={1}>
					<Box
						key="main"
						width={mainOuter}
						display={geo.mainColumns > 0 ? 'flex' : 'none'}
						overflowX="hidden"
						flexShrink={0}
					>
						<Box
							flexDirection="column"
							width={geo.mainColumns > 0 ? geo.mainColumns : undefined}
							flexShrink={0}
						>
							{mainTitle !== undefined && <TitleBar {...mainTitle} columns={titleColumns(geo)} focused={!(panelOpen && geo.split && active === 'panel')} />}
							{mainHeader !== undefined && mainHeader.id === main.id && (
								<Box ref={headerRef} flexDirection="column" flexShrink={0} overflow="hidden">
									<ViewLayoutContext.Provider value={mainLayout}>
										<MountBoundary key={'h' + main.id} onError={error => settle('main', main.id, error)}>
											{mainHeader.element as ReactNode}
										</MountBoundary>
									</ViewLayoutContext.Provider>
								</Box>
							)}
							{transcript}
							<Box ref={mainViewRef} flexDirection="column" flexShrink={0}>
								<ViewLayoutContext.Provider value={mainLayout}>
									<MountBoundary key={main.id} onError={error => settle('main', main.id, error)}>
										{main.element as ReactNode}
									</MountBoundary>
								</ViewLayoutContext.Provider>
							</Box>
						</Box>
					</Box>
					{gap > 0 && <Box key="gap" width={gap} flexShrink={0} />}
					{(panelOpen || panelShown > 0) && (geo.split || panelShown > 0 ? (
						<Box key="panel" width={panelBoxWidth} overflow="hidden" flexShrink={0}>
							{panel()}
						</Box>
					) : (
						<Box key="panel">{panel()}</Box>
					))}
				</Box>
			) : (
				<Box flexDirection="column" flexGrow={1}>
					{transcript}
					{consoleShown && (
						<Box ref={consoleBodyRef} flexDirection="column" flexShrink={0}>
							{consoleBody(columns)}
						</Box>
					)}
				</Box>
			)}
		</Box>
	);
}
