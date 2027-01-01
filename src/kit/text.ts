export {graphemes, cellWidth, stringCells, truncateCells, sliceCells} from '../hints/width.js';
export {sanitizeText, sanitizeBlock, sanitizeMultilineInput} from '../hints/sanitize.js';
export {wrapRows, wrapLines, styledCells, sliceStyledCells, stripStyles} from '../transcript/wrap.js';
export {tailRows, type TailRows} from './tail.js';
export {scrubSecretEnv} from './env.js';
export {addPanelTab, panelTabs, panelTabsShown, setPanelTabsShown, subscribePanelTabs, type PanelTab, type PanelTabHandle, type PanelTabLook} from './panel-tabs.js';
export {noopLog} from '../noop-log.js';
export {createCapture, MAX_OUTPUT_CHARS, MAX_OUTPUT_LINES, type Capture, type CaptureLimits} from '../agent/capture.js';
export {windowLine, indexAtCell, type Windowed} from '../hints/viewport.js';
export {windowStart} from './window.js';
export {inputRowCount, inputWindow, offsetAtCell, type InputWindowRow} from './input-window.js';
export {hangingRows} from './hanging.js';
export {
	BATCH_MAX_LINES,
	COMMAND_TOOLS,
	formatBatchResult,
	formatCommandList,
	formatCommandTree,
	formatRunResult,
	resolveCommandLine,
	type CommandToolSpec,
	type ResolvedCommandLine,
} from './agent.js';
export {
	GREP_MAX_PATTERN,
	READ_MAX_LINES,
	createOutputStore,
	missingOutputText,
	needsBuffer,
	previewOutput,
	readOutput,
	type OutputStore,
	type ReadOutputResult,
	type StoredOutput,
} from './output-store.js';
export {COMMAND_ERROR_KINDS, commandError, commandErrorKind, errorClass} from './command-error.js';
export {splitWords, quoteWord, joinWords, LineError, type Word} from '../parse-line.js';
export {checkCommandDocs} from '../hints/docs-lint.js';
export {sanitizeStyled} from './styled-sanitize.js';
export {tokenizeWords, wordDiff, pairRuns, type Range} from './word-diff.js';
export {
	prepareDiffCard,
	renderDiffCard,
	fileKindGlyph,
	SIDE_BY_SIDE_MIN_WIDTH,
	type DiffCard,
	type DiffCardRow,
	type CodeToken,
	type DiffHighlighter,
	type PrepareOptions,
	type RenderOptions,
	type PreparedDiffCard,
} from './diff-card.js';
export {wrapCodeTokens, renderCodeFrame, type CodeFrameOptions} from './code-frame.js';
export {formatElapsed, statusRow, ruledRows, paintTokens, type StatusRowOptions, type RuledRowsOptions} from './status-row.js';
export {segmentBar, meterBar, type BarSegment, type SegmentBarOptions, type MeterBarOptions} from './segment-bar.js';
export {
	ACTIVITY_TOPIC,
	ACTIVITY_FLASH_MS,
	ACTIVITY_STALE_MS,
	ACTIVITY_MAX_ITEMS,
	EMPTY_ACTIVITY,
	reportActivity,
	readActivity,
	applyActivity,
	visibleActivity,
	nextActivityChange,
	activityRow,
	type ActivityState,
	type ActivityReport,
	type ActivityItem,
	type ActivityFeed,
	type ActivityRowOptions,
} from './activity.js';
export {RELOAD_TOPIC, reportReload, readReload, type ReloadNotice} from './reload.js';
export {checklistRows, type ChecklistItem, type ChecklistOptions} from './checklist.js';
export type {Tone, FrameRow, PickerItem} from './types.js';
export {
	gridLayout,
	boxRows,
	badgeRows,
	frameAround,
	joinBlocks,
	type Span,
	type SpanRow,
	type GridLayout,
	type GridRow,
	type BoxOptions,
	type BoxHighlight,
	type BoxBadge,
	type FrameOptions,
} from './boxes.js';
export {
	BRAILLE_FILL,
	brailleCells,
	brailleRows,
	brailleText,
	type DotState,
	type BrailleCell,
} from './braille.js';
export {
	TONE_SGR,
	MAX_STYLED_BLOCKS,
	MAX_TABLE_ROWS,
	MAX_ROW_CELLS,
	MAX_SPANS,
	MAX_SPAN_CODE_POINTS,
	span,
	line,
	decorLine,
	rule,
	table,
	textBlock,
	normalizeStyled,
	plainLines,
	renderStyled,
	printStyled,
	type NormalSpan,
	type NormalCell,
	type NormalBlock,
	type NormalStyled,
} from './styled.js';
export {
	COLOR_DEPTHS,
	THEME_TONES,
	DARK_THEME,
	SPAN_TONE_THEME,
	SGR_ATTR,
	SGR_RESET,
	activeTheme,
	detectColorDepth,
	colorDepth,
	withColorDepth,
	sgrTable,
	toneSgr,
	toneParams,
	paintTone,
	inkTone,
	type ColorDepth,
	type ThemeTone,
	type Theme,
	type ToneDef,
	type Attrs,
	type Hex,
	type Ansi16,
	type InkToneProps,
} from './theme.js';
export {
	MAX_TIME_ZONE_CHARS,
	canonicalTimeZone,
	systemTimeZone,
	configuredTimeZone,
	currentTimeZone,
	withTimeZone,
	zonedParts,
	zonedTime,
	formatUtcOffset,
	formatLocalTime,
	type ZonedParts,
	type WallTime,
} from './time.js';
export {FRAME_MS, createFrameClock, frameClock, type ClockTimers, type FrameClock, type FrameClockOptions} from './frame-clock.js';
export {PRESS_FLASH_MS, createPressFlash, pressedRow, type PressFlash, type PressFlashOptions} from './press-flash.js';
export {TWEEN_MS, ease, createTween, type Tween, type TweenOptions} from './tween.js';
export {EASED_SIZE_MS, easedSizeSteps, createEasedSize, type EasedSize, type EasedSizeOptions} from './eased-size.js';
export {
	SCROLL_EASE_MS,
	WHEEL_BURST_MS,
	WHEEL_MAX_ROWS,
	wheelBurstRows,
	createWheelAccel,
	createScrollEase,
	scrollEaseSteps,
	type WheelAccel,
	type WheelAccelOptions,
	type ScrollEase,
	type ScrollEaseOptions,
} from './scroll-ease.js';
export {ENTERING_STEPS, HIGHLIGHT_STEPS, fadeTone, fadeInkTone, highlightTone, fadeStyled, paintSpanRow} from './entering.js';
export {MOTION_ENV, motionFromEnv, reducedMotion, motionFixedBy, subscribeMotion, setMotionPref, withReducedMotion} from './motion.js';
export {
	STREAM_PACE,
	newPace,
	paceArrive,
	paceStep,
	paceFlush,
	pacePending,
	safeCut,
	type PaceArrival,
	type PaceConfig,
	type PaceOptions,
	type PaceState,
} from './stream-pace.js';
export {GLYPHS, SPINNER, SPINNER_STYLES, type SpinnerStyle, glyph, spinnerFrames, spinnerFrame, asciiGlyphs, type GlyphDef, type GlyphName} from './glyphs.js';
export {
	COLUMN_BREAKPOINTS,
	ROW_BREAKPOINTS,
	FIXED_SHARE,
	columnTier,
	rowTier,
	liveRowCap,
	fixedRowBudget,
	allocateRows,
	heldRows,
	type ColumnTier,
	type RowTier,
	type RowPart,
	type RowAllocation,
} from './layout.js';
export {
	registerGallerySection,
	removeGallerySection,
	gallerySections,
	type GallerySection,
	type GalleryRenderer,
	type GalleryRenderOptions,
} from './gallery.js';
export {
	MASCOT,
	PAW_STEPS,
	PAW_PARTS,
	pawFrame,
	WORDMARK,
	PLAIN_LOGO,
	LOGOS,
	bannerAnimates,
	formatBanner,
	createBannerNotes,
	type BannerInfo,
	type BannerNote,
	type BannerNotes,
	type Scrub as BannerScrub,
} from './banner.js';
export {INTRO_FRAME_MS, GLINT_FRAMES, GLINT_FRAME_MS, createBannerIntro, type BannerIntro} from './banner-intro.js';
