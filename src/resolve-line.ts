import type {Command} from '../../../src/api.js';
import {hasUnsafeChars, MAX_LINE} from './agent/bridge.js';
import type {Registry} from './commands.js';
import type {Catalog} from './hints/catalog.js';
import {unknownCommandLines} from './hints/typo.js';
import {LineError, parseLine} from './parse-line.js';
import {isQuitLine} from './view/keys.js';

const fail = (message: string): Error => Object.assign(new Error(message), {exitCode: 2});

/** One console line to its command and arguments, or a usage error (exit code 2) that says what is wrong. */
export function resolveLine(line: string, registry: Registry, catalog: () => Catalog): {command: Command; name: string; args: string[]} {
	if (line.trim() === '') throw fail('The command line is empty');
	if (line.length > MAX_LINE) throw fail(`The command line is longer than ${MAX_LINE} characters`);
	if (hasUnsafeChars(line)) throw fail('The command line contains control or formatting characters');
	let parsed: ReturnType<typeof parseLine>;
	try {
		parsed = parseLine(line);
	} catch (err) {
		if (err instanceof LineError) throw fail(err.message);
		throw err;
	}
	if (!parsed || isQuitLine(parsed.line)) throw fail('The line is not a runnable command');
	const command: Command | undefined = registry.find(parsed.name);
	if (!command) {
		const [unknown, hint] = unknownCommandLines(catalog(), parsed.name);
		throw fail(hint === undefined ? unknown! : `${unknown}. ${hint}`);
	}
	return {command, name: parsed.name, args: parsed.args};
}
