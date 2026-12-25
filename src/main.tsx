import React from 'react';
import {render} from 'ink';
import type {ModuleMain} from '../../../src/api.js';
import App from './app.js';
import {createRegistry} from './commands.js';
import {APP_TITLE, setTerminalTitle} from './view/title.js';
import {loadPrefs} from './view/prefs.js';
import {createInputProxy} from './mouse/input.js';
import {createMouseTerminal} from './mouse/terminal.js';
import {createScreen} from './view/screen.js';
import {frameMetrics, startFrameMetrics} from './kit/frame-metrics.js';

const main: ModuleMain = yena => {
	startFrameMetrics({log: yena.log});
	setTerminalTitle(process.stdout, APP_TITLE);
	loadPrefs(yena.dataDir);
	const registry = createRegistry(yena.commands, yena.log, {
		transfer: {modules: yena.modules, build: yena.build, dataDir: yena.dataDir, log: yena.log},
		events: yena.events,
		...(yena.reload && {reload: yena.reload}),
		...(yena.service && {service: yena.service}),
	});
	const proxy = process.stdin.isTTY ? createInputProxy(process.stdin) : undefined;
	const mouse = proxy ? createMouseTerminal(process.stdout, proxy) : undefined;
	if (mouse) process.once('exit', () => mouse.shutdown());
	render(<App registry={registry} log={yena.log} mouse={mouse} input={proxy} alerts={yena.alerts} events={yena.events} build={yena.build} />, {
		...(proxy ? {stdin: proxy.stream as unknown as NodeJS.ReadStream} : {}),
		stdout: createScreen(process.stdout),
		exitOnCtrlC: false,
		onRender: ({renderTime}: {renderTime: number}) => frameMetrics().render(renderTime),
		alternateScreen: true,
		// UI-9: rewrite only changed rows; a full erase + rewrite per frame flickers in terminals without synchronized output (macOS Terminal).
		incrementalRendering: true,
	});
};

export default main;
