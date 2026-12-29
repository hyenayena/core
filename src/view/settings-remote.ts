import type {SettingsTab, UiCalls} from '../../../../src/api.js';

/** A setting as a yena app gets it: its value read here, nothing to run. */
export type RemoteSetting = {
	key: string;
	label: string;
	description?: string;
	options: {value: string; label: string; description?: string; details?: readonly string[]}[];
	inline?: {row: string; label?: string; section?: string};
	readOnly?: string;
	value?: string;
	error?: string;
};
export type RemoteAction = {key: string; label: string; description?: string; line?: string; text?: {label: string; hint?: string; maxLength?: number; initial: string}};
export type RemoteTab = {title: string; settings: RemoteSetting[]; actions: RemoteAction[]};

const MAX_TEXT = 4096;
const text = (v: unknown, what: string, max = 200): string => {
	if (typeof v !== 'string' || v.length > max) throw new Error(`Invalid settings call: ${what}`);
	return v;
};
const fail = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 500);

/**
 * The service's settings for a yena app: `tabs` reads every tab with its values; `set` sets one of a setting's
 * options; `text` sets an action's text. The app keeps its own Appearance tab.
 */
export function settingsCalls(tabs: () => SettingsTab[]): UiCalls {
	const find = (arg: unknown) => {
		const r = (typeof arg === 'object' && arg !== null ? arg : {}) as Record<string, unknown>;
		const title = text(r['tab'], 'tab');
		const key = text(r['key'], 'key');
		const value = text(r['value'], 'value', MAX_TEXT);
		const tab = tabs().find(t => t.title === title);
		if (!tab) throw new Error(`No settings tab "${title.slice(0, 40)}"`);
		return {tab, key, value};
	};
	return {
		tabs: async () =>
			Promise.all(
				tabs().map(async (t): Promise<RemoteTab> => ({
					title: t.title,
					settings: await Promise.all(
						t.settings.map(async s => {
							const {get: _get, set: _set, ...plain} = s;
							try {
								const value = await s.get();
								return {...plain, ...(value !== undefined && {value})};
							} catch (error) {
								return {...plain, error: fail(error)};
							}
						}),
					),
					actions: await Promise.all(
						(t.actions ?? []).map(async a => {
							const {open: _open, text: field, ...plain} = a;
							if (!field) return plain;
							const {initial, set: _set, ...rest} = field;
							// quiet: the field opens empty
							return {...plain, text: {...rest, initial: await Promise.resolve(initial()).catch(() => '')}};
						}),
					),
				})),
			),
		set: async arg => {
			const {tab, key, value} = find(arg);
			const setting = tab.settings.find(s => s.key === key);
			if (!setting) throw new Error(`No setting "${key.slice(0, 40)}" in ${tab.title}`);
			if (setting.readOnly) throw new Error(setting.readOnly);
			if (!setting.options.some(o => o.value === value)) throw new Error(`"${value.slice(0, 40)}" is not one of its options`);
			await setting.set(value);
		},
		text: async arg => {
			const {tab, key, value} = find(arg);
			const field = tab.actions?.find(a => a.key === key)?.text;
			if (!field) throw new Error(`No text "${key.slice(0, 40)}" in ${tab.title}`);
			if (field.maxLength !== undefined && value.length > field.maxLength) throw new Error(`At most ${field.maxLength} characters`);
			await field.set(value);
		},
	};
}
