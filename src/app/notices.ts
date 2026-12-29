import type {BuildInfo} from '../../../../src/api.js';
import {sanitizeText} from '../hints/sanitize.js';
import type {ThemeTone} from '../kit/theme.js';
import {type BannerNotes, formatBanner} from '../kit/banner.js';
import type {Line} from './types.js';
import {newId} from './ids.js';

/** The first lines of the console: the banner, the welcome, alerts. */
// A view may print its first lines late (the chat's banner intro); the welcome waits so it does not jump below them.
export const WELCOME_HOLD_MS = 2000;

export const WELCOME = 'yena — type "help" for the list of commands';

export const WELCOME_WITH_VIEW = [
	'press Tab (or Ctrl+T) to open the console',
	'Shift+← / Shift+→ move the focus between the chat and the console',
	'in the console: "help" lists the commands, "settings" opens the settings',
].join('\n');

/** The Yena banner as a console line: the logo, the versions and the modules, drawn again at each width. */
export function bannerLine(build: BuildInfo, notes?: BannerNotes): Line {
	const scrub = (s: string) => sanitizeText(s, 400);
	const draw = (columns: number) => formatBanner({build, model: null, columns, ...(notes && {notes: notes.get()})}, scrub);
	return {id: newId(), text: draw(80), render: w => draw(w), banner: true};
}

export const MAX_ALERTS = 5;

export const ALERT_CHARS = 300;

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
