# Assistant commands

How an assistant module lists and runs console commands: the policy, the results, the limits and what the user sees. Back to the [README](../README.md).

Core gives user and autostart commands a `ctx.commandBridge` (`CommandBridge` from the host `src/api.ts`). `src/agent/bridge.ts` (no React) does the work; `app.tsx` creates one bridge per `App`.

## Policy

Each command declares `Command.agent` / `Subcommand.agent`:

| Value | Meaning |
|---|---|
| `safe` | Runs without asking |
| `confirm` | Runs only when the caller's `confirm` callback returns true. There is no "always allow" |
| `deny` | Never runs |
| missing or invalid | `confirm` |

The deepest declared policy on the subcommand path (names or aliases) wins, else the one inherited from the parent or the command.

The user's setting (`Assistant` tab, `agentCommands` in `appearance.json`):

| Value | Meaning |
|---|---|
| `policy` (default) | As each command declares |
| `ask` | `safe` is tightened to `confirm` |
| `off` | Never |

## Running a line

`run({line, caller, confirm?, signal?, timeoutMs?})` never throws. It returns a status:

| Status | When |
|---|---|
| `ok` | The command finished |
| `error` | The command failed |
| `invalid` | Empty, over 4096 characters, any control or format character, `:q`, an unclosed quote or an empty command name. The message says why; lines are rejected, never sanitised |
| `unknown` | No such command |
| `denied`, `declined`, `off` | The policy, the user or the setting said no |
| `busy` | Another agent run is on: one at a time, held until the command really settles |
| `timeout` | Default 60 s, clamped to 1 s to 10 min; it stands still while the command asks the user |
| `aborted` | The caller's signal |

### What the command gets

A restricted context:

| Member | Behaviour |
|---|---|
| `print` | Captured after `sanitizeBlock`, see below |
| `printStyled` | The console shows the styled blocks; the captured output, and so the model, gets their plain form (`plainLines`). Without `teeStyled` in the bridge deps the plain text is echoed instead |
| `clear`, `exit` | |
| `signal` | Aborted on timeout or abort |
| `mount` | Only `{target: 'panel'}`. The view's `control.print` is the run's `print`, so it lands in the captured output |
| `caller` | Who asked, after core's sanitiser |

- **`caller`** is `agent` when the request names none; the scheduler passes `scheduler`, claude's console tools `yena`. It is set only for runs through the bridge, never for lines the user types (host type `CommandContext.caller?`). Commands that treat unattended runs differently read it from there: claude's `start` runs on an API key only.
- **Absent:** `suspend`, `copyToClipboard` and `commandBridge`. Other view commands fail with their own "needs an interface" error, and an assistant cannot recurse.
- **`mount` rejects:**

| Case | Message |
|---|---|
| The default target or `main` | `Assistant commands can only show views in the console panel` |
| A `build` that is not a function | `A view needs a build function` |
| After the run ended | `The assistant command has ended` |

**Views of a run** are closed when it settles. On timeout or abort the signal is aborted first, then the views are closed. `busy` is released only after a settle-time close.

### How much output is captured

At most 24 Ki characters and 600 lines (`src/agent/capture.ts`), then `truncated` is set. The first two thirds and the last third are kept and the middle becomes `… [N lines, M characters omitted] …`, so totals and errors printed last survive. The budget stays under the ~25k-token limit for an MCP result in Claude Code.

The caller `yena` gets a larger capture, 192 KiB and 4000 lines (`BUFFERED_CALLER`), and keeps long outputs in the [output store](#output-store).

## What the user sees

Everything is shown in the console (panel or scrollback): the line with the caller's name, the output, and a footer for results that are not ok. Agent lines do not enter the history.

**The console opens itself** for every executed agent run and every activity view, when it is closed and a main view exists. A wide terminal keeps the focus in the chat; below 60 columns the panel takes it.

**It closes itself** 3 s after the last such run or view ends, and the focus returns to the main view.

- A new run or view inside those 3 s cancels the close.
- A console that was already open is never closed.
- Neither is one the user touched: a toggle, moving the focus between areas, a click that changes the focus, any key while the console has the focus, a mouse press or wheel over the console.

### Activity views

Any command with `ctx.mount` may pass `{target: 'panel', activity: true}` (`MountOptions.activity`).

- The view is shown in the panel without taking the focus, and its owner closes it.
- The prompt stays mounted but hidden, so the draft survives.
- With another target it rejects with `Activity views can only be shown in the console panel`.
- There is one panel slot and the first view wins: when it is busy the mount rejects with `A view is already mounted` and `build` is not called.

## Tools for a model

`kit/agent.ts` (pure, exported from `kit/text.ts`) has the neutral pieces an assistant module builds its tools from:

| Export | What it gives |
|---|---|
| `COMMAND_TOOLS.list_commands`, `COMMAND_TOOLS.run_command` | `{name, description, inputSchema}`; the `run_command` description explains quoting |
| `formatCommandList(CommandInfo[])` | The top level of what the assistant may run, with `(N subcommands)` counts. `deny` nodes are hidden and counted. The closing lines name `list_commands {"command": …}`, `Arguments and options: help <command> [subcommand…]` and the quoting rule |
| `formatCommandTree(CommandInfo[], path)` | One branch, expanded; canonical names for alias paths |
| `formatRunResult(CommandRunResult)` | One result |
| `formatBatchResult(items)` | One `[i/n status] line` block per line |

`resolveCommandLine` resolves a line to its command and subcommand path, `undefined` for a line that does not parse.

### Output store

`kit/output-store.ts` (pure) keeps long outputs so a model can read them in parts. Claude's console tools use it; core only supplies the pieces.

| Export | What it does |
|---|---|
| `createOutputStore({maxEntries?, maxChars?, tag?})` | Scrubbed outputs in memory: LRU, 20 entries and 4 MiB by default, nothing on disk; `put`, `get`, `clear` |
| `needsBuffer` | Whether to keep an output: over 4096 characters or 80 lines |
| `previewOutput` | The head and tail, with the id |
| `readOutput` | A line range (`from`, `lines`) or a `grep` (the regex runs under node:vm with a 250 ms timeout) |
| `missingOutputText(id)` | The explicit error for an unknown or evicted id |

## Logging

Record `agent command`: warn unless ok, info for a `usage` error.

- **Fields:** caller, command, subcommand, policy, status, confirmed, ms, outputChars, truncated; `mounted` and `viewForced` when true; on an error `kind`, `errClass` and `code` (when present).
- **Never:** the line, arguments, output or the error message.
- Debug `view mounted` carries `agent: true` (agent run) or `activity: true` (activity view).
