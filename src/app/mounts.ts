import type {CommandContext, Logger, MountControl, MountTarget, PrintOptions, UiElement, ViewHost} from '../../../../src/api.js';
import type {AgentViewHandle} from '../agent/bridge.js';
import type {ScrollEase} from '../kit/scroll-ease.js';
import type {ThemeTone} from '../kit/theme.js';
import type {ViewMouseHost} from '../mouse/view-mouse.js';
import type {Anchor} from '../transcript/scroll.js';
import type {ViewHeaderHost} from '../view/header.js';
import type {ViewTailHost} from '../view/tail.js';
import type {ViewCommandHost} from '../view/view-commands.js';
import {newMountId} from './ids.js';
import type {ActivityInfo, Focus, Line, Mounted, Pending} from './types.js';

export type MountsScope = {
	log: Logger;
	setMain: React.Dispatch<React.SetStateAction<Mounted | null>>;
	setPanelView: React.Dispatch<React.SetStateAction<Mounted | null>>;
	setFocus: React.Dispatch<React.SetStateAction<Focus>>;
	pending: React.RefObject<Record<MountTarget, Pending | null>>;
	live: React.RefObject<{columns: number; active: Focus; side: boolean; split: boolean; panelOpen: boolean; hasPanelView: boolean; hasHeader: boolean; mainColumns: number; panelInner: number; rows: number; panelViewRows: number; panelOutputRows: number}>;
	activityMounts: React.RefObject<Map<number, ActivityInfo>>;
	openMounts: React.RefObject<Set<number>>;
	settle: (target: MountTarget, id: number, error?: Error) => void;
	makeHost: (target: MountTarget, mountId: number) => ViewHost & ViewMouseHost & ViewCommandHost & ViewHeaderHost & ViewTailHost;
	dropMount: (target: MountTarget, mountId: number) => void;
	startOwner: () => void;
	focusBack: React.RefObject<number | undefined>;
	setAnchor: React.Dispatch<React.SetStateAction<Anchor | null>>;
	toBottomRef: React.RefObject<boolean>;
	copyText: (text: string) => boolean;
	clearSelection: () => void;
	holdWelcome: () => void;
	printMain: (text: string, tone?: ThemeTone, options?: PrintOptions) => void;
	redrawLines: (which: (l: Line) => boolean) => void;
	transcriptScroll: React.RefObject<ScrollEase | undefined>;
};

/** Shows the view of a command in the main column or the console. */
export function mounts({log, setMain, setPanelView, setFocus, pending, live, activityMounts, openMounts, settle, makeHost, dropMount, startOwner, focusBack, setAnchor, toBottomRef, copyText, clearSelection, holdWelcome, printMain, redrawLines, transcriptScroll}: MountsScope) {
	const mountActivity = (
		build: (control: MountControl) => UiElement,
		print: (text: string) => void,
		agent: boolean,
	): AgentViewHandle => {
		const refused = (error: Error): AgentViewHandle => ({done: Promise.reject(error), close: () => {}});
		if (pending.current.panel) return refused(new Error('A view is already mounted'));
		const id = newMountId();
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
				const id = newMountId();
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

	return {mountActivity, mount};
}
