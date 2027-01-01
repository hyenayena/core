import React, {type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {Box, type DOMElement, measureElement, useApp, useInput, useStdout} from 'ink';
import {useTerminalSize} from './kit/terminal-size.js';
import Prompt from './components/Prompt.js';
import MountBoundary from './components/MountBoundary.js';
import TitleBar from './components/TitleBar.js';
import ConsolePanel from './components/ConsolePanel.js';
import Transcript from './components/Transcript.js';
import type {BuildInfo, CommandBridge, EventBus, Logger, MountControl, MountTarget, PrintOptions, UiElement} from '../../../src/api.js';
import {noopLog} from './noop-log.js';
import type {Registry} from './commands.js';
import {buildCatalog} from './hints/catalog.js';
import {createCommandBridge} from './agent/bridge.js';
import {asciiGlyphs} from './kit/glyphs.js';
import {ACTIVITY_TOPIC, applyActivity, EMPTY_ACTIVITY, nextActivityChange, readActivity, visibleActivity} from './kit/activity.js';
import {colorDepth, type ThemeTone} from './kit/theme.js';
import type {BannerNotes} from './kit/banner.js';
import {appendEntries, beginSection, endSection, hasFolds, type PanelEntry, type PanelSection, sectionRows} from './panel/sections.js';
import {normalizeStyled, plainLines, renderStyled} from './kit/styled.js';
import {focusMove, isConsoleToggle, isFoldToggle, isHostKey, isShowCopied, isTabKey} from './view/keys.js';
import {ViewLayoutContext} from './view/use-view-host.js';
import {showPlain as plainTerminal} from './view/show-plain.js';
import {cleanActions} from './transcript/actions.js';
import {frameMetrics} from './kit/frame-metrics.js';
import {nextPanelTab, panelTabsShown, setPanelTabsShown, subscribePanelTabs} from './kit/panel-tabs.js';
import {tabsHeight, tabsRoom} from './panel/tabs.js';
import {createPressFlash} from './kit/press-flash.js';
import {createEasedSize, type EasedSize} from './kit/eased-size.js';
import {createScrollEase, createWheelAccel, type ScrollEase} from './kit/scroll-ease.js';
import {useEasedSize} from './kit/use-eased-size.js';
import {usePressFlash} from './kit/use-press-flash.js';
import {getPrefs, subscribePrefs} from './view/prefs.js';
import type {MouseInputEvent} from './mouse/sgr.js';
import {followTail, TAIL_ID} from './transcript/tail.js';
import {type Anchor, createRowCache, normalizeAnchor, sameAnchor, scrollAnchor, type VisibleRow, visibleWindow} from './transcript/scroll.js';
import {createLayoutCache, type Mark, rowCells, type Span} from './transcript/selection.js';
import type {ActivityInfo, AppMouse, Focus, Line, Mounted, Pending} from './app/types.js';
import {newId} from './app/ids.js';
import {ACTIVITY_FLUSH_MS, AUTO_PANEL_GRACE_MS, MAX_LINES, MAX_TIMER_MS} from './app/limits.js';
import {panelGeometry, titleColumns} from './app/geometry.js';
import {alertLines, bannerLine, NOTICE_TOPIC, WELCOME, WELCOME_HOLD_MS, WELCOME_WITH_VIEW} from './app/notices.js';
import {autostartCommands} from './app/commands.js';
import {viewHosts} from './app/views.js';
import {useCopy} from './app/use-copy.js';
import {mounts} from './app/mounts.js';
import {commandRunner} from './app/run.js';
import {lineRunner} from './app/submit.js';
import {useAppMouse} from './app/use-mouse.js';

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
			id: newId(),
			...(autostartCommands(registry.commands).length > 0
				? {text: WELCOME_WITH_VIEW, tone: 'muted' as const}
				: {text: WELCOME, tone: 'ok' as const}),
			welcome: true,
		},
		...alertLines(alerts).map(l => ({id: newId(), ...l, alert: true})),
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

	const [, setTabsTick] = useState(0);
	useEffect(() => subscribePanelTabs(() => setTabsTick(n => n + 1)), []);
	// A view that takes the whole panel (a form, the settings) has it without the tabs.
	const panelTabsHeight = side && (panelOpen || panelShown > 0) && !(panelView && !panelView.activity) ? tabsHeight(Math.max(1, panelInner - 1), tabsRoom(drawGeo.panelRows)) : 0;
	const tabsOnScreen = panelOpen && panelTabsHeight > 0;
	useEffect(() => setPanelTabsShown(tabsOnScreen), [tabsOnScreen]);
	useEffect(() => () => setPanelTabsShown(false), []);
	const consoleRows = drawGeo.panelRows - panelTabsHeight;
	const panelViewRows = side ? Math.max(1, consoleRows - 1) : Math.max(1, rows - 1);
	const panelOutputRows = Math.max(0, consoleRows - 4 - (activityShown ? 1 : 0));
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

	const widthRef = useRef(Math.max(1, columns - 1));
	const {openMounts, settle, makeHost, dropMount, startOwner, focusBack, endOwner, togglePanel, submitRef, moveFocus, mouseListeners} = viewHosts({registry, log, graceMs, exit, setTail, refreshCatalog, setMain, setMainTitle, setMainHeader, setPanelView, setPanelOpen, setFocus, pending, live, listeners, panelEpoch, activityMounts, autoOpened, autoEpoch, owners, graceTimer, alive, clearGrace, widthRef});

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
	const {copyText, clearSelection, showCopied, copiedNotice, copyNotice} = useCopy({log, mouse, input, showPlain, suspendTerminal, stdout, alive, setSelection, dragRef});
	// The live end of the main view (a streaming answer) scrolls with the printed lines, as their last one.
	const shownLines = useMemo(() => (tail ? [...lines, tail] : lines), [lines, tail]);
	const linesRef = useRef(shownLines);
	linesRef.current = shownLines;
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
		const line = {id: newId(), text, tone, ...(actions && {actions}), ...(render && {render})};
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
		const added: PanelEntry[] = render ? [{id: newId(), text, tone, render}] : text.split(/\r?\n/).map(part => ({id: newId(), text: part, tone}));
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
		const id = newId();
		setSections(prev => beginSection(prev, {id, echo: start.line, caller: start.caller}, Date.now()));
		return {
			tee: (text, tone) => printPanel(text, tone, undefined, id),
			teeStyled: blocks => printPanelStyled(blocks, id),
			end: (status, note) => setSections(prev => endSection(prev, id, status, Date.now(), note)),
		};
	};

	const {mountActivity, mount} = mounts({log, setMain, setPanelView, setFocus, pending, live, activityMounts, openMounts, settle, makeHost, dropMount, startOwner, focusBack, setAnchor, toBottomRef, copyText, clearSelection, holdWelcome, printMain, redrawLines, transcriptScroll});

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

	const {runCommand} = commandRunner({log, mouse, input, exit, suspendTerminal, refreshCatalog, copyText, printMain, printMainStyled, mount, clearAll, commandBridge});

	useEffect(() => {
		for (const command of autostartCommands(registry.commands)) {
			let name = 'unknown';
			try {
				name = String(command.name);
			} catch {
				// quiet: a command object may throw on any read; it runs under "unknown"
			}
			void runCommand(command, name, [], printMain, printMainStyled);
		}
	}, [registry]);

	const {handleSubmit} = lineRunner({registry, log, exit, setSections, catalog, setHistory, panelOpen, side, useAscii, togglePanel, printMain, sideRef, printConsole, printConsoleStyled, runCommand});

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
		if (isTabKey(input, key)) {
			if (panelTabsShown()) nextPanelTab();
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
	const panelTabsRef = useRef<DOMElement>(null);
	const panelHintRef = useRef<DOMElement>(null);
	const transcriptHintRef = useRef<DOMElement>(null);
	// The dynamic part of the screen; the transcript takes the remaining rows.
	useEffect(() => {
		const height = (ref: {current: DOMElement | null}): number => (ref.current ? measureElement(ref.current).height : 0);
		return frameMetrics().setLiveHeightProbe(() => (mainViewRef.current ? height(headerRef) + height(mainViewRef) : height(consoleBodyRef)));
	}, []);
	const {handleMouse, shownPanelRows} = useAppMouse({log, setSections, expandAllRef, setFocus, pending, setDragShare, panelEase, snapshot, live, panelEpoch, widthRef, mouseListeners, wheel, layoutOf, selectionRef, setSelection, dragRef, clicksRef, shownRowsRef, press, clearSelection, copiedNotice, linesRef, transcriptBoxRef, redrawLines, transcriptScroll, scrollBy, scrollMain, mainToBottom, outputScroll, scrollPanel, panelToBottom, panelRef, promptMouse, mainViewRef, headerRef, consoleBodyRef, panelOutputRef, panelTabsRef, panelHintRef, transcriptHintRef});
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
				tabsRef={panelTabsRef}
				tabsHeight={panelTabsHeight}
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
				{consoleBody(panelInner, consoleRows - 1)}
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
