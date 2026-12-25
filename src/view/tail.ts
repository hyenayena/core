/** The live end of the transcript: rows a main view keeps changing (a streaming answer) until it prints them. */
export type ViewTailHost = {
	/** Rows no wider than the view's columns less one; an empty list takes the tail away. */
	setTail(rows: readonly string[]): void;
};
