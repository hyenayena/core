import type {PrintAction, RenderedPrint, UiElement} from '../../../../src/api.js';
import type {ThemeTone} from '../kit/theme.js';
import type {MouseInputEvent} from '../mouse/sgr.js';
import type {ViewMouseEvent} from '../mouse/view-mouse.js';

/** What the main screen keeps: lines, views, their mouse listeners. */
export type Line = {id: number; text: string; tone?: ThemeTone; welcome?: boolean; alert?: boolean; banner?: boolean; actions?: readonly PrintAction[]; render?: (width: number) => string | RenderedPrint; wrapped?: {width: number; rows: string[]} | undefined};

export type Pending = {id: number; resolve: () => void; reject: (error: Error) => void};

export type Mounted = {id: number; element: UiElement; activity?: boolean};

export type ActivityInfo = {agent: boolean};

export type Focus = 'main' | 'panel';

export type MouseListener = {mountId: number; fn: (event: ViewMouseEvent) => boolean | void};

export type AppMouse = {
	onMouse(listener: (e: MouseInputEvent) => void): () => void;
	setWanted(on: boolean): void;
	pause(): void;
	resume(): void;
};
