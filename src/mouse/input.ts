import {Readable} from 'node:stream';
import {countInput} from '../kit/frame-metrics.js';
import {createMouseTokenizer, decode, type MouseInputEvent} from './sgr.js';

export type InputSource = {
	setEncoding(encoding: BufferEncoding): unknown;
	on(event: 'readable', listener: () => void): unknown;
	removeListener(event: 'readable', listener: () => void): unknown;
	read(): string | Buffer | null;
	setRawMode?: (mode: boolean) => unknown;
	isRaw?: boolean;
	ref?: () => unknown;
	unref?: () => unknown;
};

type TimerHandle = {unref?: () => unknown};
export type ProxyTimers = {
	setTimeout(fn: () => void, ms: number): TimerHandle;
	clearTimeout(handle: TimerHandle): void;
	setImmediate?(fn: () => void): TimerHandle;
	clearImmediate?(handle: TimerHandle): void;
};

export type ProxyStream = Readable & {
	readonly isTTY: true;
	readonly isRaw: boolean;
	setRawMode(mode: boolean): ProxyStream;
	ref(): ProxyStream;
	unref(): ProxyStream;
};

export type InputProxy = {
	stream: ProxyStream;
	onMouse(listener: (e: MouseInputEvent) => void): () => void;
	setEnabled(on: boolean): void;
	holdRawModeErrors(): () => unknown;
};

// A lone ESC or a split report released too early reaches the chat as an Esc key press and interrupts
// the running turn (TASK-30); docker exec and a busy event loop easily delay the rest of a sequence.
const SHORT_HOLD_MS = 50;
const LONG_HOLD_MS = 100;

const defaultSize = () => ({columns: process.stdout.columns ?? 0, rows: process.stdout.rows ?? 0});

export function createInputProxy(
	source: InputSource,
	options: {timers?: ProxyTimers; size?: () => {columns: number; rows: number}} = {},
): InputProxy {
	const timers: ProxyTimers = options.timers ?? {
		setTimeout: (fn, ms) => setTimeout(fn, ms),
		clearTimeout: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
		setImmediate: fn => setImmediate(fn),
		clearImmediate: handle => clearImmediate(handle as ReturnType<typeof setImmediate>),
	};
	const size = options.size ?? defaultSize;
	const tokenizer = createMouseTokenizer();
	const listeners = new Set<(e: MouseInputEvent) => void>();
	let enabled = false;
	let attached = false;
	let timer: TimerHandle | undefined;
	let deferred: TimerHandle | undefined;
	let holding = false;
	let heldError: {error: unknown} | undefined;

	const readable = new Readable({read() {}, encoding: 'utf8'});
	const stream = readable as ProxyStream;

	const cancelTimer = () => {
		if (deferred !== undefined) {
			timers.clearImmediate?.(deferred);
			deferred = undefined;
		}
		if (timer === undefined) return;
		timers.clearTimeout(timer);
		timer = undefined;
	};

	const release = () => {
		timer = undefined;
		deferred = undefined;
		const text = tokenizer.flush();
		if (text) stream.push(text);
	};

	// Timers run before the poll phase reads stdin, so after a stalled loop the rest of the sequence may
	// already be waiting: release only after one more turn of the loop has had the chance to read it.
	const expire = () => {
		timer = undefined;
		if (!timers.setImmediate) return release();
		deferred = timers.setImmediate(release);
	};

	const schedule = (ms: number) => {
		timer = timers.setTimeout(expire, ms);
		timer.unref?.();
	};

	const dispatch = (event: MouseInputEvent) => {
		for (const listener of [...listeners]) {
			try {
				listener(event);
			} catch {
				// quiet: one listener's failure must not stop the event for the others
			}
		}
	};

	const handle = (chunk: string) => {
		countInput();
		cancelTimer();
		const result = tokenizer.push(chunk);
		if (result.text) stream.push(result.text);
		if (enabled && result.events.length > 0) {
			let screen: {columns: number; rows: number};
			try {
				screen = size();
			} catch {
				screen = {columns: 0, rows: 0};
			}
			for (const raw of result.events) {
				const event = decode(raw, screen.columns, screen.rows);
				if (event) dispatch(event);
			}
		}
		if (result.flushable && !enabled) {
			release();
		} else if (result.hold !== 'none') {
			schedule(result.hold === 'short' ? SHORT_HOLD_MS : LONG_HOLD_MS);
		}
	};

	const onSourceReadable = () => {
		let chunk: string | Buffer | null;
		while ((chunk = source.read()) !== null) handle(String(chunk));
	};

	const attach = () => {
		if (attached) return;
		attached = true;
		source.setEncoding('utf8');
		source.on('readable', onSourceReadable);
	};

	const detach = () => {
		if (!attached) return;
		attached = false;
		source.removeListener('readable', onSourceReadable);
	};

	readable.on('newListener', (event: string | symbol) => {
		if (event === 'readable') attach();
	});
	readable.on('removeListener', (event: string | symbol) => {
		if (event === 'readable' && readable.listenerCount('readable') === 0) detach();
	});

	Object.defineProperty(stream, 'isTTY', {value: true});
	Object.defineProperty(stream, 'isRaw', {get: () => source.isRaw === true});
	stream.setRawMode = (mode: boolean) => {
		try {
			source.setRawMode?.(mode);
		} catch (error) {
			if (!holding) throw error;
			heldError ??= {error};
		}
		return stream;
	};
	stream.ref = () => {
		source.ref?.();
		return stream;
	};
	stream.unref = () => {
		source.unref?.();
		return stream;
	};
	stream.setEncoding = (encoding?: BufferEncoding) => {
		if (encoding !== undefined && encoding.toLowerCase() !== 'utf8' && encoding.toLowerCase() !== 'utf-8') {
			throw new Error(`Unsupported input encoding: ${encoding}`);
		}
		return stream;
	};

	return {
		stream,
		onMouse(listener) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		setEnabled(on) {
			enabled = on;
			tokenizer.setX10(on);
		},
		holdRawModeErrors() {
			holding = true;
			return () => {
				holding = false;
				const held = heldError;
				heldError = undefined;
				return held?.error;
			};
		},
	};
}
