# Showing a view

For module authors: how a command shows an Ink view in core's screen and what the view may ask of it. Back to the [README](../README.md).

## `ctx.mount(build, options?)`

Shows a view in `options.target`: `main` (default) or `panel` (in place of the console prompt).

- **`build(control)`** runs once, synchronously; the element it returns is shown in that area.
- **The promise resolves** when `control.close()` is called (idempotent) or the app unmounts.
- **It rejects** when the area already shows a view (`A view is already mounted`), when `build` throws, or when the element throws while rendering.
- **Error boundary:** the view is wrapped in `MountBoundary`; a render error rejects the promise and restores the prompt. It catches render errors only.
- **With no main view** before it, a `main` mount replaces the console until it is closed.
- **Activity views:** `{target: 'panel', activity: true}` shows a view without taking the focus, see [assistant-commands.md](assistant-commands.md#activity-views).

### Rules for a view

- Read input only while focused: `useInput(..., {isActive})`.
- Lay out in `columns()`, and ignore host keys (`isHostKey`).
- Flush finished output through `control.print` or `ctx.print`; never render your own `<Static>`.
- Handle Ctrl+C. `main.tsx` renders with `exitOnCtrlC: false`: at the prompt Ctrl+C exits, inside a view the view receives it. A view that ignores it cannot be interrupted (raw mode).
- Import React explicitly in every `.tsx` file: the host runs tsx from its own root, where the module's JSX settings do not apply.

## `control` and `ViewHost`

`control.print` prints into that area's output (the scrollback for `main`). `control.host` is the `ViewHost`:

| Member | What it does |
|---|---|
| `isFocused()` | Whether the view has the input |
| `columns()` | Width of the area |
| `rows()` | The panel height less its title, or the full terminal height |
| `subscribe(listener)` | Tells about changes |
| `move(direction)` | Moves the focus, e.g. `move('right')` to the open console |
| `togglePanel()` | Opens or closes the side console |
| `isHostKey(input, key)` | Whether the key belongs to core (`src/view/keys.ts`) |
| `setTitle(title, detail?)` | The title bar, below |
| `quit()` | Exits the app |

These came later or are not part of the host contract. **Feature-detect them** and copy the types by structure:

| Member | What it does | Type in |
|---|---|---|
| `setHeader(element \| null)` | A fixed region above the transcript, below | |
| `setTail(rows)` | The live end of the transcript, e.g. a streaming answer: rows no wider than `columns() - 1`, replaced by each call, `[]` takes them away. Call it in the same step as the `print` that replaces them | `src/view/tail.ts` |
| `runLine(line)` | Starts a console line as if typed there, opening the side console. Returns false and runs nothing when the first word is not a command | `src/view/view-commands.ts` |
| `listCommands()` | Sanitised `{name, description, usage?, subcommands}` for hints, `subcommands` with `aliases`, nested as in the console catalog | `src/view/view-commands.ts` |
| `subscribeMouse(listener)` | Mouse events, below | `src/mouse/view-mouse.ts` |

### Title bar

`host.setTitle(title, detail?)` shows one row above the transcript (`components/TitleBar.tsx`).

- The title is on the left, bold, shortened first; the detail is right-aligned. Both are sanitised.
- The colour comes from the Appearance setting and the theme's `titleBar.*` tones (Inverse has no colour). While the console has the focus in the split layout it is muted, without a background.
- It disappears when the view closes or the title is undefined.

### Header

`host.setHeader(element | null)` puts a fixed region between the title bar and the transcript.

- It is as tall as the element renders; the view keeps it within the terminal. `host.rows()` still reports the full height, so subtract your header.
- A render error goes through `MountBoundary` like the view's own.
- It is cleared when the view closes or settles.
- Mouse events over it reach the main view's `subscribeMouse` listeners with `region: 'header'` and `x`/`y` relative to the header. Core never scrolls the transcript from there, so any wheel over the header ends there.

### Mouse events

`host.subscribeMouse(listener)`:

- Events go only to the view under the pointer, with `x`/`y` relative to the view box plus its `width`/`height`.
- Return `true` for handled. Anything else, a throw included, falls back to core's default.
- The wheel arrives even when the view is unfocused. A left press focuses the area first. Drags never reach views.
- At most 8 listeners per view. Nothing is delivered while the Mouse setting is off.

## Printing lines that react

Options of `control.print(text, options)`:

- **`actions: [{line, copy}]`:** a single click on that line of the text copies `copy` instead of starting a selection, e.g. the chat's code block headers. At most 200 per print (`src/transcript/actions.ts`).
- **`render: width => …`:** the line is laid out from `render(width)` for each transcript width, so it adapts when the terminal or the panel changes, e.g. the chat's banner.
  - It is cached per width (`lineText`, `renderedLine` in `src/transcript/scroll.ts`); selection and copying use that text.
  - It may also return `{text, actions}`. Those actions replace `PrintOptions.actions` for that width, with line numbers of the new layout.
  - If it throws or returns neither, `text` and `actions` are shown.

## Handing the terminal to a child

`ctx.suspend(fn)` gives the terminal to a blocking child: an editor, an interactive login.

- It runs on Ink's `suspendTerminal` (`src/view/suspend.ts`): Ink stops rendering, gives up key reading and raw mode, leaves the alternate screen, and re-enters it with a full redraw afterwards. Mouse reporting is paused meanwhile.
- Use `spawnSync` in `fn`, so nothing renders over the child.

`ctx.copyToClipboard(text)` writes OSC 52 (base64, so the text cannot carry escapes; at most 50 000 characters; `src/view/clipboard.ts`).

## A tab over the console

`addPanelTab(tab)` (`kit/text.ts`) puts a tab over the console in the side panel. Add it when there is something to show and remove it when there is not: without tabs the panel is all console.

```ts
const tab = addPanelTab({
	id: 'mymodule.jobs',
	title: () => `Jobs ${running}`,
	rows: ({columns, maxRows, now, spinner}) => jobRows(columns, maxRows),
	live: () => running > 0,
});
tab.update(); // what it shows changed
tab.remove();
```

- **`rows`** are no wider than `columns`, plain or styled, at most `maxRows`. `now` and `spinner` must not change how many there are.
- **`live`** draws the tab again twice a second, for clocks and a mark that blinks.
- **`press(x, y)`** gets a left click on a row.
- **`panelTabsShown()`** and `subscribePanelTabs(fn)` tell whether the tabs are on the screen, so that a module can show a row elsewhere while they are not. Folded tabs count as shown.
- At most 16 tabs. Code that throws shows a note in its tab.

## A settings tab

A command that declares `settings` gets a tab in the settings screen: `SettingsTab {title, settings: Setting[], actions?: SettingAction[]}`. Settings are choices with `get` and `set`.

- **Limits:** at most 40 settings in a tab. Malformed entries are dropped, text is sanitised.
- **Actions** are listed first as `▸ <label>`; a tab with only actions is kept.
  - Enter calls `open(control)` and shows its view in place of the list; the screen reads no keys meanwhile. The `control` carries the screen's `host`, `print` and `copyToClipboard`.
  - `control.close()` returns to the list, and the tabs are read again (`reload`), so a new entry shows up.
  - A view that throws while opening or rendering closes with `Cannot open: <message>`.
- **Inline settings:** `inline` (`{row, label?, section?}`) puts a setting on one line with the following settings of the same `row`: `label → [option] [option]`.
  - Labels and fields are in aligned columns, the chosen option in brackets, the focused field inverse and `›` on its row.
  - Each field is a stop for ↑↓. The hint is `SETTINGS_INLINE_HINT`. No description or option list is shown.
  - A `section` heading is drawn once above a run.
  - A narrow panel drops the alignment, then shrinks the label, then cuts with `…`.
  - A malformed `inline` is dropped and the setting stays a normal row. Older cores draw these settings as radio lists.
