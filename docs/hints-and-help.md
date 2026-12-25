# Hints, help and console lines

How the prompt completes a line, how help is generated, and how a line becomes words. Back to the [README](../README.md).

## Command metadata

Hints and help both come from the fields of `Command` and `Subcommand` (host `src/api.ts`), so a module writes no help text.

| Field | What it is |
|---|---|
| `name`, `aliases`, `description` | |
| `usage` | The usage line, e.g. `chat ask <text>` |
| `subcommands` | Nested subcommands |
| `args` | `ArgumentDoc {name, description, optional?, repeatable?}`. `name` is the usage slot without `<>[]…`; flags are read from the usage |
| `options` | `OptionDoc {name, aliases?, value?, description, repeatable?}`. Names start with `-`, patterns like `--<field>` are allowed, no `value` means a switch |
| `notes` | Free-text lines, e.g. a grammar |

- **Caps:** 32 args, 64 options, 40 notes of 200 characters, all sanitised. A getter that throws drops that field.
- **One place:** the metadata is validated, sanitised (`sanitizeText`) and capped once, in `src/hints/catalog.ts`.
- **Rebuilt** when the console opens and after every command finishes, so a plugin may change its `subcommands` at runtime (the chat module lists the open chat's commands this way).
- **Lint:** `checkCommandDocs` (`kit/text.ts`) finds an empty, overlong or dot-ended description, a missing usage, a usage slot or option without a doc, a doc missing from the usage, and a declared `help` subcommand. The host test `tests/command-docs.test.ts` runs it over every installed command.

## Hints at the prompt

While you type with the cursor at the end of the line, core lists matching commands under it, then the subcommands of a known command, with a dimmed ghost completion after the cursor.

### Keys

| Key | Does |
|---|---|
| Tab | Accepts the selected suggestion (a space is appended) and keeps cycling on further presses |
| Shift+Tab | Cycles backwards; the first one without navigation takes the last item |
| ↑ / ↓ | Move the selection while the list has items and something was typed; otherwise browse the history. Down on a fresh line and Up with an empty history do nothing |
| Esc | After Tab: restores the original text and closes the list. After ↑/↓: only resets the selection. Otherwise closes the list; Up then goes to the history |
| → or End at the end of the line | Accept a prefix ghost, otherwise move the cursor |
| Enter | Runs the line exactly as typed. Only after ↑/↓ does the first Enter just complete the line (`mod `) and the second run it. After Tab or Shift+Tab it runs the visible line |
| Home, Ctrl+A, End, Ctrl+E, ←, → | Move the cursor |
| Ctrl+U | Deletes to the start |
| Backspace, Delete | Both delete backwards |
| Ctrl+C | Exits, also with the list open |

### Usage and documentation rows

- **Usage row:** a dim line when a known command or subcommand has `usage`. While you type arguments the current placeholder is bold and underlined: `chat ask ` highlights `<text>`. A variadic `<name>…` stays highlighted; flags and positions past the last slot are not.
- **Usage alone:** with no items left (`claude ask `) the row is not interactive. Tab and the ghost do nothing, →/End only move the cursor, Up recalls the history, Esc dismisses it, a cursor off the end hides it. Commands without `usage` get no name-only row.
- **Nested subcommand selected:** the usage row is that subcommand's.
- **`doc` row:** the description of the argument slot or option under the cursor.
- **After a `-`** the option names of the command are listed. A pattern option such as `--<field>` also claims concrete names like `--login`.

### Layout

- A compact dropdown under the word being completed (its column comes from the prompt as `ui.anchor`): a `▏` bar on the left, the selected row on the surface band with `›`. It shifts left when it would not fit, never past `columns - 1`.
- The words of the prompt are coloured by role: command, unknown word, subcommand, option, quoted word (`src/hints/syntax.ts`).
- `NO_COLOR` (non-empty) removes colours; bold, dim, underline, inverse and the `›` marker stay.
- The live frame never exceeds the terminal height minus one row, and no line the width minus one.

| Terminal | Hints |
|---|---|
| 17 rows or more | 7 rows |
| 11 to 16 rows | 4 rows |
| 10 rows or fewer | 2 rows (never more than rows - 2) |
| Below 20 columns | Only names |
| Below 8 columns | No list |

Extra items become `+N more`.

### Editing the line

- A long line scrolls horizontally on one row instead of wrapping.
- The cursor and Backspace work on graphemes.
- Pasted text is sanitised (tabs and newlines become spaces, escapes and all format characters are stripped) and never submits or accepts.
- The echo of a submitted line is sanitised and collapses runs of spaces.
- Names, aliases, usage and descriptions from plugins are sanitised before display.

### Errors

- **Unknown command:** `Unknown command: x`, then `Did you mean: y?` when a close match exists: a typed token of 2 or more characters, at distance 1 up to 4 characters and 2 above, or a prefix.
- **A command that throws** prints `Error: <message>` in red, extra lines indented by two spaces, at most 20 lines of 4096 characters, each sanitised. A message that cannot be read prints `unprintable error`, an empty one `unknown error`.
- **Broken entries:** `registry.find` ignores null or primitive entries and entries whose `name` getter throws. The first match wins.

### Not implemented

Planned only when requested:

- **Dynamic argument completion** (`Command.complete?`/`Candidate`): additive optional members, 150 ms timeout, debounce, sanitised, at most 50 candidates. `chat` would supply `--new`/`--provider`, `mod` the installed module names.
- **Shell completion** (`./yena <Tab>`) of nested subcommands and options. It offers command and first-level subcommand names.

## Help

- **`help`** lists the commands as a nested tree and ends with a muted row on quoting, `"a b"` or `'a b'`.
- **`help <command> [subcommand…]`** and **`<command> [subcommand…] help`** print Usage, the description, Arguments, Options, Subcommands, Notes and a hint for the next level.
- **`help <unknown>`** fails with `Error: Unknown command: x`.
- **Look:** bold headings, accent names, muted descriptions, no tones for policies. The plain form is the same text, and the assistant's `formatCommandList` stays plain.

**The `help` subcommand.** Core adds a safe one at every node that has subcommands. A command that declares its own keeps its policy and routing. A `help` that is an argument value, not the word right after the command path, is never intercepted.

**`ctx.showHelp(path?)`** is passed to commands in the UI, `runLine`, headless runs and the assistant bridge, not in autostart. A command that wants to show its help when it gets no arguments calls it, and falls back to printing its usage.

## Words and quotes

`src/parse-line.ts` (pure) turns a console line into words. The prompt, the assistant bridge, the headless entry, `./yena` lines and the scheduler all use it.

- **Split** on unquoted whitespace.
- **A quote opens** (`"` or `'`) only at the start of a word, or right after the first `=` of an option (`--name="a b"`).
- **It closes** at the same quote followed by whitespace or the end, so `"a b"c` is an error.
- **Escapes:** inside `"…"` only `\"` and `\\`. Elsewhere a backslash and a mid-word quote are literal (`don't`, `C:\x`, `\s+`).
- **`""`** is an empty argument.
- **Errors:** an unclosed quote and an empty command name (`LineError`, thrown by `parseLine`). The bridge returns `invalid`, the headless entry exits 2, the prompt prints the error in red and keeps the line in the history.
- **Back to a line:** `joinWords(words)` quotes what needs it (`quoteWord`), so the rebuilt line parses to the same words. The scheduler stores `cmd` lines this way.

The hints use `splitWords` in partial mode: a quoted word gets no items, and an open quote at the cursor counts as typing in progress.
