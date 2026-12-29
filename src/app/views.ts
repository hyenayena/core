import {useRef} from 'react';
import type {FocusDirection, Logger, MountTarget, ViewHost} from '../../../../src/api.js';
import type {RunSource} from '../run-source.js';
import {buildCatalog} from '../hints/catalog.js';
import {sanitizeText} from '../hints/sanitize.js';
import {LineError, parseLine} from '../parse-line.js';
import {isHostKey} from '../view/keys.js';
import type {ViewCommandHost} from '../view/view-commands.js';
import type {ViewMouseHost} from '../mouse/view-mouse.js';
import type {ViewHeaderHost} from '../view/header.js';
import type {ViewTailHost} from '../view/tail.js';
import {tailLine} from '../transcript/tail.js';
import type {ActivityInfo, Focus, Line, Mounted, MouseListener, Pending} from './types.js';
import {MAX_MOUSE_LISTENERS, RUN_LINE_MAX, TITLE_MAX} from './limits.js';
import {SPLIT_MIN_COLUMNS} from './geometry.js';
import {subInfo} from './commands.js';
import type {Registry} from '../commands.js';

export type ViewHostsScope = {
	registry: Registry;
	log: Logger;
	graceMs: number;
	exit: (errorOrResult?: Error | unknown) => void;
	setTail: React.Dispatch<React.SetStateAction<Line | null>>;
	refreshCatalog: () => void;
	setMain: React.Dispatch<React.SetStateAction<Mounted | null>>;
	setMainTitle: React.Dispatch<React.SetStateAction<{title: string; detail: string} | undefined>>;
	setMainHeader: React.Dispatch<React.SetStateAction<{id: number; element: unknown} | undefined>>;
	setPanelView: React.Dispatch<React.SetStateAction<Mounted | null>>;
	setPanelOpen: React.Dispatch<React.SetStateAction<boolean>>;
	setFocus: React.Dispatch<React.SetStateAction<Focus>>;
	pending: React.RefObject<Record<MountTarget, Pending | null>>;
	live: React.RefObject<{columns: number; active: Focus; side: boolean; split: boolean; panelOpen: boolean; hasPanelView: boolean; hasHeader: boolean; mainColumns: number; panelInner: number; rows: number; panelViewRows: number; panelOutputRows: number}>;
	listeners: React.RefObject<Set<() => void>>;
	panelEpoch: React.RefObject<number>;
	activityMounts: React.RefObject<Map<number, ActivityInfo>>;
	autoOpened: React.RefObject<boolean>;
	autoEpoch: React.RefObject<number>;
	owners: React.RefObject<number>;
	graceTimer: React.RefObject<NodeJS.Timeout | null>;
	alive: React.RefObject<boolean>;
	clearGrace: () => void;
	widthRef: React.RefObject<number>;
};

/** The host a mounted view gets, and the panel that opens for an activity and closes after it. */
export function viewHosts({registry, log, graceMs, exit, setTail, refreshCatalog, setMain, setMainTitle, setMainHeader, setPanelView, setPanelOpen, setFocus, pending, live, listeners, panelEpoch, activityMounts, autoOpened, autoEpoch, owners, graceTimer, alive, clearGrace, widthRef}: ViewHostsScope) {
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

	return {openMounts, settle, makeHost, dropMount, startOwner, focusBack, endOwner, togglePanel, submitRef, moveFocus, mouseListeners};
}
