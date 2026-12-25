# Development: logging, gallery, tests

Back to the [README](../README.md).

## Logging

`App` takes an optional `log` prop (`Logger` from the host `src/api.ts`); `main.tsx` passes `yena.log` (scope `core`). Without it `src/noop-log.ts` is used and nothing is written.

| Record | Level | Fields |
|---|---|---|
| `command failed` | warn; info for a `usage` error | `{command, kind, errClass, code?, stack?}`. `stack` holds the frame lines of a non-usage error only, at most 12, never the message |
| `agent command` | warn unless ok | See [assistant-commands.md](assistant-commands.md#logging) |
| `view mounted`, `view closed` | debug | `{id}` |
| `view failed` | warn | `{id, err}` |
| `unknown command` | debug | `{unknownCommand: true}`: the typed token is not logged |
| `gallery` | debug | `{sections, ms}` |
| `gallery section failed` | warn | `{section, err}` |
| `frames` | debug | Below |

- **Arguments and typed input are never logged.**
- Records go to `<YENA_DATA>/host/logs/yena.log` in the host; see the host `CLAUDE.md`. For debug records: `log level debug`.

**`frames`** measures drawing (`src/kit/frame-metrics.ts`): one record per chat turn (at `end`, with the turn's outcome) and one per idle minute with renders above 0.

- Fields: `{kind: turn|idle, ms, renders, peakPerSec, frameMaxMs, frameAvgMs, heightChanges, rawWrites, inputs, clockTicks, outcome?}`. Counts and ms only; `inputs` above 0 means typing in that window.
- Off unless the log level is `debug` (`log level debug`, or `YENA_LOG_LEVEL=debug`). When off no clock or timer runs. A level change applies at once.

## Gallery

`ui gallery [section…] [--width <n>] [--rows <n>] [--depth <depth>] [--ascii]` (`src/gallery/`) shows sample pieces, so the look can be judged without a live chat. No section name shows all; `ui` alone shows its help.

| Section | What it shows |
|---|---|
| `theme` | Every tone at the active depth, other depths in extra columns when the width allows |
| `glyphs` | Names, glyphs and ASCII fallbacks |
| `console` | The side console (title row, activity row, sections, prompt) with a fixed clock and no live data, and the panel's width per 50 ms tick while it opens and closes |
| `scroll` | Rows per wheel event, the eased steps of a burst and of a page, both hint forms |
| from modules | chat adds `chat`, `diff`, `tools`, `status`, `plan`, `layout` and `markdown`. To register one see [kit.md](kit.md#gallery-sections) |

| Option | Values |
|---|---|
| `--width` | The terminal width, 20 to 500. Default: the area that shows it |
| `--rows` | The terminal height the sections lay out for, 6 to 200. Default 24 |
| `--depth` | `truecolor`, `256`, `16` or `none`. Default: the detected depth |
| `--ascii` | Use the fallbacks |

- **In the app** the output is a `render` line: it is laid out again when the width changes.
- **The assistant and `./yena ui gallery`** get the plain form (layout only, `--width` default 80).
- **Wider than the area:** laid out at that width and cut, with a muted `laid out for N columns, cut to M` row at the end.
- **Errors:** `Unknown gallery section: x. Sections: …`. A section that fails to load or render shows one red row `<section> failed: …` and the rest still print.

## Tests

```sh
npm test            # node --import tsx --test "tests/**/*.test.ts" "tests/**/*.test.tsx"
npm run typecheck   # tsc -p . && tsc -p tests
```

- **Unit tests** per `src/hints/` module are in `tests/hints/*.test.ts` (shared commands in `tests/hints/fixture.ts`), for the mouse layer in `tests/mouse/*.test.ts`.
- **App tests** drive the real `App` through fake TTY streams: `tests/mount.test.tsx`, `tests/log.test.tsx`, `tests/alerts.test.tsx`, `tests/mouse/*.test.tsx`, `tests/hints/*.test.tsx`.
- **Others:** `tests/headless.test.ts`, `tests/hints/catalog-lines.test.ts`, `tests/kit/purity.test.ts` (no React or Ink in the import graph of `kit/text.ts`).

**`mountHarness(element, size?, {debug?, tty?, stdin?, stdout?})`** in `tests/testkit.ts`:

- `tty` receives the presses, `stdin` is what Ink reads, e.g. an input proxy over `tty`. `createFakeTty()` and `createFakeStdout(size?)` build them.
- It returns `press`, `settle`, `lastFrame`, `allOutput`, `frameCount`, `resize(columns, rows)`, `unmount` and `raw` (the raw-mode log).
- `fakeLogger` records log calls.

## Manual terminal check

At the prompt of `./yena`:

1. Type `e`: a list with `echo`, `exit`, `help`, `clear`, `claude`, a ghost, the first row marked `›`.
2. Tab accepts `echo `; type `hi`, Enter prints `hi`.
3. Type `ex`, Esc: the list disappears. Up recalls the history, Down returns to empty.
4. Type `m`, Down, Enter: the line becomes `mod ` and nothing runs. Enter again runs `mod`.
5. `claude ` shows subcommands and usage; `chat ask ` shows a usage-only row with `<text>` highlighted.
6. `ecoh` Enter: `Unknown command: ecoh`, then `Did you mean: echo?`.
7. Type `cl`: Tab, Tab, Shift+Tab cycle; Esc after Tab restores `cl`.
8. Paste a multi-line block and a block with a tab: one line, no flicker, nothing accepted.
9. Resize narrower and shorter with the list open: no wrapping, no stale lines.
10. Type CJK and emoji and move the cursor with ← and →.
11. `NO_COLOR=1`: the highlight stays readable (underline, marker).
12. Ctrl+C at the prompt exits; inside `chat` the prompt and hints are hidden.

With the chat module, the claude provider and a credential the chat opens at startup:

13. Tab (or Ctrl+T) opens the console on the right, Shift+← moves to the chat, Shift+→ back, Tab on an empty console line closes it. Double Esc does nothing.
14. In the chat `/project list` runs in the console, `//text` sends `/text` to Claude.
15. PageUp and Shift+↑ scroll the transcript in eased steps, a fast wheel burst moves further per event. End or a click on the `↓ N new rows` hint goes back to the bottom.
16. `settings` shows the Claude tab. Pick a model, Esc, then `chat` opens a new chat with it (the status bar shows the model).
17. Below 60 columns the console covers the chat.
