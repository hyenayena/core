# core

The console and the screen of yena, drawn with Ink: the command prompt with its hints and help, the area where other modules show their views, the settings screen, and the UI kit those modules draw with. It also runs a single line from the host terminal, and lets an assistant run console commands under a policy.

| | |
|---|---|
| Category | `ui` |
| Commands | `help`, `echo`, `settings`, `clear`, `exit`, `reload`, `export`, `import`, `ui` |
| Settings | the `Appearance`, `Time` and `Assistant` tabs |
| Depends on | nothing |
| Data | `<YENA_DATA>/core`: `appearance.json`, `exports/`, `backups/` |
| Not exported | `exports/`, `backups/` |
| For other modules | `src/kit/text.ts` (pure), `src/kit/ui.ts` (React and Ink), and the `ViewHost` a mounted view gets |

**More detail**

| Read | When you need |
|---|---|
| [docs/screen.md](docs/screen.md) | How the screen works: main view and side console, focus keys, scrolling, mouse, copying, settings |
| [docs/views.md](docs/views.md) | To show a view from your module: `ctx.mount`, `ViewHost`, title, header, mouse events, settings tabs |
| [docs/hints-and-help.md](docs/hints-and-help.md) | Completion at the prompt, generated help, command metadata, words and quotes |
| [docs/assistant-commands.md](docs/assistant-commands.md) | How an assistant runs console commands: policy, statuses, limits, what the user sees |
| [docs/kit.md](docs/kit.md) | To draw with core's kit: text, colours, glyphs, cards, inputs, motion |
| [docs/development.md](docs/development.md) | Logging, the gallery, tests, the manual terminal check |

The architecture notes are in the md hub, `/data/md/architecture/core/`.

## Commands

| Command | What it does | Assistant |
|---|---|---|
| `help [command] [subcommand…]` | Shows the commands, or the details of one | safe |
| `echo <text…>` | Prints text | safe |
| `settings` | Opens the settings screen | deny |
| `clear` | Clears the screen | confirm |
| `exit` | Exits the app | confirm |
| `reload` | Restarts yena; an open chat in this app is cut off | confirm |
| `export [file] [--no-encrypt]` | Saves modules and their data into one file | confirm |
| `import <file> [--yes]` | Restores such a file | deny |
| `ui gallery [section…] [options]` | Shows samples of the UI, see [docs/development.md](docs/development.md#gallery) | safe |

Commands with `autostart: true` (from any module) run once at startup without arguments.

## The screen in short

- **The app is full screen.** Your terminal's own screen and scrollback come back on exit.
- **Main view and console.** With a main view open (e.g. the chat), the console is a side panel on the right. Without one it owns the whole screen.
- **Startup alerts** from the host, e.g. after dev mode fell back to the image, stand under the welcome line.

| Key | Does |
|---|---|
| Tab (when there is nothing to complete), Ctrl+T, `§` | Opens or closes the side console |
| Shift+← / Shift+→ | Moves the input between the main view and the console |
| PageUp / PageDown, Shift+↑ / Shift+↓ | Scrolls by a page, by a line |
| End | Back to the bottom |
| Ctrl+O (console focused) | Opens or folds all command sections |
| `:q` as a whole line | Closes the side console, or exits when the console is the whole screen |
| Ctrl+C at the prompt | Exits |

All the rules are in [docs/screen.md](docs/screen.md).

## Running a line from the host terminal

```sh
./yena <console line>
./yena task new --name "a b"
```

Each shell argument is one word. The line runs without a UI.

| Exit code | Meaning |
|---|---|
| 0 | ok |
| 1 | error |
| 2 | unknown command or invalid line |

**How it works.** The host runs `src/cli.ts --run -- <words>`, which calls the `headless` file named in `yena.json` (`src/headless.ts`):

1. The words are joined with `joinWords`.
2. The line is checked like an assistant line: not empty, at most 4096 characters, no control or format characters, quotes closed.
3. The command is looked up in the registry and run with `ctx.headless = true`.

- **Output:** `print` writes sanitized text to stdout, `printStyled` the plain form of the blocks, never escapes.
- **Absent:** `mount`, `copyToClipboard` and `autostart`.

**Shell completion.** With `request.catalog` (host `src/cli.ts --catalog`) it prints the command list right after the registry is built, and returns.

- The lines are `<command>[ <sub>]<TAB><description>`, from `completionLines` (`src/hints/catalog-lines.ts`).
- Names are `[A-Za-z0-9._-]` up to 64 characters, at most 500 commands with 100 subcommands each, descriptions sanitized to 80 characters.
- No cache file is written.

## Export and import

**`export [file] [--no-encrypt]`** saves the installed modules, their versions, sources and data into one file, by default `core/exports/yena-<time>.yna`.

- **Left out:** what each module's `.yenarules` closes in its `[deny export]` section and `[deny read]` rules (the `rules` module). A module without the section exports no data.
- **Encryption:** on by default, with a password typed in a hidden prompt or a generated code word shown once. `--no-encrypt` writes a plain gzip tar under the same extension; import tells them apart by their first bytes.

**`import <file> [--yes]`**:

1. shows the plan: install, update, downgrade or unchanged per module, and what happens to each module's data;
2. asks (`--yes` skips the question, not the plan);
3. aligns the modules to the file's versions and replaces their data.

- **Backup:** the replaced files go to `core/backups/import-<time>`.
- **Restart yena** afterwards.
- **Import only files you made yourself.** Modules that cannot be reinstalled from a remote commit carry their code in the file, and importing it runs install scripts.
- **Limits:** the file is read up to 256 MiB unpacked. A wrong password or a damaged file changes nothing.

## For other modules

- **Import only the kit** (`src/kit/text.ts`, `src/kit/ui.ts`), through one adapter file of your own, and nothing else of core's source.
- **Take colours and glyphs from the kit.** Modules write no SGR codes themselves.
- **Feature-detect** the optional members of `ViewHost`: an older core lacks them.
- **Write no help text.** Fill in the command's metadata and core generates hints and help from it.
- **Command contracts:** commands receive a `CommandContext`, see `src/api.ts` in the host.

## Data

| Path under `<YENA_DATA>/core` | What it holds |
|---|---|
| `appearance.json` | Settings: colours, title bar, mouse, motion, console width, time zone, assistant commands |
| `exports/` | Files written by `export` |
| `backups/import-<time>` | Files that an import replaced |

## Development

From the module: `npm test` and `npm run typecheck`. See [docs/development.md](docs/development.md).
