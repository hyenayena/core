# Screen, console and mouse

How core's screen behaves. For views of your own see [views.md](views.md). Back to the [README](../README.md).

## Rendering

- **Alternate screen.** `src/main.tsx` renders full screen; the terminal's own screen and scrollback come back on exit.
- **Rows stay in their places.** Ink writes through `createScreen` (`src/view/screen.ts`): line wrap is off while the full screen shows, and an emoji of several characters (`⚠️`, a family, a skin tone) goes out as its first character with spaces up to the counted width, because terminals disagree on its width (macOS Terminal: 1, 8 and 4 cells).
- **Incremental.** It uses Ink's `incrementalRendering`: a frame rewrites only the rows that changed. Rewriting the whole screen on every change flickers in terminals that ignore synchronized output (macOS Terminal).
- **No `<Static>`.** `App` keeps the printed lines itself (the last 5000) and draws them as a transcript above the main view or the console prompt, clipped at the top.
- **Window title.** At startup the terminal window or tab title becomes `yena` (OSC 0, only when stdout is a TTY; `src/view/title.ts`).

## Main view and console

- **The console** is the command prompt with its [hints](hints-and-help.md). With no main view it owns the whole screen, as a plain REPL.
- **A main view** (e.g. the chat) is mounted with `ctx.mount(build)`. It then owns the screen and the input, and the console becomes a side panel on the right.
- **Both stay mounted**; only the focused one reads keys.

### Opening and moving the focus

| Key | Effect |
|---|---|
| Tab | Toggles the console when there is nothing to complete: on a console line without hints, or in a view that passes it on (the chat does when no suggestion list is open). With hints it completes |
| Ctrl+T, `§` | Toggle too. `§` is what Ctrl+§ sends in most terminals, so it cannot be typed |
| Shift+← / Shift+→ | Move the input between the main view and the open console |
| ← on an empty console line | Moves to the main view |
| Ctrl+N | The next [tab over the console](#tabs-over-the-console); after the last one they fold |
| → with an empty draft in the chat | Moves back to the console |

- Opening focuses the console, closing focuses the main view.
- Shift+Tab and Esc never toggle.
- `:q` or `:q!` as a whole console line closes the side console; when the console is the whole screen it exits the app. A main view can exit with `host.quit()` (the chat does on `:q`).

### Size of the panel

- 40% of the width by default, at least 28 columns, leaving at least 30 for the main view. Drag its left border to resize it, see [Mouse](#mouse).
- It is the full terminal height. The prompt sits one row above the bottom edge, which stays empty.
- Below 60 columns the open console covers the main view instead, which stays mounted but hidden.

### What the panel shows

Console commands print into the panel while a main view is shown, into the scrollback otherwise. A command that mounted the main view prints into the scrollback from then on.

- **Title row:** `Console`, bold in the focus tone. The pane without focus is muted.
- **Activity row:** background work (scheduler jobs, dev test runs, running chats), while it runs and for 4 s after. It comes through the topic `yena.activity`, see [kit.md](kit.md#messages-between-modules), and is hidden while a panel view is mounted.
- **A section per command:**
  - the echoed line marked `❯`, or `✗` when it failed; an assistant that ran it is named on the right;
  - its output indented, then a blank row; a failed command shows its error as a note row;
  - the elapsed time on the right from 2 s.
- **Folding:** the last two sections and a running one stay open. An older one with output folds to its header with `+N` lines. Ctrl+O (console focused, no panel view) opens or folds all; a click on a header toggles it.
- **Limits:** at most 100 sections and 500 output rows, the oldest dropped. The panel scrolls by wrapped rows.
- **Resize:** styled output, and a line printed with `ctx.print(text, {render})`, is laid out again at the new width.

### Tabs over the console

While a module has something to show there, the panel is divided: tabs above, the console below. Without tabs it is all console. A module adds one with `addPanelTab`, see [views.md](views.md#a-tab-over-the-console); the first is the chat's plan. Code: `src/kit/panel-tabs.ts` (the tabs), `src/panel/tabs.ts` (heights, titles), `src/components/PanelTabs.tsx`.

- **Rows:** the tabs take what the shown one needs, at most half of the panel; the console keeps at least 8 rows. In a lower panel there are no tabs.
- **Choosing:** a click on a title, or Ctrl+N from either side.
- **Folding:** a click on `▾` or on the title of the shown tab, or Ctrl+N after the last tab, leaves the row of titles; the same unfolds them. It holds until yena restarts, also for tabs that come later.
- **A tab never opens the panel.** While the panel is closed the module shows its part elsewhere.
- **A view that takes the whole panel** (the settings, a form) has it without the tabs.

### Welcome line and alerts

- **Welcome line:** the start tips (Tab or Ctrl+T opens the console, Shift+←/→ moves the focus, `help` and `settings`).
- **Mounting a main view clears the transcript**, except the welcome line, so a new chat does not show the previous one. A view that resumes a conversation prints its history itself.
- **The welcome line waits** for the view's first print (the chat's banner can come late) and goes under it, so it never jumps. A view that prints nothing gets it after `WELCOME_HOLD_MS` (2 s).
- **Startup alerts:** `Yena.alerts` (optional, `StartupAlert {text, detail?}[]`, from the host) become lines under the welcome line: `! <text>` in yellow, the detail indented in gray. They pass `sanitizeText` (300 code points each, at most 5 alerts; `alertLines` in `src/app/notices.ts`) and stay when a main view clears the transcript.

## Scrolling the transcript

| Input | Moves |
|---|---|
| PageUp / PageDown | One page |
| Shift+↑ / Shift+↓ | One row |
| Wheel | One row per notch, more for a fast spin |
| End, or a click on the hint row | To the bottom |

- **Eased:** every scroll eases toward its target over a few frames (about 150 ms, `kit/scroll-ease.ts`).
- **The keys go to the transcript** unless the side console has the input.
- **Hint row while scrolled up:** `↓ N new rows · click or End`, or `↓ N rows below · click or End` when nothing arrived since (`src/transcript/scroll-hint.ts`).
- **What you read stays in place.** The transcript scrolls by screen rows, not printed lines: `src/transcript/wrap.ts` wraps every line to the width (colours carried across rows), `src/transcript/scroll.ts` anchors the position to the line at the bottom. New output, trimming and resizing do not move it.
- **The live end scrolls too.** Rows a main view is still changing (the chat's streaming answer, `host.setTail`) are the transcript's last line, so nothing of them stays on the screen when you scroll up (`src/transcript/tail.ts`).

## Mouse

The `Mouse` setting (default On, key `mouse` in `appearance.json`) switches it live. Off means no reporting and no events.

| Action | Effect |
|---|---|
| Wheel | Scrolls the area under the pointer, 1 row per notch and up to 6 for a fast burst (`createWheelAccel`) |
| Press over an easing area | Only finishes the ease |
| Left click on a pane | Focuses the main view or the panel |
| Click on the console prompt line | Moves the cursor; ignored while keys are still pending render |
| Click on a hint item | Accepts it like Tab; it never runs the line |
| Drag the console's left border (`│`) | Resizes the panel |
| Drag over the transcript | Selects and copies |

- **Views first.** A view under the pointer gets the wheel first; a panel view that does not handle it is not scrolled. See [views.md](views.md#mouse-events).
- **Console output** has its own `↓ N new rows · click` row while scrolled up.
- **Resizing** starts with a left press exactly on the border, which turns to the focus tone (`accent` while dragging). The release saves the share as `panelShare` (0.1 to 0.9, default 0.4), so it survives restarts and terminal resizes (`panelGeometry`, `shareAtBorder` in `src/app/geometry.ts`). While resizing, nothing else gets the mouse.

### Selecting and copying

- **Drag** over the transcript (the chat history, or the console's scrollback when there is no chat): it is highlighted, and copied when the button is let go. `Copied N characters` shows over the bottom right corner for 2 s.
- **Double click** copies a word (letters, digits and path characters), **triple click** the whole line.
- **Past the top or bottom edge** a drag scrolls one row per move. A click or any key clears the selection.
- **What is copied:** plain text without styles, lines joined by newlines, a wrapped line kept whole, trailing spaces dropped, at most 50 000 characters.
- **Not selectable this way:** the console panel's output and the chat's live area (input, running tools).
- **The terminal's own selection** needs Shift while Mouse is on (Option in iTerm2, Fn in macOS Terminal).

The logic is in `src/transcript/selection.ts`. Positions are offsets into a line's text, so a selection survives scrolling and a width change.

**Where the copy goes** (`src/view/clipboard.ts`), two ways at once:

1. **OSC 52** to the terminal, where it is allowed. iTerm2 needs "Applications in terminal may access clipboard"; macOS Terminal has no OSC 52.
2. **A file in `YENA_CLIPBOARD_DIR`**, when that is set. `./yena` sets it to `/data/.clipboard` when the host has `pbcopy` (or `wl-copy` / `xclip` with a display), copies each file there to the host clipboard and deletes it. `YENA_CLIPBOARD=off` turns that off. Files are written 0600 under a dot name and renamed, so a half-written file is never copied.

### Mouse reports

- **Turned on** with `ESC[?1002h` and `ESC[?1006h`: presses, releases and moves with a held button.
- **Turned off** on exit (`process.once('exit')`), on unmount and during `ctx.suspend`. After a SIGKILL the terminal keeps reporting: run `reset`.
- **Esc is held briefly while Mouse is on:** a lone Esc up to 50 ms, a split report (a trailing `ESC[`, or one still arriving) up to 100 ms. An expired hold waits one more loop turn (`setImmediate`), so bytes already in stdin join the sequence and a split report never reaches a view as an Esc key press.
- **Consumed:** SGR reports always, X10 reports only while Mouse is on (they look like text). A malformed report is discarded through its final byte. Bracketed paste passes through untouched.

| File in `src/mouse/` | Role |
|---|---|
| `sgr.ts` | Tokenizer for mouse reports |
| `input.ts` | The stdin proxy handed to Ink as `stdin` |
| `terminal.ts` | Turns reporting on and off |
| `hit.ts` | Areas, wheel step |
| `view-mouse.ts` | The type views get |

### Known limits

- Verified only with fake TTY streams.
- When the launcher copies, the text sits on disk in `.yena/.clipboard` for up to 0.3 s.
- SIGKILL leaves mouse mode on.
- Terminals limited to X10 encoding lose clicks at coordinates of 95 and above.

## Settings screen

`settings` opens it in the console: one tab per command that declares `settings`, sorted by title (case-insensitive). To add a tab see [views.md](views.md#a-settings-tab).

| Key | Does |
|---|---|
| ↑↓ | Select |
| Enter | Saves the choice and keeps the screen open (`Saved · <setting>: <option>`), or opens an action |
| Space or Enter on an inline field | Cycles to the next option and saves at once |
| ←→ | Switch tabs |
| Shift+← / Shift+→ | Move the focus |
| Esc, Ctrl+C | Close |

The screen gets the whole panel and scrolls to keep the selection and its label visible; the hint row then shows `· <shown>/<total>`.

### Core's own tabs

All saved to `<core data dir>/appearance.json` (`src/view/prefs.ts`).

| Tab | Setting | Values |
|---|---|---|
| `Appearance` | Title bar colour | Plain (default, bold text without a background), Olive, Blue, Teal, Gray, Inverse |
| | Colours | On, off. `NO_COLOR` still wins |
| | Mouse | On (default), Off |
| | Motion | Full, Reduced (default): spinners, the chat shimmer, the banner intro. `YENA_MOTION=off\|reduced\|on\|full` overrides it and makes the row read-only |
| `Time` | `Time zone…` | An IANA name; empty means the system zone (`TZ` or UTC). Saved as `timeZone` and applied at once: the chat's current time and the scheduler's `daily`, `cron` and wall-clock times follow it (`src/view/time-zone-field.tsx`, loaded lazily) |
| `Assistant` | Console commands (`agentCommands`) | `policy` (default), `ask`, `off`, see [assistant-commands.md](assistant-commands.md#policy) |

The console width set by dragging (`panelShare`) is in the same file but not in a tab.
