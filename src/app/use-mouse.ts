import {useRef} from 'react';
import {type DOMElement, measureElement} from 'ink';
import type {Logger, MountTarget} from '../../../../src/api.js';
import {type PanelRow, type PanelSection, toggleFold} from '../panel/sections.js';
import {actionAt} from '../transcript/actions.js';
import {getPrefs, setPrefs} from '../view/prefs.js';
import {areaAt, inside, type Rect, toLocal, wheelDelta} from '../mouse/hit.js';
import type {MouseInputEvent} from '../mouse/sgr.js';
import type {ViewMouseEvent} from '../mouse/view-mouse.js';
import {renderedLine, type VisibleRow} from '../transcript/scroll.js';
import {emptySpan, type LayoutOf, lineSpan, type Mark, markAt, selectedText, type Span, spanOf, wordSpan} from '../transcript/selection.js';
import {MULTI_CLICK_MS} from './limits.js';
import {shareAtBorder} from './geometry.js';
import type {Focus, Line, MouseListener, Pending} from './types.js';
import type {EasedSize} from '../kit/eased-size.js';
import type {ScrollEase, WheelAccel} from '../kit/scroll-ease.js';
import {activePanelTab, choosePanelTab, foldPanelTabs, panelTabsFolded, panelTabsShown} from '../kit/panel-tabs.js';
import {tabBar} from '../panel/tabs.js';
import type {PressFlash} from '../kit/press-flash.js';

export type UseAppMouseScope = {
	log: Logger;
	setSections: React.Dispatch<React.SetStateAction<PanelSection[]>>;
	expandAllRef: React.RefObject<boolean>;
	setFocus: React.Dispatch<React.SetStateAction<Focus>>;
	pending: React.RefObject<Record<MountTarget, Pending | null>>;
	setDragShare: React.Dispatch<React.SetStateAction<number | null>>;
	panelEase: React.RefObject<EasedSize | undefined>;
	snapshot: {columns: number; active: Focus; side: boolean; split: boolean; panelOpen: boolean; hasPanelView: boolean; hasHeader: boolean; mainColumns: number; panelInner: number; rows: number; panelViewRows: number; panelOutputRows: number};
	live: React.RefObject<{columns: number; active: Focus; side: boolean; split: boolean; panelOpen: boolean; hasPanelView: boolean; hasHeader: boolean; mainColumns: number; panelInner: number; rows: number; panelViewRows: number; panelOutputRows: number}>;
	panelEpoch: React.RefObject<number>;
	widthRef: React.RefObject<number>;
	mouseListeners: React.RefObject<Record<MountTarget, Set<MouseListener>>>;
	wheel: WheelAccel;
	layoutOf: LayoutOf;
	selectionRef: React.RefObject<Span | null>;
	setSelection: (span: Span | null) => void;
	dragRef: React.RefObject<{anchor: Mark; moved: boolean} | null>;
	clicksRef: React.RefObject<{at: number; x: number; y: number; count: number}>;
	shownRowsRef: React.RefObject<VisibleRow[]>;
	press: PressFlash;
	clearSelection: () => void;
	copiedNotice: (text: string) => void;
	linesRef: React.RefObject<Line[]>;
	transcriptBoxRef: React.RefObject<DOMElement | null>;
	redrawLines: (which: (l: Line) => boolean) => void;
	transcriptScroll: React.RefObject<ScrollEase | undefined>;
	scrollBy: (delta: number) => undefined;
	scrollMain: (delta: number) => void;
	mainToBottom: () => void;
	outputScroll: React.RefObject<ScrollEase | undefined>;
	scrollPanel: (delta: number) => void;
	panelToBottom: () => void;
	panelRef: React.RefObject<DOMElement | null>;
	promptMouse: React.RefObject<((e: MouseInputEvent) => boolean) | null>;
	mainViewRef: React.RefObject<DOMElement | null>;
	headerRef: React.RefObject<DOMElement | null>;
	consoleBodyRef: React.RefObject<DOMElement | null>;
	panelOutputRef: React.RefObject<DOMElement | null>;
	panelTabsRef: React.RefObject<DOMElement | null>;
	panelHintRef: React.RefObject<DOMElement | null>;
	transcriptHintRef: React.RefObject<DOMElement | null>;
};

/** The mouse: views, selection, the border, the console. */
export function useAppMouse({log, setSections, expandAllRef, setFocus, pending, setDragShare, panelEase, snapshot, live, panelEpoch, widthRef, mouseListeners, wheel, layoutOf, selectionRef, setSelection, dragRef, clicksRef, shownRowsRef, press, clearSelection, copiedNotice, linesRef, transcriptBoxRef, redrawLines, transcriptScroll, scrollBy, scrollMain, mainToBottom, outputScroll, scrollPanel, panelToBottom, panelRef, promptMouse, mainViewRef, headerRef, consoleBodyRef, panelOutputRef, panelTabsRef, panelHintRef, transcriptHintRef}: UseAppMouseScope) {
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

	// Over the tabs: a click chooses one, folds them or goes to the one shown; nothing else scrolls from there.
	const tabsMouse = (e: MouseInputEvent): boolean => {
		if (!panelTabsShown() || !panelTabsRef.current) return false;
		const rect = measureElement(panelTabsRef.current);
		if (!inside(rect, e.x, e.y)) return false;
		if (e.kind !== 'press' || e.button !== 'left') return e.kind !== 'release';
		clearSelection();
		const {x, y} = toLocal(rect, e.x, e.y);
		if (y === 0) {
			const spot = tabBar(rect.width - 1).spots.find(s => x >= s.from && x < s.to);
			if (spot?.id !== undefined) choosePanelTab(spot.id);
			else if (spot) foldPanelTabs(!panelTabsFolded());
		} else if (!panelTabsFolded() && y >= 2 && y < rect.height - 1) {
			try {
				activePanelTab()?.press?.(x, y - 2);
			} catch (error) {
				log.warn('panel tab failed', {errClass: error instanceof Error ? error.name : typeof error});
			}
		}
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
		if (area === 'panel' && e.kind !== 'drag' && tabsMouse(e)) return;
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

	return {handleMouse, shownPanelRows};
}
