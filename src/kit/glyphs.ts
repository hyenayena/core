export type GlyphDef = {readonly char: string; readonly ascii?: string};

export const GLYPHS = Object.freeze({
	bullet: {char: '●', ascii: '*'},
	ellipsis: {char: '…', ascii: '.'},
	marker: {char: '›', ascii: '>'},
	arrow: {char: '→', ascii: '>'},
	check: {char: '✓', ascii: 'v'},
	cross: {char: '✗', ascii: 'x'},
	warning: {char: '⚠', ascii: '!'},
	gear: {char: '⚙', ascii: '*'},
	hRule: {char: '─', ascii: '-'},
	vRule: {char: '│', ascii: '|'},
	cornerTl: {char: '╭', ascii: '+'},
	cornerTr: {char: '╮', ascii: '+'},
	cornerBl: {char: '╰', ascii: '+'},
	cornerBr: {char: '╯', ascii: '+'},
	tee: {char: '├', ascii: '+'},
	bar: {char: '▏', ascii: '|'},
	fold: {char: '⋯', ascii: '~'},
	minus: {char: '−', ascii: '-'},
	fileCode: {char: '◇', ascii: '*'},
	fileDoc: {char: '¶', ascii: '#'},
	fileData: {char: '≡', ascii: '='},
	fileShell: {char: '$', ascii: '$'},
	fileOther: {char: '▫', ascii: '-'},
	toolRead: {char: '▤', ascii: '<'},
	toolSearch: {char: '⌕', ascii: '?'},
	toolEdit: {char: '✎', ascii: '*'},
	toolShell: {char: '$', ascii: '$'},
	toolWeb: {char: '⊕', ascii: '@'},
	toolAgent: {char: '✦', ascii: '&'},
	toolTask: {char: '☰', ascii: '#'},
	todo: {char: '○', ascii: 'o'},
	toolOther: {char: '◦', ascii: '-'},
	wrap: {char: '↪', ascii: '>'},
	meterOn: {char: '▰', ascii: '#'},
	meterOff: {char: '▱', ascii: '-'},
	branch: {char: '⎇', ascii: '@'},
	prompt: {char: '❯', ascii: '>'},
	shell: {char: '!', ascii: '!'},
} satisfies Record<string, GlyphDef>);

export type GlyphName = keyof typeof GLYPHS;

export const SPINNER = Object.freeze({
	frames: Object.freeze(['⣾', '⣽', '⣻', '⢿', '⡿', '⣟', '⣯', '⣷']),
	ascii: Object.freeze(['|', '/', '-', '\\']),
	intervalMs: 120,
});

export function glyph(name: GlyphName, options: {ascii?: boolean} = {}): string {
	const g: GlyphDef = GLYPHS[name];
	return options.ascii === true ? (g.ascii ?? g.char) : g.char;
}

// `star` grows and shrinks (frame 0 is full, so a still spinner reads as a star); `blink` is a dot that is there, then not.
export const SPINNER_STYLES = Object.freeze({
	braille: SPINNER,
	star: Object.freeze({frames: Object.freeze(['✻', '✽', '✻', '✶', '✳', '✢', '·', '✢', '✳', '✶']), ascii: Object.freeze(['*', '+', '.', '+']), intervalMs: 160}),
	blink: Object.freeze({frames: Object.freeze(['⏺', ' ']), ascii: Object.freeze(['*', ' ']), intervalMs: 500}),
});

export type SpinnerStyle = keyof typeof SPINNER_STYLES;

export function spinnerFrames(options: {ascii?: boolean; style?: SpinnerStyle} = {}): readonly string[] {
	const s = SPINNER_STYLES[options.style ?? 'braille'];
	return options.ascii === true ? s.ascii : s.frames;
}

export function spinnerFrame(tick: number, options: {ascii?: boolean; style?: SpinnerStyle} = {}): string {
	const frames = spinnerFrames(options);
	const n = frames.length;
	return frames[(((Math.floor(tick) % n) + n) % n)] as string;
}

export function asciiGlyphs(env: Readonly<Record<string, string | undefined>>): boolean {
	const term = env['TERM'];
	if (term === 'linux' || term === 'dumb') return true;
	const locale = [env['LC_ALL'], env['LC_CTYPE'], env['LANG']].find(v => v !== undefined && v !== '');
	return locale !== undefined && !/utf-?8/i.test(locale);
}
