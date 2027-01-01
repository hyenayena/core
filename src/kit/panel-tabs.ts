import {sanitizeText} from '../hints/sanitize.js';

/** The tabs over the console in the side panel. Any module adds its own; without any the panel is all console. */

export type PanelTabLook = {
	columns: number;
	/** No more rows than this are shown. */
	maxRows: number;
	now: number;
	/** The frame of a mark that blinks; it comes again twice a second while the tab is `live`. */
	spinner: string;
};

export type PanelTab = {
	/** Of the module that adds it: `chat.plan`. A tab with the id of another takes its place. */
	id: string;
	/** Read at every draw, so it may count: `Plan 2/5`. */
	title(): string;
	/** Rows no wider than `columns`, styled or plain. `now` and `spinner` must not change how many there are. */
	rows(look: PanelTabLook): string[];
	/** It is drawn again as time goes by: clocks, a mark that blinks. */
	live?(): boolean;
	/** A left click on a row of it. */
	press?(x: number, y: number): void;
};

export type PanelTabHandle = {
	/** What it shows changed. */
	update(): void;
	remove(): void;
};

export const PANEL_TABS_MAX = 16;
const TITLE_MAX = 40;

const tabs = new Map<string, PanelTab>();
const listeners = new Set<() => void>();
let chosen: string | undefined;
let shown = false;
let folded = false;

const tell = (): void => {
	for (const fn of [...listeners]) {
		try {
			fn();
		} catch {
			// quiet: one listener's failure must not stop the others
		}
	}
};

export function addPanelTab(tab: PanelTab): PanelTabHandle {
	if (!tabs.has(tab.id) && tabs.size >= PANEL_TABS_MAX) throw new Error(`The panel has ${PANEL_TABS_MAX} tabs already`);
	tabs.set(tab.id, tab);
	tell();
	const mine = (): boolean => tabs.get(tab.id) === tab;
	return {
		update: () => {
			if (mine()) tell();
		},
		remove: () => {
			if (!mine()) return;
			tabs.delete(tab.id);
			tell();
		},
	};
}

export const panelTabs = (): PanelTab[] => [...tabs.values()];

/** The one whose rows are shown: the one the user chose while it is there, else the first. */
export const activePanelTab = (): PanelTab | undefined => (chosen === undefined ? undefined : tabs.get(chosen)) ?? tabs.values().next().value;

/** The user folded the tabs to the row of their titles. It stays so for tabs that come later. */
export const panelTabsFolded = (): boolean => folded;

export function foldPanelTabs(on: boolean): void {
	if (folded === on) return;
	folded = on;
	tell();
}

/** Shows a tab, unfolded; the one that is shown already folds. */
export function choosePanelTab(id: string): void {
	if (!tabs.has(id)) return;
	folded = !folded && activePanelTab()?.id === id;
	chosen = id;
	tell();
}

/** The next tab; after the last one they fold, and then the first is back. */
export function nextPanelTab(): void {
	const ids = [...tabs.keys()];
	if (ids.length === 0) return;
	const next = folded ? 0 : ids.indexOf(activePanelTab()!.id) + 1;
	folded = next === ids.length;
	if (!folded) chosen = ids[next];
	tell();
}

export function subscribePanelTabs(fn: () => void): () => void {
	listeners.add(fn);
	return () => void listeners.delete(fn);
}

/** The tabs are on the screen: the panel is open and has room for them. A module shows its part elsewhere when they are not. */
export const panelTabsShown = (): boolean => shown;

/** Told by the screen. */
export function setPanelTabsShown(on: boolean): void {
	if (shown === on) return;
	shown = on;
	tell();
}

// A module's code must not take the screen down with it.
export function tabTitle(tab: PanelTab): string {
	try {
		return sanitizeText(String(tab.title()), TITLE_MAX) || tab.id;
	} catch {
		return tab.id;
	}
}

export function tabRows(tab: PanelTab, look: PanelTabLook): string[] {
	try {
		const rows = tab.rows(look);
		return Array.isArray(rows) ? rows.slice(0, Math.max(0, look.maxRows)).map(String) : [];
	} catch {
		return ['This tab cannot be shown.'];
	}
}

export function tabLive(tab: PanelTab | undefined): boolean {
	try {
		return tab?.live?.() === true;
	} catch {
		return false;
	}
}
