import type {Command} from '../../../../src/api.js';
import type {CatalogSub} from '../hints/catalog.js';
import type {ViewCommandInfo} from '../view/view-commands.js';

export const autostartCommands = (commands: Command[]): Command[] =>
	commands.filter(command => {
		try {
			return command?.autostart === true && typeof command.run === 'function';
		} catch {
			return false;
		}
	});

export const subInfo = (s: CatalogSub): ViewCommandInfo => ({
	name: s.name,
	description: s.description,
	...(s.usage !== '' && {usage: s.usage}),
	...(s.aliases.length > 0 && {aliases: [...s.aliases]}),
	...(s.subs.length > 0 && {subcommands: s.subs.map(subInfo)}),
});
