# The public kit

What other modules may import from core (`src/kit/`), each through one adapter file of their own. Back to the [README](../README.md).

- **`kit/text.ts`** is pure: no React or Ink anywhere in its import graph (`tests/kit/purity.test.ts`).
- **`kit/ui.ts`** holds the React and Ink parts, see [Components](#components) and [Hooks](#hooks).

Everything below is exported from `kit/text.ts` unless it says otherwise. More detail on motion is in the md hub, `architecture/core/kit.md`.

| To do this | Go to |
|---|---|
| Measure, cut, wrap or clean text | [Text](#text) |
| Print tables and coloured lines from a command | [Styled output](#styled-output) |
| Pick colours and glyphs | [Theme](#theme), [Glyphs and spinners](#glyphs-and-spinners) |
| Draw boxes, diffs, code, tool rows, bars, checklists | [Drawing](#drawing) |
| Fit a view to the terminal | [Layout](#layout) |
| Animate | [Motion](#motion) |
| Report work or a reload to core | [Messages between modules](#messages-between-modules) |
| Work with command lines, errors, time zones, child processes | [Other helpers](#other-helpers) |
| Show inputs, lists and spinners | [Components](#components) |
| Add samples to `ui gallery` | [Gallery sections](#gallery-sections) |

## Text

| Group | Exports |
|---|---|
| Cells | `graphemes`, `cellWidth(grapheme)`, `stringCells`, `truncateCells`, `sliceCells`, `indexAtCell` |
| Cells with SGR | `styledCells(text)` (escapes take no cells), `sliceStyledCells(text, from, to)` (keeps the codes), `stripStyles(text)` |
| Sanitising | `sanitizeText`, `sanitizeBlock`, `sanitizeMultilineInput`, `sanitizeStyled(row)` (keeps only SGR and sanitises the text between) |
| Wrapping | `wrapRows(text, width, {mode: 'word' \| 'char'})`, `wrapLines`, `hangingRows(prefix, text, width)` |
| Windows | `windowLine`, `windowStart` (`kit/window.ts`), `tailRows(lines, width, rows)` (`kit/tail.ts`) |
| Multi-line input | `inputWindow`, `offsetAtCell`, `inputRowCount` |

- **Sanitisers** strip every `\p{Cf}` code point (bidi, zero-width, tag characters, U+180E and so on); `sanitizeBlock` and `sanitizeMultilineInput` keep ZWJ. ESC followed by `nF` intermediates is stripped whole, and a C1 ST terminates ESC strings.
- **`wrapRows`** re-emits only SGR already in its input and closes it with a reset; other escapes are zero-width.
- **`hangingRows`** indents the later rows under the text, for list items and options. The prefix may carry SGR.
- **`tailRows`** gives the last `rows` screen rows of the wrapped lines. When something is cut the first row is `… N earlier lines`, N counting lines not shown in full; with `rows <= 1` the indicator is dropped.
- **Multi-line input** is measured in cells: every line is soft-wrapped after the last space that fits, one cell short of the width so the cursor always fits, and the rows are windowed around the cursor. Nothing is cut with `…`.

## Styled output

`kit/styled.ts`: commands print tables, labels and tones as blocks through `ctx.printStyled(blocks)` and never write escapes.

- **Builders:** `span(text, {tone, bold, decor})`, `line(...parts)`, `decorLine(...parts)`, `rule()`, `table(rows, {head, flex})`, `textBlock(text, tone)`.
- **`printStyled(ctx, blocks)`** calls `ctx.printStyled` and falls back to `ctx.print(plain)` when the host lacks it.
- **Tones** `accent|muted|ok|warn|error` are theme tones (`SPAN_TONE_THEME`); `TONE_SGR` is their 16-colour form.
- **`normalizeStyled`** sanitizes every span, head cell and text and caps the input: `MAX_STYLED_BLOCKS` 1000, `MAX_TABLE_ROWS` 5000, `MAX_ROW_CELLS` 16, `MAX_SPANS` 64 per line or cell.
- **`renderStyled(blocks, width, {color})`** draws it. `color` is `true` for the 16-colour codes, `false` for none, or a depth; with colour off bold and dim remain.
  - Columns are aligned, empty ones skipped, rows stay within `width - 1`, a table head has its own dim rule.
  - The `flex` column (default the last) is cut with `…`. A table still too wide collapses to key/value rows.
- **`plainLines(blocks)`** is what the assistant and the headless entry get. Decoration (decor spans and lines, `rule`, a table head) is dropped, table cells are joined by two spaces without padding, empty cells are dropped.
- **Wrapping a context:** `{...ctx, print: capture}` must also override `printStyled`, or the styled output misses the capture.

## Theme

`kit/theme.ts`. Modules take colours from here and write no SGR codes themselves. (Ink colour names in core's older `.tsx` components are not moved yet.)

**Tones** (`THEME_TONES`), with truecolor, 256, 16 and none values in `DARK_THEME`:

- text: `text`, `muted`, `accent`, `ok`, `warn`, `error`, `heading`, `link`, `orange`, `running`, `shell` (the pink of the chat's shell lines);
- diffs: `added`, `removed`, `addedBg`, `removedBg`, `addedWord`, `removedWord`;
- surfaces: `focus`, `frame`, `surface`, `titleBar.olive|blue|teal|gray`;
- code: `code.inline` and `code.*`.

`activeTheme()` returns the table; a light theme is a table swap.

**Depth.** `colorDepth()` is the depth in effect, the first of:

1. the innermost `withColorDepth(depth, fn)`;
2. `none` when colours are off (Settings, `NO_COLOR`);
3. the depth detected once per process by `detectColorDepth(process.env)`. A change of the environment after start is not seen.

| `detectColorDepth` sees | Depth |
|---|---|
| `NO_COLOR` non-empty | none |
| `YENA_COLOR` | truecolor, 256, 16 or none, as given |
| `COLORTERM` truecolor or 24bit, `TERM` `*-direct` | truecolor |
| `TERM` with `256color` | 256 |
| `TERM=dumb` | none |
| else | 16 |

**Painting:** `paintTone(text, tone, depth?)` wraps each line. `sgrTable(depth)` and `toneSgr(tone, depth?)` give SGR prefixes (memoized per depth), `SGR_ATTR` and `SGR_RESET` the attribute codes, `inkTone(tone, depth?)` props for Ink's `Text`.

## Glyphs and spinners

`kit/glyphs.ts`: plain Unicode with ASCII fallbacks of the same cell width.

- **`GLYPHS`** maps a name to `{char, ascii?}`; `ui gallery glyphs` shows them all.
  - general: bullet, ellipsis, marker, arrow, check, cross, warning, gear, rules, corners, tee, bar;
  - text and files: fold `⋯`, minus `−`, `wrap` ↪ (ASCII `>`, a continued code row), `fileCode`, `fileDoc`, `fileData`, `fileShell`, `fileOther`;
  - tool families: `toolRead` ▤, `toolSearch` ⌕, `toolEdit` ✎, `toolShell` $, `toolWeb` ⊕, `toolAgent` ✦, `toolTask` ☰, `toolOther` ◦;
  - status: `meterOn` ▰ (ASCII `#`), `meterOff` ▱ (`-`), `branch` ⎇ (`@`), `todo` ○ (`o`), `shell` `!`.
- **`glyph(name, {ascii})`** picks one. `asciiGlyphs(env)` says when to use ASCII: `TERM` linux or dumb, or a set `LC_ALL`/`LC_CTYPE`/`LANG` without UTF-8. An unset locale means Unicode.
- **Spinners:** `spinnerFrames({ascii, style})`, `spinnerFrame(tick, {ascii, style})`; `SPINNER` has `frames`, `ascii` and `intervalMs`.

| Style in `SPINNER_STYLES` | Look |
|---|---|
| `braille` (default, is `SPINNER`) | Dense braille frames, 120 ms |
| `star` | Grows and shrinks, `✻ ✽ ✻ ✶ ✳ ✢ · …`, every 160 ms. Frame 0 is full, so a still spinner reads as a star |
| `blink` | `⏺`, then a blank, every 500 ms |

## Drawing

All pure. Input text is sanitised, and every row fits the given `width` cells.

### Boxes

`kit/boxes.ts`, types `Span {text, tone?, bold?, inverse?}` and `SpanRow`. Input is clamped.

| Export | Draws |
|---|---|
| `gridLayout({count, width, minBoxWidth})` | Boxes per row, the row's width shared |
| `boxRows(options)` | A framed box with header, body rows and highlight `selected\|open` |
| `badgeRows(word, tone, maxWidth, maxHeight)` | A framed word |
| `frameAround(rows, width, {title?, footer?, tone?})` | A frame around rows |
| `joinBlocks(blocks, widths)` | Blocks side by side |

### Diff cards

`kit/word-diff.ts`, `kit/diff-card.ts`, `kit/styled-sanitize.ts`.

1. **`prepareDiffCard(card, {scrub?, highlight?, foldContext?})`** scrubs each line, turns tabs into four spaces, folds unchanged runs and asks the `highlight` callback for syntax tokens (core imports no highlighter). Blocks over 2000 lines or 64 KiB, or with a line over 1000 characters, stay plain.
2. **`renderDiffCard(prepared, {width, depth?, ascii?, header?, indent?, rule?, layout?, maxRows?, tailRows?, moreHint?, lead?, right?})`** draws the card.

- **Header:** `<lead> <dir/><name>  +a −r`. `right` is plain muted text, right-aligned, dropped first when the row is narrow. `fileKindGlyph(path)` picks a file-kind glyph, which the header does not draw.
- **Rows:** `ctx`, `add` and `del` with old and new numbers, `fold` (`⋯ N unchanged lines`) and `note`. Added and removed lines are tinted across the row (`addedBg`/`removedBg`), changed words with `addedWord`/`removedWord`.
- **`layout: 'auto'`** is side by side from `SIDE_BY_SIDE_MIN_WIDTH` (`COLUMN_BREAKPOINTS.sideBySide - 1` = 159 cells, a 160-column terminal), unified otherwise: two gutters from 60, one below.
- **`maxRows`** keeps the head and `tailRows` rows and puts `… +N lines <moreHint>` between.
- **Colours:** depth `none` keeps signs and attributes only, 16 colours have no tint and no syntax tones.
- **Word diff:** `wordDiff(a, b)` gives the changed word ranges of a paired line, `undefined` when there is nothing to emphasise. `tokenizeWords` splits; `pairRuns(kinds)` pairs a run of removed lines with the added run after it, in order.

### Code frames

`kit/code-frame.ts`: `renderCodeFrame({lines, width, label?, right?, open?, maxRows?, ascii?, depth?})` draws a code block from `CodeToken` lines.

- **Frame:** `╭─ label ──── right ─╮` over the full width, a `│ ` gutter on each row, `╰───╯` below. Body rows have no right edge, so a mouse selection copies just the code. Below 3 columns the corners are left out.
- **Narrow border:** the label is truncated first, then `right` (plain, muted and underlined) is dropped.
- **Wrapped lines** continue under `│↪`. Tabs become four spaces, control characters are removed.
- **`open`** omits the bottom border, for a block still streaming.
- **`maxRows`** shows that many rows and ends with `╰─ ⋯ +N lines ───╯`.
- **`wrapCodeTokens(tokens, width)`** is the wrap it uses: it breaks between tokens (before whitespace, after `, ; ) ] } | &`) and splits a token only when it alone is wider than the row.
- **`paintTokens(tokens, depth?)`** paints `CodeToken`s in theme tones, with syntax colours only at truecolor and 256.

### Tool rows

`kit/status-row.ts`.

- **`statusRow({mark, glyph?, title, detail?, right?, rightTone?, width, depth?})`** lays out `mark glyph title  detail … right`. Mark, glyph and title are styled by the caller; detail and right are painted muted (`rightTone` for right). When it is too wide the detail goes first, then the right text, then the title is cut with `…`.
- **`ruledRows(lines, {width, maxRows?, keep?, indent?, tone?, ruleTone?, ascii?, depth?, moreHint?})`** is a body with a `│` rule, char-wrapped. With `maxRows` it keeps the head (`keep: 'head'`, last row `… +N lines <hint>`) or the tail (`keep: 'tail'`, first row `… +N earlier lines <hint>`). Empty input gives `[]`.
- **`formatElapsed(ms)`:** `1.2s` under 10 s, then `14s`, `2m 05s`, `1h 02m`. Negative or NaN gives `0.0s`.

### Bars

- **`segmentBar(segments, width, {separator?, depth?, ascii?})`** (`kit/segment-bar.ts`) lays out `BarSegment`s `{forms, keep?}` (forms widest first) joined by a muted `·`. Too wide: the segments shorten from the right, one form at a time; then they drop from the right (a `keep` segment never does); then the row is cut with `…`.
- **`meterBar(fraction, cells, {tone?, emptyTone?, ascii?, depth?})`** draws `▰` and `▱` cells. NaN and fractions outside 0 to 1 are clamped.
- **`brailleCells`, `brailleRows`, `brailleText`, `BRAILLE_FILL`** (`kit/braille.ts`): one braille cell per 8 dots, filled left column then right. The worst tone wins, `del` > `warn` > `add`; unfinished cells show a dim track. `brailleRows` wraps by width and windows rows around a focus cell.

### Checklist

`kit/checklist.ts`: `checklistRows({title, items, width, mode, maxRows?, spinner?, flash?, doneLabel?, depth?, ascii?})` draws a titled list of `ChecklistItem {text, state: 'done'|'active'|'open'}` under the header `<title> <done>/<total>`.

| Mode | Shows |
|---|---|
| `line` | One `segmentBar` row: the header is kept, the active and next items shorten, the flash comes last |
| `summary` | The header, the active item and the next open item; only the header when all are done |
| `full` | The header and every item, windowed around the active one, with a muted `… +N more` |

- **Marks:** the active item has the spinner (or the marker glyph), done items `✓` in `ok` with muted text, open items `○`.
- **`maxRows`** counts all rows and is never exceeded; 2 gives the header and `… +N more`.
- **`flash`** shows `✓ <text>` at the header's right. **`doneLabel`** shows `✓ <doneLabel>` when everything is done and no flash is set.
- **Text** is one line of at most 200 code points. Pass `columns − 1` as the width.

## Layout

`kit/layout.ts`: shared breakpoints. The split screen and the diff card use the same table.

| Export | Value |
|---|---|
| `COLUMN_BREAKPOINTS`, `columnTier(columns)` | `{normal: 60, wide: 120, sideBySide: 160}`: `compact`, `normal`, `wide` |
| `ROW_BREAKPOINTS`, `rowTier(rows)` | `{short: 12, normal: 17, tall: 24}`: `tiny` below 12, then `short`, `normal`, `tall` |
| `liveRowCap(rows)` | The most a live area may use, since Ink clears the screen otherwise: rows - 3 from 12 rows, rows - 1 below |
| `FIXED_SHARE`, `fixedRowBudget(rows, share?)` | 0.5 |

- **`allocateRows(parts, rows, {budget?, share?})`** splits the rows between `RowPart {id, min, desired, priority, drop?, fixed?, steps?}` and returns `{heights, used, budget, tier}`.
  1. The tiny tier admits only the `fixed` parts.
  2. Parts drop whole in `drop` order until the minimums fit.
  3. The rest grow in priority order up to `desired`, snapped to `steps`.

  `used` never exceeds `budget`, which never exceeds `liveRowCap(rows)`.
- **`heldRows(held, wanted, {step?, max?})`** returns a row count that grows in `step` multiples up to `max` and never drops below `held`, so a live area keeps its height until the caller resets it.

## Motion

Pure stores and curves; the [hooks](#hooks) below draw them on the shared frame clock (50 ms). Everything honours the Motion setting: reduced motion snaps.

| File | Exports | For |
|---|---|---|
| `kit/tween.ts` | `TWEEN_MS` (300 ms), `ease(t)` (ease-out cubic), `createTween(initial, {durationMs?, easing?, reduced?})` with `target`, `value(now)`, `settled(now)`, `retarget(to, now)`, `snap(to)`; types `Tween`, `TweenOptions` | Easing a number |
| `kit/scroll-ease.ts` | `SCROLL_EASE_MS` (3 ticks), `WHEEL_BURST_MS`, `WHEEL_MAX_ROWS`, `wheelBurstRows`, `createWheelAccel({now?, reduced?, burstMs?, maxRows?})` (`rows(direction, key?)`, `reset`), `createScrollEase(apply, {clock?, durationMs?, reduced?})` (signed rows: `by`, `finish`, `cancel`, `moving`, `remaining`), `scrollEaseSteps`; types `WheelAccel`, `ScrollEase` | Scrolling |
| `kit/eased-size.ts` | `EASED_SIZE_MS` (200 ms, 4 ticks), `easedSizeSteps(from, to, durationMs?, intervalMs?)`, `createEasedSize(initial?, {clock?, durationMs?, reduced?})` (`set(target, key?)`, `shown`, `target`, `ceiling`, `moving`, `finish`, `subscribe`); types `EasedSize`, `EasedSizeOptions` | A size that eases: the console panel's width, chat's header |
| `kit/entering.ts` | `ENTERING_STEPS` (2), `HIGHLIGHT_STEPS` (3), `fadeTone`, `fadeInkTone`, `fadeStyled` (an SGR row), `highlightTone` (a bold lift for a finished ✓), `paintSpanRow` | New rows fading in: a muted step, then the own tone; truecolor mixes toward the muted fg |
| `kit/press-flash.ts` | `PRESS_FLASH_MS`, `createPressFlash({clock?, reduced?})`, `pressedRow(text, depth?)`; types `PressFlash`, `PressFlashOptions` | A pressed row |
| `kit/stream-pace.ts` | `newPace`, `paceArrive`, `paceStep`, `paceFlush`, `pacePending`, `safeCut`, `STREAM_PACE`; types `PaceState`, `PaceArrival`, `PaceConfig`, `PaceOptions` | How much of a streamed text is shown per frame |

## Messages between modules

**Activity** (`kit/activity.ts`): a module reports background work, and the console shows it as one row.

- `ACTIVITY_TOPIC` (`yena.activity`), `ActivityReport {source, id, label, state, done?, total?, detail?}`.
- `reportActivity(events, report)` never throws; an undefined bus is a no-op. `readActivity(payload)` is the validating reader.
- The feed: `applyActivity`, `visibleActivity`, `nextActivityChange`, and `activityRow(items, width, {frame, depth?, ascii?})`.
- **Labels hold only fixed words, ids or names**, never a command line, script, prompt or chat title.

**Reload notice** (`kit/reload.ts`): the `reload` command emits it before it restarts; the chat module uses it to reopen the chat afterwards.

- `RELOAD_TOPIC` (`yena.reload`), `ReloadNotice {via: 'console' | 'view' | 'bridge', view?, caller?}`, `reportReload(events, notice)`.
- `readReload(payload)` validates: `view` only with `via: 'view'`, `caller` only with `via: 'bridge'`.

## Other helpers

| Topic | Exports |
|---|---|
| Command lines | `splitWords`, `quoteWord`, `joinWords`, `LineError`, type `Word`: see [Words and quotes](hints-and-help.md#words-and-quotes) |
| Command docs | `checkCommandDocs`, `resolveCommandLine`: see [Command metadata](hints-and-help.md#command-metadata) |
| Tools for a model | `COMMAND_TOOLS`, `formatCommandList`, `formatCommandTree`, `formatRunResult`, `formatBatchResult`, `BATCH_MAX_LINES`, `CommandToolSpec`, and the output store: see [Tools for a model](assistant-commands.md#tools-for-a-model) |
| Command errors | `COMMAND_ERROR_KINDS`, `commandError(kind, message)`, `commandErrorKind(error)`, `errorClass(error)` (`kit/command-error.ts`); `failed` for anything untyped |
| Child processes | `scrubSecretEnv(env, keep?)` (`kit/env.ts`) copies an environment without agent sockets, secret-named variables and values with URL userinfo. `createCapture({chars, lines})` (`agent/capture.ts`) keeps a bounded output: `push`, `text()`, `truncated` |
| Time zone | `canonicalTimeZone(name)`, `systemTimeZone()`, `setTimeZone`, `configuredTimeZone`, `currentTimeZone()`, `withTimeZone` (for a scope), `resetTimeZoneForTests` (`kit/time.ts`) |
| Time | `zonedParts(ms, zone?)`, `zonedTime(wall, zone?)`, `formatUtcOffset`, `formatLocalTime(ms, zone?)` |
| Types | `Tone`, `FrameRow`, `PickerItem`, `DotState`, `BrailleCell` |

- **`canonicalTimeZone`** validates an IANA name, never through `resolvedOptions`, which turns `Europe/Kyiv` into `Europe/Kiev`.
- **`zonedTime`** moves a time in a DST gap forward; a repeated wall time takes the earlier instant.
- **`FrameRow`** takes `styled: true` for a row that already carries SGR: `Frame` then skips the tone and sanitises it with `sanitizeStyled`.

## Components

From `kit/ui.ts`.

| Component | What it is |
|---|---|
| `Spinner({active?})` | |
| `ListPicker` | A list. The selected item is shown in full over as many rows as it needs, the others stay one row |
| `StatusBar`, `Frame` | |
| `SpanRows({rows})` | Draws `SpanRow[]`, spans styled by tone, bold and inverse, `fade` through `fadeInkTone`. Text goes through `sanitizeBlock`: newlines become spaces, spaces between spans survive |
| `BrailleBar({states, width, maxRows?, focus?})` | A braille progress bar. With `NO_COLOR` fail turns inverse, pending dim |
| `OutputTail({lines, width, rows, title?})` | A live output tail. SGR is stripped (`sanitizeBlock`), the title takes one row, the cut-off row is as in `tailRows` |

**Inputs**

| Component | What it is | Default limit |
|---|---|---|
| `TextField({label, hint?, initial?, optional?, validate?, onSubmit, onCancel, host?, maxLength?})` | A visible one-line input | 1024 |
| `SecretInput({label, onSubmit, onCancel, host?, maxLength?, optional?})` | A hidden one-line input for secrets; shows only how many characters it holds | 8192 |
| `LabeledInput({label, text, columns, maxRows, labelColor?, focused?})`, `labeledInputRows(label, text, columns)` | A typed answer that wraps under its label. The cursor sits at the end; with too few rows the end stays in view | |
| `Form({title?, fields, buttons, add?, onButton, onCancel, host?, maxLength?})` | One-line text fields over a row of buttons | |

- **`TextField`:** typing appends, Backspace deletes, a paste loses its control characters. Enter submits the trimmed value unless it is empty and not optional (`A value is needed`) or `validate` returns a message, shown in red until the next key. The value is kept in a ref too, so a paste followed by Enter submits it. The end of a long value stays in view.
- **`SecretInput`:** the value stays in a ref, never in state or output; control characters of a paste are dropped. Enter submits a non-empty value, or `''` when `optional`. Esc or Ctrl+C cancels. Input after either is ignored.
- **`Form`:**
  - ↑/↓ or Tab move between rows, typing edits the focused field, Enter goes to the next row or presses the chosen button, ←/→ choose a button, Esc or Ctrl+C cancels. Typing skips read-only fields.
  - `add` puts a `+ <label>` row that asks for a name, checks it with `validate` and appends an empty field `added:<n>`.
  - `onButton(id, values)` gets every field trimmed. It may return or throw a message, shown in red while the form stays. After a button that succeeds input is ignored.
  - Labels, values and the title go through `sanitizeText`.

## Hooks

From `kit/ui.ts`.

| Hook | What it gives |
|---|---|
| `useTerminalSize()` | The terminal `{columns, rows}`: one shared `resize` listener per stdout for any number of components; falls back to 80x24 |
| `useViewHost` | Focus and width of the view's area. Inside the app it reads `ViewLayoutContext`, so a view gets a new width in the same frame the console opens or closes; without it, the host subscription |
| `useSpinner(active, style?)`, `useSpinnerTick(active)` | Spinner frames on the frame clock, which runs only while a spinner is active; ASCII fallback |
| `useFrame(active, paceMs?)` | The frame clock's time, for animations |
| `useFrameDeadline(atMs)` | One re-render at a given time |
| `useReducedMotion()` | The Motion setting |
| `useTween(target, durationMs?, clock?)` | The eased value of a target; subscribed only while it moves, snapped under reduced motion |
| `useSettled(value, settled)` | The value seen while settled |
| `useEasedSize(store \| undefined)` | The shown size of an eased size store, `undefined` without one |
| `useEnteringKeys(keys, steps?, clock?)`, `useEntering(key, steps?, clock?)` | The step of each new key; subscribed only while a key enters, nothing under reduced motion or `NO_COLOR` |
| `usePressFlash(store)` | The key a press flash shows now |

`colorEnabled` says whether colours are on.

**Frame metrics** (`src/kit/frame-metrics.ts`, pure, exported from `kit/ui.ts`): `createFrameMetrics`, `startFrameMetrics({log})` (the level comes from this logger, not from the environment), `frameMetrics`, `startFrameTurn`, `countRawWrite`, `countInput`, `countClockTick`, `FRAME_IDLE_MS`, and the types `FrameMetrics`, `FrameTurn`, `FrameTimers`. The `frames` record is in [development.md](development.md#logging).

## Gallery sections

`kit/gallery.ts`: `registerGallerySection({name, title, description?, load})` adds a section to `ui gallery`.

- **Returns `false`, never throws,** for an invalid name (`^[a-z][a-z0-9-]{0,31}$`), a missing `title` or `load`, or a name already taken. The first registration wins; core's own sections are taken.
- **`load()`** may be async and is raced against 5 s. It returns `(options: {width, rows, depth, ascii}) => string[]`. `rows` is the terminal height, default 24 in `renderGallery`.
- **Rows** may carry SGR. They are split on newlines, sanitised outside SGR and wrapped to the width.
- **`gallerySections()`** lists them.
