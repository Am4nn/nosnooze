---
name: NoSnooze
description: A laptop alarm you can only end by standing at the desk. Near-black, readable from across a dark room.
colors:
  ground: "#0C0C0B"
  panel: "#151513"
  panel-done: "#1E1D1B"
  rule: "#262522"
  camera-ground: "#100F0E"
  chalk: "#EEE9DD"
  chalk-2: "#ABA699"
  dim: "#878276"
  signal-yellow: "#FFC53D"
  amber: "#FF9A3C"
  alarm-red: "#FF5B4A"
  red-band: "#E8473A"
  ink: "#0C0C0B"
typography:
  ring-time:
    fontFamily: "Sofia Sans Extra Condensed, sans-serif"
    fontSize: "330px"
    fontWeight: 800
    lineHeight: 0.9
    fontFeature: "\"tnum\" 1"
  ring-line:
    fontFamily: "Sofia Sans Extra Condensed, sans-serif"
    fontSize: "170px"
    fontWeight: 800
    lineHeight: 0.9
  thought-time:
    fontFamily: "Sofia Sans Extra Condensed, sans-serif"
    fontSize: "200px"
    fontWeight: 800
    lineHeight: 0.9
    fontFeature: "\"tnum\" 1"
  command:
    fontFamily: "Sofia Sans Extra Condensed, sans-serif"
    fontSize: "140px"
    fontWeight: 800
    lineHeight: 0.9
  number:
    fontFamily: "Sofia Sans Extra Condensed, sans-serif"
    fontSize: "72px"
    fontWeight: 800
    lineHeight: 0.9
    fontFeature: "\"tnum\" 1"
  phase:
    fontFamily: "Sofia Sans Extra Condensed, sans-serif"
    fontSize: "60px"
    fontWeight: 800
    lineHeight: 0.9
  quote-short:
    fontFamily: "Sofia Sans, sans-serif"
    fontSize: "92px"
    fontWeight: 650
    lineHeight: 1.18
  quote-long:
    fontFamily: "Sofia Sans, sans-serif"
    fontSize: "70px"
    fontWeight: 650
    lineHeight: 1.18
  quote-max:
    fontFamily: "Sofia Sans, sans-serif"
    fontSize: "58px"
    fontWeight: 650
    lineHeight: 1.18
  sub:
    fontFamily: "Sofia Sans, sans-serif"
    fontSize: "42px"
    fontWeight: 650
    lineHeight: 1.3
  status-value:
    fontFamily: "Sofia Sans, sans-serif"
    fontSize: "30px"
    fontWeight: 800
    lineHeight: 1.15
    fontFeature: "\"tnum\" 1"
  name:
    fontFamily: "Sofia Sans, sans-serif"
    fontSize: "28px"
    fontWeight: 750
    lineHeight: 1.2
  label:
    fontFamily: "Sofia Sans, sans-serif"
    fontSize: "24px"
    fontWeight: 750
    lineHeight: 1.2
  stage-small:
    fontFamily: "Sofia Sans, sans-serif"
    fontSize: "20px"
    fontWeight: 700
    lineHeight: 1.1
  window-hero:
    fontFamily: "Sofia Sans Extra Condensed, sans-serif"
    fontSize: "clamp(120px, 18vmin, 260px)"
    fontWeight: 800
    lineHeight: 0.9
    fontFeature: "\"tnum\" 1"
  page-title:
    fontFamily: "Sofia Sans Extra Condensed, sans-serif"
    fontSize: "clamp(40px, 6vmin, 84px)"
    fontWeight: 800
    lineHeight: 0.92
  rehearsal-count:
    fontFamily: "Sofia Sans Extra Condensed, sans-serif"
    fontSize: "230px"
    fontWeight: 800
    lineHeight: 0.86
    fontFeature: "\"tnum\" 1"
  window-time:
    fontFamily: "Sofia Sans Extra Condensed, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 800
    lineHeight: 1
    fontFeature: "\"tnum\" 1"
  window-body:
    fontFamily: "Sofia Sans, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 650
    lineHeight: 1.35
    fontFeature: "\"tnum\" 1"
  window-label:
    fontFamily: "Sofia Sans, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 750
    lineHeight: 1.3
  window-small:
    fontFamily: "Sofia Sans, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 700
    lineHeight: 1.35
  window-tag:
    fontFamily: "Sofia Sans, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 800
    lineHeight: 1.35
rounded:
  none: "0px"
  inset: "2px"
  control: "4px"
  pill: "13px"
  round: "50%"
spacing:
  hair: "2px"
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
  2xl: "28px"
  3xl: "40px"
  4xl: "52px"
  5xl: "64px"
components:
  command:
    textColor: "{colors.signal-yellow}"
    typography: "{typography.command}"
    height: "252px"
  command-restart:
    textColor: "{colors.alarm-red}"
    typography: "{typography.command}"
  command-done:
    textColor: "{colors.chalk}"
    typography: "{typography.command}"
  status-value:
    textColor: "{colors.chalk}"
    typography: "{typography.status-value}"
  hold-bar:
    backgroundColor: "{colors.panel}"
    height: "30px"
    rounded: "{rounded.none}"
  hold-bar-fill:
    backgroundColor: "{colors.signal-yellow}"
  routine-number-now:
    backgroundColor: "{colors.signal-yellow}"
    textColor: "{colors.ink}"
    size: "46px"
  routine-number-done:
    backgroundColor: "{colors.chalk}"
    textColor: "{colors.ink}"
    size: "46px"
  camera-panel:
    backgroundColor: "{colors.camera-ground}"
    rounded: "{rounded.none}"
  camera-tag:
    backgroundColor: "{colors.chalk}"
    textColor: "{colors.ink}"
    height: "42px"
    padding: "0 14px"
  restart-band:
    backgroundColor: "{colors.red-band}"
    textColor: "{colors.ink}"
    height: "92px"
  button-primary:
    backgroundColor: "{colors.signal-yellow}"
    textColor: "{colors.ink}"
    typography: "{typography.window-label}"
    rounded: "{rounded.control}"
    height: "2.5rem"
    padding: "0 1rem"
  button-ghost:
    textColor: "{colors.chalk}"
    typography: "{typography.window-label}"
    rounded: "{rounded.control}"
    height: "2.5rem"
    padding: "0 1rem"
  text-link:
    textColor: "{colors.chalk-2}"
    typography: "{typography.window-label}"
    rounded: "{rounded.control}"
    height: "2.5rem"
    padding: "0 1rem"
  field:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.chalk}"
    rounded: "{rounded.control}"
    height: "2.5rem"
    padding: "0 0.75rem"
  tab:
    textColor: "{colors.chalk-2}"
    height: "3rem"
  tab-badge:
    backgroundColor: "{colors.alarm-red}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    height: "1.125rem"
  toggle-on:
    backgroundColor: "{colors.chalk}"
    rounded: "{rounded.pill}"
    width: "2.875rem"
    height: "1.625rem"
  segmented:
    textColor: "{colors.chalk-2}"
    typography: "{typography.window-label}"
    rounded: "{rounded.control}"
    height: "2.5rem"
    padding: "3px"
  segmented-selected:
    backgroundColor: "{colors.signal-yellow}"
    textColor: "{colors.ink}"
    rounded: "{rounded.inset}"
    padding: "0 1rem"
---

# Design System: NoSnooze

Product truth lives in `PRODUCT.md`.

## Overview

**Creative North Star: "The Morning Drill"**

One instruction at a time, readable from 2–3 m in a dark room by someone half asleep. The alarm screen works like a drill card: a huge command in condensed capitals, your own body on a live camera picture next to it, and two timelines (the routine and the morning) that always say where you are. Colour is never decoration. Yellow means do this now, amber means waiting or getting louder, red means restart or fail, and chalk means done or a plain fact. Everything else is near-black.

The camera picture is the centrepiece and the privacy promise at once. It is shown whole and still, drawn over with your pose skeleton, and never sent anywhere. Every surface says in words what is kept: "nothing saved", or "recording" while the alarm's camera is recorded to the laptop to improve the tracking (a Settings switch, on by default, kept 14 days). The opt-in morning selfie is the one photo kept, and the screen says so while it is taken. Settings and Test tonight are used at night before bed and speak the same language, quieter.

Motion exists only to explain a state change: you moved, a hold is filling, a step is counted, the routine restarted, the camera turned off. Nothing glows, pulses or decorates.

**Key Characteristics:**
- Near-black ground (#0C0C0B) with hairline 2px rules between regions. No shadows, glass, gradients or glow.
- Sofia Sans Extra Condensed 800 in capitals for commands, times and numbers; Sofia Sans for everything else. Tabular figures everywhere, so counters never jitter.
- Every region on the alarm has one job and one label: Do this (left column), You · live (camera), Routine (list), Morning (timeline).
- Full-screen moments (Ring, Up, Thought) take over the whole screen, then cross-fade into the routine layout.
- Kiosk while it rings: 1920×1080, edge to edge, no browser chrome, no scrolling, no layout shift. Only the re-check's quick check opens in a normal window, the same stage scaled to fit it.

## Colors

Near-black and chalk, with three signal colours that each mean exactly one thing.

### Primary
- **Signal Yellow** (#FFC53D): "do this now", and nothing else. Used for the command text, the hold fill (bar and skeleton), the "Now" routine number, the morning timeline's current-time dot, the step-counted stamp, the primary button and the focus ring. 12.4:1 on ground.

### Secondary
- **Waiting Amber** (#FF9A3C): waiting, rising, not yet. Used for rising volume (status and meter), countdowns (re-check, away timer), "next" timeline nodes, the "Too close" and "Walking away" camera tags, and the local-AI-is-looking sweep. 9.3:1 on ground.

### Tertiary
- **Alarm Red** (#FF5B4A): restart, fail, full volume. Used for the restart command, the routine "Again" number, the "Back in bed" timeline tick, full-volume status, failed test checks and the emergency stop icon. 6.4:1 on ground.
- **Red Band** (#E8473A): the restart band's surface only, with Ink text (5.0:1).

### Neutral
- **Ground** (#0C0C0B): every page background, and the colour of the 6px ring around timeline dots.
- **Panel** (#151513): field fills, bar tracks, the test-tonight card.
- **Panel Done** (#1E1D1B): background of finished routine cells.
- **Rule** (#262522): the 2px gaps between alarm regions and the 1px lines in windows. Rules are the only structure.
- **Camera Ground** (#100F0E): behind the live video, visible around the picture and when the video is off.
- **Chalk** (#EEE9DD): primary text, done states, timeline fill. 16:1. Never use pure white.
- **Chalk 2** (#ABA699): secondary text, labels, status names. 8:1.
- **Dim** (#878276): disabled text, "Next" routine numbers, tick labels. 5.1:1 on ground, 4.8:1 on panel. Never below this.
- **Ink** (#0C0C0B): text on yellow, chalk, amber and red surfaces.

### Named Rules
**The One Meaning Rule.** Yellow, amber and red each mean one thing. If a new element doesn't mean "do this now", it isn't yellow.

**The No Pure Rule.** No #FFFFFF and no #000000. Chalk on ground is already 16:1, and pure white bleeds in a dark room.

**The Words First Rule.** Colour reinforces words; it never replaces them. Every coloured state also has a word ("Now", "Again", "Off", "Fix") or a shape (filled, ringed, struck).

## Typography

**Display Font:** Sofia Sans Extra Condensed, variable 1–1000 (fallback: sans-serif). File: `public/fonts/sofia-sans-extra-condensed-var.woff2`, OFL 1.1.
**Body Font:** Sofia Sans, variable 1–1000 (fallback: sans-serif). File: `public/fonts/sofia-sans-var.woff2`, OFL 1.1.

Both are self-hosted (CSP `default-src 'self'`), loaded with `@font-face` and `font-display: block`. Licences sit next to the files.

**Character:** one superfamily in two widths. The extra-condensed capitals carry the alarm across the room; the normal width carries guidance and UI at night. Both have true tabular figures, which was the deciding test, since the alarm counts constantly.

### Hierarchy (alarm stage 1920×1080)
- **Ring time** (800, 330px, line-height 0.9, tabular): the clock at the instant the alarm fires.
- **Ring line** (800, 170px, uppercase, yellow): "Get up." (Up view: "Good.") Line A above it is 72px chalk.
- **Thought time** (800, 200px): the clock on the thought screen.
- **Command** (800, 140px, line-height 0.9, uppercase): the one instruction. The box is fixed at two lines (252px) so nothing below it moves.
- **Number** (800, 72px + 30px unit in Sofia Sans 700): hold seconds, volume, countdowns.
- **Phase** (800, 60px, uppercase): the morning phase word (Ringing, Routine, Restart, Waiting, Re-check, Finished).
- **Quote** (Sofia Sans 650, line-height 1.18, sentence case, 960px measure): 92px up to 70 characters, 70px up to 140, 58px up to 220. Longer lines are refused when added.
- **Sub** (Sofia Sans 650, 42px, line-height 1.3, chalk 2): one sentence under the command.
- **Status value** (Sofia Sans 800, 30px) under a **status name** (Sofia Sans 700, 20px, chalk 2).
- **Name** (Sofia Sans 750, 28px): routine names, the meter label and timeline marks.
- **Label** (Sofia Sans 750, 24px, chalk 2): region labels ("You · live", "Morning"), tags and tick labels.
- **Small** (Sofia Sans 700, 20px, chalk 2): status names and the unit beside a status value.

These are the stage's only sizes, kept as `--s-*` tokens in `alarm.css`; the three quote sizes are picked by length. Icons are sized on their own.

### Hierarchy (app window)
One scale, kept as tokens in `style.css`; no page sets a size of its own. Sizes in rem grow with the window (see Layout), so the values below are at the default 1100×800 window.
- **Window hero** `--t-hero` (Extra Condensed 800, 140px, growing to 260px): the next alarm time, the setup countdown and the streak.
- **Page title** `--t-title` (Extra Condensed 800, 46px, growing to 84px): "Test tonight", "Thoughts", and the wizard instruction (in yellow).
- **Lead** `--t-lead` (1.5rem, 24px): times in fields and on the Tonight stops, condensed numbers, the wordmark, the camera-off message.
- **Body** `--t-body` (Sofia Sans 650–750, 1.0625rem, 17px, line-height 1.35–1.45): values, list lines, sub sentences, field text.
- **Section heading** `.st` (Sofia Sans 800, body size, line-height 1.2, Chalk): every section's name, with a "?" or one quiet link at the end at most. A link in it reaches into the space around it, so every heading row is one line tall.
- **Label** `--t-label` (Sofia Sans 750, 0.9375rem, 15px, chalk 2): tabs, every button, link and segment, tips and fix sentences.
- **Small** `--t-small` (Sofia Sans 650–750, 0.8125rem, 13px): the label above a control ("Tomorrow", "Camera"), captions, stop names, notes and counters.
- **Tag** `--t-tag` (0.75rem, 12px): only badges, tags and keys.
- **Rehearsal count** (Extra Condensed 800, 230px), on the alarm stage.

### Scaling rule
Build the alarm as a fixed 1920×1080 stage and scale it uniformly to the screen: `transform: scale(min(vw/1920, vh/1080))`, centred, with letterbox bars in Ground. Never reflow. On the same 15.6" panel at 1280×720 the stage scales by 0.667 and every element keeps its physical size. The 140px command has a cap height of about 92px (1.7 cm on this panel), above the ~47px minimum for reading at 3 m.

### Named Rules
**The Tabular Rule.** Every number that changes while visible uses tabular figures (`font-variant-numeric: tabular-nums`) and sits in a fixed-width box, so counting never moves anything.

**The Capitals Are Commands Rule.** Uppercase Extra Condensed only for commands, times, numbers and phase words. Sentences, quotes and UI stay in sentence case in Sofia Sans.

## Layout

**Alarm stage (Split).** 1920×1080 kiosk (scaled whole into the quick check's window), no scrolling, with the normal pointer showing throughout. A CSS grid with 2px gaps that show Rule through:
- **Columns:** 780px (Do this) | 1138px (camera).
- **Rows:** 928px | 150px (Morning).

**Left column** (padding 40px 52px 34px), top to bottom:
- Status row (≈70px).
- Command box (margin-top 34px, fixed 252px).
- Sub-line (margin-top 18px, min-height 60px, one line, no wrap).
- Meter (margin-top 30px): label row, then a 30px bar plus a number.
- Routine list, pinned to the bottom (3 rows × 44px, 2px gaps; 4 with the squats task).

The restart band overlays the left column at top 402px. The meter keeps its space when empty (opacity 0), so the list never moves.

**Camera column:** the live view is a box the cell's full 1138px wide and as tall as the picture's own shape makes it (640px for a 16:9 camera, 854px for 4:3, never more than the cell's 928px), centred top to bottom in the cell, so the whole picture fills it with nothing cropped. It is fitted again whenever the picture changes size, and shows nothing of its own until it first is. The rest of the cell is Ground; the labels and plates below keep their places in the cell.
- "You · live" label on a Ground plate at 28px, 24px.
- Step-counted stamp at right 28px, top 250px.
- The quiet line (on the routine) 12px right of the label, at the same top.
- Pilot exit, or a rehearsal's tag, at the bottom-right corner, 28px in and 24px up.

**Morning row:** a 300px legend cell (label plus phase word, padding 22px 20px 18px 52px), then the timeline cell. The track is inset 40px left and 64px right, at y 84px.

**Full views** (Ring, Up, Thought): a full-stage layer above the routine layout.
- Camera fills 1920×1080.
- Time at 64px, 34px.
- 136px Ground bar at the bottom holds the status row and a volume bar (max 760×26px).
- Ring: the message sits bottom-left (left 68px, bottom 178px). It switches to the right side when your body's centre is left of the screen middle, so text never covers you.
- Thought: the quote sits at left 72px, top 290px (960px wide), with the author line 34px below and the progress line at bottom 200px.

**App window (responsive).** Unlike the stage, the app window reflows like a web page. It opens at 1100×800 and can be resized or maximized; its pages fill it. See App shell, Settings page, Test tonight page, Thoughts page and Camera setup wizard under Components.
- **One fluid unit.** The root font size is `clamp(14px, min(5px + 1.44vmin, 2.06vh, 1.5vw), 26px)`: about 16.6px at the default window, 20.5px at 1920×1080 and 25px at 2560×1390. Type, controls, padding and gaps are in rem, so a bigger window reads as bigger, not just wider. It is also bounded by what fits: under about 800px tall it follows the height (2.06vh), so Settings, the tallest page, still fits; in a narrow window it follows the width (1.5vw), so the tab bar and both Settings columns do. The hero and the page title grow faster on their own `vmin` clamps.
- **Width.** Content is top-aligned and centred at most `--max` (80rem, about 1640px at 1080p) wide. Full-width blocks (the Settings footer, the step bar, scroll areas) run edge to edge and pad their content with `--inline`, the larger of the gutter (`clamp(24px, 3.2vw, 72px)`) and what centres `--max`, so text lines up across them while rules and scrollbars reach the window edge.
- **Height.** Rows size to their content; nothing has a fixed height except controls and boxes whose content changes (No Shift Rule). There is no vertical centring: a tall window leaves plain Ground at the bottom, never gaps between sections.
- **Sections.** Every page is a stack of sections, each a heading (`.st`) and its blocks. Sections sit `--group` apart, `clamp(28px, 4vmin, 64px)`, with a 1px Rule line halfway between them, as wide as the content; a hidden section takes no rule. Inside a section, the heading and each block sit `--inner` (0.625rem) apart, so half a section gap is always clearly more than `--inner` and the rule reads as the break. A label sits 0.375rem over its control, and list rows keep their own spacing. Two sections side by side share one rule above them and sit a `--group` apart, with no line between.
- **Narrow (960px or less).** Settings becomes one column in reading order, and the wizard's steps tighten. The tab bar narrows by its width in rem, since its text grows with the window: with its content under 67rem it keeps the mark but drops the wordmark, and under 58rem the tabs drop their icons, so every tab, a badge, the streak and the camera state still fit.
- **Scrolling.** The page itself never scrolls. Long lists scroll in their own panel under a fixed title: the Test tonight list, the Thoughts list, Stats (its sections under the title) and the songs on Music. Settings fits every window from about 1000×700 up; only in a smaller one do its sides scroll above the fixed footer. Their scrollbar sits at the window edge and takes its 8px from the padding (`scrollbar-gutter: stable`), so nothing narrows when it appears. The window has a floor of 840×560; below it the window itself scrolls.

**Spacing rhythm:** 4 / 8 / 12 / 16 / 24 / 28 / 40 / 52 / 64px on the stage, the same steps in rem in the app window. Region padding on the stage is 40–64px. In the app window there are two gaps: `--group` between sections (with the rule halfway) and `--inner` inside them. There's more space above a heading than under it, and spacing separates sections, not lines.

**The Typography-Only Label Rule.** A label is its words, set in the label style, with an icon at most. No dots, squares or bars before it. A state is said in words ("Off", "No alarm set"), and marks that carry meaning on their own (check and cross marks, the camera-on icon, timeline stops, step numbers) stay.

**The No Shift Rule.** Every box whose content changes has a fixed size: the command (2 lines), the sub (one line), the meter (reserved when empty), status values (fixed width), counters (tabular), and settings rows (min-height). States swap content, never geometry.

## Elevation & Depth

Flat. There are no shadows anywhere. Depth comes only from tone (Ground, then Panel, then Panel Done) and from 1–2px rules. Overlays on the camera are solid Ground plates, never translucent or blurred. One exception that isn't elevation: timeline dots carry a 6px Ground ring (`box-shadow: 0 0 0 6px #0C0C0B`) so they cut cleanly through the line behind them.

**The Solid Plate Rule.** Anything over video sits on solid Ground (labels, plates) or a solid signal colour (tags, band). No glass, no blur, no scrims, no gradients.

## Shapes

Square by default: regions, bars, camera panel, tags, stamp, band and routine number squares all have 0 radius.
- Fields and buttons: 4px.
- Toggles and the tab badge: full pill (13px).
- Timeline nodes, dots and the "?" hint: circles.
- Icons: self-drawn SVG on a 24-unit grid, 2-unit stroke, round caps and joins. Never an icon font, emoji or Unicode glyph.

## Components

### Status row
The answer to "what is on?". Three items: **Song**, **Lamp**, **Camera**.
- **Layout:** each item has a 36px icon spanning two lines, the name (20px/700, Chalk 2) on top and the state (30px/800) below. Items are separated by a 2px Rule line and 26px padding.
- **States and words:**
  - Song: "40%" steady (chalk); "64% ↑" rising (amber, with up arrow); "80% ↑" full (red); "Off" (dim, struck speaker icon); "Quiet" (dim, struck speaker icon) once they are up and on track.
  - Lamp: "On" / "Off".
  - Camera: "On · nothing saved" (yellow camera icon); "Off · nothing was saved" (dim, struck icon). While recording: "On · recording", then "Off · recording kept". During the morning selfie: "On · for your selfie", then "Off · selfie saved" once it is kept.
- **Never** a pill, chip or button shape: these are facts, not controls.

### Command block
The one instruction.
- **Text:** Command type, Signal Yellow. It becomes Chalk when something is completed ("Water done", "Done", "All done") and Alarm Red on restart ("Get up"). Fixed 252px box; long commands wrap to a second line inside it.
- **Sub:** one sentence of guidance in Chalk 2.
- **Change motion:** the new text enters from 60px below with a fade (380ms, cubic-bezier(.2,.8,.2,1)). The sub does the same from 24px below.
- **Restart band:** 92px Red Band strip across the left column at top 402px. It shows the restart icon (52px) and "BACK IN BED · STARTING OVER" (Extra Condensed 60px, Ink). It slides in from the left (translateX(-101%) to 0, 450ms, cubic-bezier(.2,.8,.2,1)), holds about 2 s and slides out the same way.

### Meter
One bar plus a number under the sub-line, in one of four kinds:

| Kind | Fill | Number | Label |
|---|---|---|---|
| **hold** | Yellow, linear over the hold time | Seconds left ("0.6 s") | "Drinking" |
| **volume** | Amber, red at full | "80%" | "Louder until you stand" / "Full volume" |
| **countdown** | Amber | "17:53" | "Re-check in" |
| **none** | Space kept, opacity 0 | | |

The track is Panel with a 2px Rule inset; the fill animates by `scaleX` only.

**Squats task:** "10 squats" / "Down and up, knees in view." Its meter is a hold that fills a tenth per squat, with the count as the number ("4" and "/ 10" as the unit) and "Squats" as the label. A squat only counts with the knees in view. Mid-squat they are not standing, but the song stays steady, never rising, while they are seen and not lying down.

### Routine list
Where you are in the routine: one row per task, three of 44px (four with the squats task), 2px Rule gaps, pinned to the bottom of the left column. Columns: 46px number square, 40×48 mini pose figure, name (28px/750), state word on the right (24px/750).

| State | Number square | Name | State word | Mini figure |
|---|---|---|---|---|
| **Next** | 2px Rule ring, Dim number | Chalk 2 | "Next", Dim | Dim |
| **Now** | Yellow fill, Ink number | Chalk | "Now", yellow | Yellow |
| **Done** | Chalk fill, Ink number | Chalk | Check icon + "Done", Chalk | Chalk 2 |
| **Again** (after restart) | Red fill | Chalk | "Again", red | — |
| **Skipped** (a step let go) | 2px Rule ring, Dim number | Chalk 2 | "Skipped", Chalk 2 | Dim |

Colours change over 300ms.

### Morning timeline
Where you are in the whole morning. It is a real-time ruler from the ring time to ring + 60 min, with quarter-hour ticks.

**Line and ticks**
- **Base:** 4px dashed #3A3934.
- **Past:** a 6px Chalk fill that grows by `scaleX`.
- **Ticks:** 2×24px #4A4841, with labels (24px, Dim) 30px below. The first label is left-aligned and the last right-aligned.

**Marks on the line**

| Mark | Look | Label |
|---|---|---|
| Ring | Chalk-filled 30px circle | "Ring 06:30" above, left-aligned |
| Done | Chalk-filled circle; appears (scale .5 to 1, 400ms) only once you are done | "Done 06:46" above |
| Re-check | Amber ring while next, yellow fill while ringing, chalk when passed | "Re-check 07:16", then "Passed 07:17" |
| Restart | 6×40px red tick | "Back in bed" below, red |
| Wait | Text only, at the midpoint between Done and Re-check | "30 min" above, amber |

- **Now dot:** 32px yellow with a 6px Ground ring. It moves continuously with real time (translateX as a fraction of the track).
- **Legend:** the phase word, coloured by phase: Ringing amber, Routine yellow, Restart red, Selfie yellow, Waiting amber, Re-check yellow, Finished chalk.

### Live camera panel
The whole camera picture, still. The C270 delivers 1280×960 (4:3, the full sensor; 1280×720 is a 16:9 crop that loses floor and ceiling). In the split view the panel takes the picture's shape (see Camera column), so the picture fills it exactly; in the full views it is fitted inside the screen as large as it can be and centred, with Camera Ground around it. Either way it is never cropped, and it never zooms or follows you, since a crop of a laptop camera looks soft and its moves feel laggy. Frames are drawn to the screen and never sent anywhere. With the recording switch off they stay in memory. With it on, a 640-wide copy at 15 fps and each frame's keypoints go to `data/recordings` on the laptop for 14 days, and "Recording · stays on this laptop" (label size, 650, Chalk 2, on a Ground plate) sits at the top right of the picture for as long as it records.

**Edge cases**

| Case | Behaviour |
|---|---|
| Nobody in frame | Show "Out of frame · waiting" (30px/750 on a Ground plate, centred). |
| Two people | Draw only the person followed. |
| Too close | Show an amber "↓ Knees out of frame" tag centred 22px from the bottom. |
| Legs hidden | Upright, with the knees unseen inside the picture, as behind a chair. No knee tag. The command reads "Something's hiding your legs" ("Move it aside, or step out from behind it."), or "Move the chair aside" ("It's hiding your legs.") when the detector sees a chair over them. The ring view says the same with "Move it aside." |

**Overlays**, drawn in the same fit as the video:
- **Pose skeleton:** Chalk lines (1.7 units) and joint dots (2.3 units, ground outline).
- **Hold fill:** a yellow copy of the skeleton, revealed from the feet up by a clip that rises linearly with hold progress.
- **Knee joints:** turn yellow when the knees are visible.

**Person tag:** a 42px square tag that follows the top-left of your box, kept inside the panel. Chalk with Ink text by default: "You", "Walking", "Up". Amber for "Too close" and "Walking away", red for "In bed" (on restart), yellow for "Holding". Each has a 24px icon.

**Camera off:** video fades to 0 (500ms). A camera-off icon (110px), "Camera off" (42px/750) and "Nothing was saved" (24px) fade in; after a morning selfie was kept, "Only the selfie was saved"; after a recording, "The recording stays on this laptop" (or "The selfie and the recording stay on this laptop").

**Step-counted stamp:** a 104px yellow square with an Ink check (68px). It enters at scale .55 to 1 with opacity (260ms, cubic-bezier(.2,.9,.3,1.25)) and is visible for 700ms.

### Typing backup
The camera is the way through the alarm. Typing stands in only while it is down, and gives way again once it is back.
- **When:** the camera won't open, stops sending, stays muted or is unplugged; the pose model won't load; or the room stays dark for a minute. A pause in the page itself, as when the laptop is short of memory, is not the camera stopping: a gap in the frames while the page was held up for 1 s or more is logged and waited out.
- **Screen:** the split layout at any stage; the full views give way to it. "Type the phrase" with the reason as the sub ("The camera stopped sending."), the volume meter reading "Louder until it matches", and no routine list. The camera cell holds the phrase (60px, Chalk 2; words typed right turn Chalk, the next one yellow) over an 88px field, and its label reads "Type this". Any key goes to the field.
- **Tried again:** every 10 s while the alarm rings (every 30 s for a model that failed). The Camera status reads "Starting" during a try and "Off" between them.
- **Back:** after 2 s of steady frames (and a lit room, after the dark) the field gives way to the live picture, and the alarm carries on where it was: the ring, the routine step, the re-check. The phrase and what was typed stay for a next time.
- **Typing the phrase passes** whenever it shows. The song climbs from 40% as a ring does, and the voice guide waits.
- With no camera at all, typing is simply how the alarm ends, as always.

### Quiet once up, and the pilot exit
**Quiet once up.** The song wakes them; once they are up it has done its job, so it goes quiet by itself. There is no mute control.
- From the moment they stand (the Up view, or a re-check gone full screen seeing them up) the song fades to 0 over 2 s, and it stays at 0 through the Thought and the routine while the routine is on track: a step finished, a hold filling, a squat counted, the walk to the bed. The camera keeps watching and the routine runs on.
- The Song status reads "Quiet", and the volume meter makes way as it does for a steady song (in the dark it reads "Quiet while you're on track").
- A Ground plate beside the camera label (24px/750, Chalk 2) says so: "Quiet while you're on track".
- **It comes back at full,** at once and with no climb:
  - when they lie back in bed for 3 s (the restart), until they stand again;
  - after 3 minutes without progress: "Back on · you stopped for 3 min";
  - on the washroom step, once they have been away longer than the washroom limit in Settings (40 min unless changed): "Back on · away over 40 min". Until then time away is progress.
  - The next progress quiets it again. After 45 minutes with nobody seen, a song that is back drops to 15% as before.
- A camera that gives way to typing brings it back, climbing from 40% as the ring does. Re-checks and rehearsals follow the same rules.

**Pilot exit,** until 7 Dec 2026: for the first days of real mornings, and to be removed after them. It is a ghost button in the app's button style (4px radius, Ground fill, Chalk 2 outline on hover, Sofia Sans 750, the yellow focus ring).
- While a real alarm or re-check rings, a small, low-contrast "End early · pilot" sits where a rehearsal shows its tag: the bottom-right of the camera panel, or the right of the bottom bar in the full views. It is 40px tall, Sofia Sans 20px, Dim on Ground with a 2px Rule outline.
- It opens a 640px Ground box above it with a 2px #3A3934 outline: "Type the stop phrase", the phrase (30px, Chalk) and a field in the typing fallback's style. The alarm stops the moment the phrase matches, as it does from Settings, and the screen reads "Stopped" / "Stopped with the stop phrase." Esc, or the button again, closes the box.
- Rehearsals never show it; Esc ends those.

### Voice guide
An opt-in Morning extra: a calm voice says each step, so the routine can be followed from across the room without reading the screen.
- **Lines:** a fixed set, one per step, "One" to "Ten" for squats and a few state lines, recorded once and kept on the laptop. A line with no recording is read by a voice on the laptop itself (rate 0.9), and skipped when there is none. Nothing goes online.
- **When it speaks:**
  - As the routine starts: the greeting ("Good morning!… You're up."), then the first step.
  - In a re-check gone full screen, once they are seen up: "There you are!… Just press I'm up, and that's it.", again every 30 s until they do.
  - Each step after it: "On to the next one", then the step; after a step let go, only the step. Each squat counted: its number.
  - What the screen asks beyond the step, as it first shows: the hints (step into view, knees out of view, legs hidden), the bed check and a bed not made, and a washroom trip that was too quick, went by another door, or counted.
  - The song coming back: "Back in bed?…" after lying down, "The music's back…" after a stall or a long time away (in a re-check, only lying down is said).
  - The selfie's first line as it starts, and "All done!" once the pass is in.
  - Again every 30 s while a step makes no progress (the hint while one shows), never while away on the washroom step or back in bed.
  - Never in the countdown or the ring: the song does that job. Never in the re-check's quick check, until "All done!" if it passes.
- **Never over the song:** a line waits while the song fades to 0 (0.3 s), and the song fades back in after the last one, so a song that comes back with a line comes back after it.
- **Volume:** their own laptop level, the one kept from before the alarm. While it rings the laptop is at the alarm volume, so a line plays at their level ÷ the alarm volume.
- **One at a time,** from a queue. A squat count takes the place of any line still waiting.

### Pose figure system
One jointed rig used for the routine list's mini figures.
- **Geometry:** a 120×140 view box. Hip (60,80), torso to (60,44), head dot at (60,26), shoulders at (60,46).
- **Bones:** upper arm 20 units, forearm 19, thigh 26, shin 25.
- **Strokes:** 11 units with round caps; head stroke 21.
- **Poses** are joint angles in degrees. Positive rotates a down-pointing limb toward the screen's left. All poses are mirrored, so your right hand appears on the screen's right. Bones not listed are 0.

| Pose | Upper arm L / R | Forearm L / R | Thigh L / R | Shin L / R | Root / torso |
|---|---|---|---|---|---|
| drink | 14 / −60 | 0 / −148 | 7 / −7 | | cup on right hand |
| walk | −22 / 22 | −8 / 10 | 24 / −20 | −4 / 14 | |
| make the bed | 112 / 120 | | 6 / −4 | −10 / 0 | root translate(16,0), torso −68 |
| squat | 45 / −45 | −135 / 135 | 55 / −55 | −55 / 55 | root translate(0,11) |

- **Pose change:** every joint rotates to its new angle over 500ms, cubic-bezier(.22,.8,.24,1).

### Full views: Ring, Up, Thought
The whole stage; the camera fills it.

**Warm-up** (the 4 minutes before a real morning rings: the page opens early so the camera is up and steady by the ring)
- The clock (330px, Chalk), and "Alarm 07:30" (72px, Chalk) over "Rings in 3:58" (170px, Chalk), counting down in place.
- The live picture small at the top right (30% of the stage, 64px in), with no skeleton or tags, and one line under it (42px, Chalk 2): "Camera on · nothing saved" ("Recording · stays on this laptop" while recording), "Camera starting…" or "Camera not ready · retrying".
- No bottom bar, no song, no voice, no pilot exit and no typing: nothing is asked of them before the ring. The lamp and the alarm volume wait for the last 10 s before it. At the ring the picture grows back to the whole stage (700ms) and the Ring view takes over on the same page.

**Ring** (the instant the alarm fires)
- Live view of the whole room, you in bed.
- Ring time (330px, Chalk).
- "You set this." (72px, Chalk) over "Get up." (170px, yellow).
- Bottom bar: status row and a volume bar rising in amber.
- Skeleton at 55% opacity.

**Up** (you stand): the line swaps to "Up. Good.", the song fades out (see Quiet once up), and the Thought view follows. After the Thought the layer fades out (opacity, 700ms, cubic-bezier(.4,0,.2,1)) while the routine layout fades in from scale .985.

**Thought** (once per morning, right after Up: the first time you are classified standing, wherever you are)
- **Picture:** the layer returns with the video dimmed to 42%, the whole room. No skeleton and no tags.
- **Text:** thought time (200px), the quote at the length-based size, then the author line: author (Chalk 800) and "Work, Book · tr. Translator" (Chalk 2), 30px.
- **Progress line:** 960px in timeline style (dashed base, Chalk fill, yellow dot), with "Routine in 0:14" counting down, right-aligned below.
- **Song:** quiet (see Quiet once up).
- **Timing:** holds 15 s (progress runs 14 s), then framing guidance only if needed ("Step back" etc. until you are fully in frame), then the routine. There is no "To the desk" step. Lying down during it restarts as usual; it does not show again that session.
- **Not on the morning timeline:** at 60 min scale, 15 s is not a visible span.

### Done screen and morning selfie
After the routine the split layout shows "Done" (Chalk) / "You're up.", the "Re-check in" countdown and the Waiting phase. The window closes 5 s later, after the selfie when there is one, even with the re-check to come: nothing waits on screen for it. With **Morning selfie** on, a real morning (never a rehearsal or a re-check) first takes the selfie here:
- **When:** only once the server has the pass. The camera stays on through the pass for it, and goes off the moment the photo is taken or skipped.
- **Who:** only someone classified standing, with their hips clear of the bed (the bed outline, or the bed the detector sees, plus its margin). Never in bed, never during the routine.
- **First time:** "Set your selfie spot" / "Stand anywhere, facing the camera." It is taken after 1 s standing still with the nose and both shoulders in view, and that spot becomes the mark.
- **Every morning after:** "Find your spot" / "Head and shoulders on the dots."
  - The first photo lies faint (30%) under the live picture, mirrored and fitted with it.
  - Three Chalk rings (4 sensor px stroke) mark the nose and shoulders. Each is as wide as the match tolerance, 0.15 of the mark's shoulder width, and they turn yellow while you hold.
  - It is taken after 1 s held on the mark.
- **Meter:** "Skips in 0:42" (amber countdown from 1:00) while you are not in place; "Hold still" (yellow hold, seconds) once you are, with the skeleton filling yellow.
- **Phase word:** "Selfie", yellow.
- **Skip today:** the alarm's only button besides the re-check's I'm up, and only during the selfie. It sits at the camera panel's bottom-right (28px in): a Ground plate with a 2px Chalk 2 inset outline, 4px radius, 72px tall, "Skip today" (30px/750) and an outlined "Esc" key. Esc does the same.
- **Timeout:** after 60 s without a photo it skips, and nothing is saved.
- **After:** "Done" / "Selfie saved." ("The selfie didn't save." if the server refused it; "You're up." when skipped). The camera reads "Off · selfie saved" and the camera panel "Only the selfie was saved".
- **Stored:** `data/selfies/YYYY-MM-DD.jpg` (the date of the ring) at the camera's own resolution, JPEG quality 0.85, as the camera sees it (not mirrored). The first one is also kept as `reference.jpg` with its mark (`mark.json`, which notes the photo's date; a mark without a date belongs to the oldest photo). Deleting that photo deletes the reference and its mark too, so no copy is left, and the next morning is "Set your selfie spot" again.

**Plan** (Plan when you stand on, with a plan written the night before): it takes the thought's place in the Thought view, at the quote size for its length, with "Your plan" as its author line and no source. It shows even when there is no thought to show. The rest of the view is unchanged.

**Done with a plan:** once the routine is done, the plan takes the camera cell on a solid Ground plate that fades in (500ms) over the camera-off picture, under its own "Your plan" label in place of "You · live". With Morning selfie on it waits for the selfie, which needs the camera cell: it shows once the photo is taken, skipped or timed out.
- The plan: Sofia Sans 650, line-height 1.18, Chalk, 92px up to 70 characters, 70px up to 120.
- The thought it stood in for, past a 2px Rule line 52px under the plan and 40px above the thought: sub size (42px/650, Chalk 2), then the author line (24px; author Chalk 2 800, source Dim). With no thought, just the plan.
- Padded 110px 72px 72px and centred in the cell's height. The longest plan with a 220-character thought still fits.
- The left column, the meter and the morning row are as on any Done screen. Without a plan the Done screen is unchanged.

### Re-check: look, then one button
Half an hour after the pass (a minute in a rehearsal) the re-check opens in a normal window the size of the app window, not full screen. The camera runs only while that window is open, and the screen stays theirs unless they are back in bed. It has no routine: it checks they are not asleep, then asks for one click.
- **Quick check:** the split layout, scaled whole into the window. "Quick check" / "Are you up? Stand in view.", the Re-check phase (yellow), an amber count meter "Rings in 1:41" from 2:00, and no routine list. The camera cell shows the live picture. Song "Off", and the voice guide is quiet.
- **Seen up:** once they are seen standing anywhere for 3 s, or the bed is seen empty for 10 s (lit, frames coming, nothing in the bed area: the mapped outline, or the bed the detector sees), the command becomes "Press I'm up" / "Click it, or press Enter." and the I'm up button appears. The count runs on. A click passes: "All done", and the window closes 5 s later.
- **It goes full screen** when they lie in the bed for 3 s, or when the window has been open 2 min without a click (dark, nobody in view, the camera down, or simply no click). The alarm reopens in kiosk with the song, climbing from 40%: "Get up" / "Stand in view. Gives up 07:26." over the volume meter. Once the camera sees them up, as the ring does, the song goes quiet, the same "Press I'm up" and button appear, and the voice guide asks for it. The song comes back at full, until they are seen up again, when they lie back in bed for 3 s or nobody has been seen for 20 s (out of the picture, or the camera out): someone asleep out of view looks the same as someone up and away, so the button goes with it. Up for 3 min without a click brings the song back too, with the button still there. Typing standing in, or the camera coming back, starts the look afresh. Opened again for any reason after that, it stays full screen.
- **I'm up button:** a real button where the routine list would be, pinned to the bottom of the left column (52px in from each side, 34px up, 160px tall): Signal Yellow, 4px radius, an Ink check icon and "I'm up" in Extra Condensed 800 capitals at 72px. Flat, with no glow. It takes the focus as it appears, so Enter or Space presses it too, with the yellow focus ring. It shows only while they count as up, and lying in the bed takes it away at once, so a click from bed never passes.
- **Camera down:** typing stands in, as at any stage, and the phrase passes the re-check.
- **The 10-minute give-up** still counts from when the re-check opened.

### App shell
One app window (Chrome app mode) holds every page; the alarm itself stays a separate full-screen stage. Reference mock: `private/design/mock-settings.html`.

**Size.** The window opens at 1100×800 and can be resized or maximized. Each page fills the space under the tab bar and follows the responsive rules under Layout.

**Title bar** (32px, #070707): the app icon, then "NoSnooze".

**Tab bar** (3rem, 1px Rule bottom line, gutter padding):
- **Brand:** the app icon (the No Z mark, `/icon.png`, 1.75rem) plus "NOSNOOZE" (Extra Condensed 800, lead size). A tab bar under 67rem (its content) shows the icon only.
- **Tabs:** an icon plus a label (label style), in this order:
  - Settings (gear)
  - Test tonight (task). Its red badge shows how many checks fail (18px pill, Ink 12px/800).
  - Camera setup (camera)
  - Thoughts (sun)
  - Stats (chart). With a streak of at least 1, the flame icon and the streak number follow the label (Chalk 800). A broken streak shows nothing there, never a zero.
- **Tab states:** a tab is Chalk 2 and turns Chalk when current. One 3px yellow underline slides to the current tab (translateX + scaleX, 320ms) and follows it when the window is resized. Hover fills the tab with Panel.
- **Camera status,** at the far right on every page: "Camera off · nothing was saved" (Dim icon) or "Camera on · nothing saved" (yellow icon). It is this window's camera, which Camera setup and Test tonight use and never record.

**Routes.** These are hash routes, so reloads and links land on the right page:
- `#/settings` (the default)
- `#/test`
- `#/camera`
- `#/thoughts`
- `#/stats`
- `#/music`, a page under Settings with no tab of its own; Settings stays the current tab.

These open other pages:
- Settings: "Run the checks" opens Test tonight and runs them, "Manage →" opens Thoughts, "Set up" under Devices opens Camera setup, and "Manage →" under Songs opens Music. Music's "← Settings" goes back.
- Test tonight: "Open Camera setup →" opens Camera setup.
- Leaving Camera setup by a tab keeps the wizard's progress.
- Leaving Settings with unsaved changes keeps them until you come back, unless the settings were saved elsewhere in between; then they are dropped with the toast "Settings changed elsewhere".
- After a page change the focus moves to the new page's heading.

**Page change.** The new page slides in from the side of its tab, translateX(±28px) to 0 with opacity 0 to 1 over 300ms (swap easing). The old page leaves the other way. Reduced motion swaps instantly.

**One primary action per page.** It's the only yellow button on the page:
- Settings: "Save changes", shown only when something changed.
- Test tonight: "Run all".
- Thoughts: "Add", disabled until there's text.
- Music: "Open folder".
- Camera setup: "Next" or "Looks right".

Everything else is a ghost button or a text link (icon + label, Chalk 2, with Panel fill and Chalk text on hover).

**The One Size Rule.** Every button, link, field and segmented control is one height (`--control`, 2.5rem) with one side padding (`--control-pad`, 1rem) and the label type (750). Primary (yellow), chalk, ghost (1px outline) and link (no fill until hovered) differ only in fill, outline and colour, so controls side by side always share height and baseline. A link at either end of a line pulls out by its padding so its words line up with the text around it. Where a row is shorter than a control (the Test tonight pass grid), the link reaches into the row gap instead of shrinking.

**Segmented control.** A 1px Rule-strong outline around a 3px track; every choice is as wide as the longest label, with 1rem either side, so no label touches an edge. The chosen one fills Signal Yellow (2px corners) with Ink text; on Tomorrow and Starts in the fill slides between choices (280ms). The wizard's door names use the same control.

### Settings page
Two columns, 2fr | 3fr, the left at least 25rem (the Tomorrow control and its time field on one line), inside the `--max` width, with the 1px Rule between them in the middle of the gap and through the full height. Each side is its own top-aligned stack of sections (see Sections under Layout), half a `--group` under the tab bar, so a line appearing on one side never moves the other. Both sides fit every window from about 1000×700 up, with the plan field shown and a two-line checks summary, so the page never scrolls. A 3.5rem footer sits below and stays put. At 960px or less the page is one column in reading order: next alarm, tonight, your name and the washroom limit, the week, the checks and thoughts, the devices, then the morning extras.

**Left column: the alarm, tonight and you.**
- **Next alarm:**
  - The heading "Next alarm".
  - The time (Extra Condensed 800, 140px).
  - One quiet line under it (body/700, Chalk 2, with the date in Chalk). It never repeats the time:
    - Usual: "Thu 3 Dec · in 7 h 12 min".
    - Tomorrow only: "Thu 3 Dec · just tomorrow · in 7 h 57 min".
    - Skipped: "Fri 4 Dec · tomorrow skipped · in 1 day 7 h".
    - No day on: a Dim "Off" in place of the time, and "No alarm set · switch on a day".
  - **Tomorrow:** a small label above a segmented control: Usual / Skip / Other time.
    - The yellow block slides under the choice (280ms).
    - With Other time, a 4.5rem time field fades in to its right (250ms, 8px slide).
  - **Rehearse a morning:** a text link (play icon) with a "?" at the end of the "Next alarm" heading. It opens the Rehearse menu (see Rehearsal) under it, lined up with the column's right edge.
    - In the 60 minutes before an alarm, it becomes a yellow "I'm up · do it now" button. That starts the routine at once, with no count.
    - When a rehearsal can't start, the reason (small/650, Dim) takes the link's place, such as "An alarm is already running."
- **Tonight** (with a "?"): three stops on a 3px dashed Rule-strong line.
  - **Reminder** (left): an editable time field. This is the bedtime reminder setting.
    - With Bedtime from wake time on, it shows the computed time as plain text in place of the field (ring − 8 h of sleep − 15 min to wind down, Extra Condensed lead, Chalk), and it can't be edited. It fades out with Ring and Re-check when there is no ring tonight.
  - **Ring** (at 62%): a yellow ring, with its name and time in yellow.
  - **Re-check** (right): Ring + 30 min.
  - Labels sit under each stop: name small/750, time Extra Condensed lead.
  - "7 h 45 min sleep" (small/650, Dim) sits above the long stretch.
  - The stops are deliberately not to scale, so the three can never collide. A new time swaps the labels in place (360ms swap-in).
  - Skip: Ring and Re-check fade out, and "No ring tomorrow" (amber, small/750) appears at the right.
- **Tomorrow's plan** (only while Plan when you stand is on): a small label, "Tomorrow's plan" ("Today's plan" after midnight, like the Tomorrow control), over a full-width field with the placeholder "When the music drops, I will…", at most 120 characters. It sits under the three stops, `--inner` below them. A morning that passes uses it up, so the field is empty again by the evening. With the switch on and no plan written, the reminder's notification adds "Write tomorrow's plan in NoSnooze".
- **Your name and the washroom limit:** two rows of a label and its field, the fields lined up in a column at most 16rem wide.
  - The heading is the name field's label, "Your name", with a "?" ("Used in the morning greeting."), beside the field with the placeholder "Optional". The Up view greets you by it.
  - "Washroom up to [40] min" (body/750, Chalk 2, a 4.5rem number field from 10 to 90) with a "?": "While you are away on the washroom step, the song stays quiet up to this long. Then it comes back." (see Quiet once up).

**Right column: the week, the checks and thoughts, the devices, the morning extras.**
- **Every week** (with a "?", "Switch a day off and it never rings"): a seven-day strip of equal columns with 0.5rem gaps. Each column holds:
  - The day (800; tomorrow's day in yellow).
  - A time field, 4.5rem or the column's width if that is less.
  - A toggle.
  - A one-line note: "Off" in Dim, or tomorrow's one-off in yellow ("07:15 once", "Skipped").
  - Hover fills the column with Panel.
- **Check it works | Thoughts:** two sections side by side, a `--group` apart, whose heading and value rows line up across. Each heading carries its one link at the end. When their side is under 33rem they stack, still a `--group` apart.
  - Check it works: "Run the checks" (retry icon) at the end of the heading, then a 15-cell strip over "11 pass · 3 to fix · today 17:02" (counts in Chalk and red). The Test tonight tab has the details.
  - Thoughts: "Manage →" at the end of the heading, then "30 thoughts" (body/750) plus "one shows for 15 s" (label, Chalk 2).
- **Devices:** a three-column grid, Camera | Lamp | Songs. Each column is a small label with its icon and its one link at the end, then its value, and these two rows line up across the columns, 0.75rem apart so a link can reach into the gap. The songs column is never narrower than its count and Play; the camera and lamp share the rest. When their side is under 33rem, the devices go one a line instead: label and value, still in columns. The menus open upward, since the devices sit at the bottom of their side.
  - **Camera:** a select showing the camera in use; a long name ends in an ellipsis. Its menu lists the connected cameras and tags the one "in use". "Set up" sits at the end of its label.
  - **Lamp** (with a "?"): "No relay connected", or, once a serial port is found or set, the port select ("No lamp", then the ports).
  - **Songs:** "5 songs" with "Play 3 s" beside it, and "Manage →" (opens Music) at the end of its label.
  - **Alarm volume** (with a "?"), under the devices: its label, a slider (20–100%), the level, and "Reaches it in" with a seconds field, on one line while they fit.
  - **Recording,** under the volume: a switch, on by default, labelled "Save camera video and numbers to improve tracking (stays on this laptop, 14 days)" (label size, two lines at most), and "Delete all" at the end of the line. Delete asks twice: the first press turns it to "Press again" for 4 s. Then a toast says "Recordings deleted".
- **Morning extras:** five opt-in switches, all off until turned on. Each is a toggle, its label (body/750, Chalk 2 while off, Chalk while on) and a "?":
  - Plan when you stand: "One line you write the night before. It shows when you first stand, then it is cleared."
  - Bedtime from wake time: "The reminder comes 8 h 15 min before each ring: 8 h of sleep and 15 min to wind down."
  - Squats task: "Adds 10 squats to the morning tasks, counted by the camera."
  - Morning selfie: "After the tasks, one photo from the same spot each morning. It stays on this laptop until you delete it."
  - Voice guide: "A calm voice says each step, at your own laptop volume, and repeats it if you don't follow." A small play link between the label and its "?" says the greeting once, at the laptop's volume as it is (see Voice guide).

  They sit two to a line in columns (0.625rem × 2.5rem gaps); under 33rem, one a line. Their tips open upward and to the left, since the switches sit at the bottom right. A switch changed counts as an unsaved change ("Squats task on").

**Footer** (3.5rem, 1px Rule top line, its content on the page's `--inline`):
- **Clean:** a check and "All saved · 23:18" (Chalk 2).
- **Dirty:** #16140E with a 2px yellow top line. "2 unsaved changes", plus what changed ("Sunday on · tomorrow 07:15", small, Chalk 2), a ghost "Discard", and a yellow "Save changes", the same size (min-width 9.5rem, so "Saving…" doesn't shift it).
- **Saving:** a 3rem × 4px Ink bar fills inside the button. Then the clean state returns: the check pops (260ms), and a Chalk toast ("Saved · next alarm Thu 3 Dec, 07:15", 44px, 2.5 s) rises above the footer.
- **While an alarm rings,** the footer becomes the emergency stop: a 2px red top line, the stop icon, "Emergency stop · type", the phrase (Extra Condensed lead), a field and a ghost "Stop". It isn't shown at any other time, and nothing else on the page moves.

### Test tonight page
`--group` above, `--inline` either side. The header (title, its line and the strip) is the first section: it stays put with the section rule under it, and the other sections scroll under it when the window is too short. Checking, To fix and Pass are sections, ruled apart.
- **Header:** "Test tonight" (page title), with a yellow "Run all" at the right. Below it: "Last run today 17:02 · next alarm Thu 3 Dec, 07:15" (label/650, Chalk 2).
- **Strip:** 15 cells, 0.75rem tall, 4px gaps, across the content width. A pass is Chalk, a fail red, a running check yellow, and one still to run is outlined.
- **To fix** (shown first, its heading "3 to fix" in red). One row per failure, 20px apart:
  - A 24px red square with an Ink ×.
  - The name (body/750, Chalk).
  - One sentence (label, Chalk 2, at most 70 characters a line) that states the problem, then the fix.
  - One ghost action: "Retest" or "Open Camera setup →".
- **Pass:** the heading is the count, with "Show details" at its right. The passes sit in a grid of columns at least 17rem wide: three at the default window, four on a wide one (check + name, label/650, Chalk 2). Show details adds each result line. Checks still to run sit in the same grid with an outlined mark; the ones Run all leaves out (lamp, screen, sleep) carry their own small action.
- **Running:** the row's mark becomes a 3px yellow ring, its line turns yellow ("Playing…"), and its strip cell turns yellow. A pass pops its check (260ms). Checks that talk while they run or wait for an answer (camera, sound, lamp, screen, sleep) get a full row under "Checking", above the fixes; the quick server checks just ring yellow in the grid.
- **Restored:** the page opens on the last run, with each result's line, so the fixes show without running anything.
- **The 15 checks,** in page order. The first nine run on the server:
  - Next alarm
  - Wake task
  - Wake timers
  - Sign-in after sleep
  - Lid closed
  - Songs
  - Volume and device
  - Vision model
  - Room map
  - Camera permission
  - Camera sees you
  - Sound test
  - Lamp test
  - Screen comes back
  - Sleep test
- **Fix lines** name the fix for the problem found: a muted device says unmute, a device at 0% says turn it up, a busy camera says close the other app.

### Thoughts page
`--group` above. One column at most 45rem wide, starting where the other pages' titles start, for a comfortable line length. The header (title, line, add row) is the first section, with the section rule under it; the line kept for an error is the space above that rule.
- **Header:** "Thoughts" (page title), then one line: "One shows for 15 s the first time you stand. None repeats until all have shown."
- **Add row:**
  - A field ("Add a line you want to wake up to", with a "0 / 220" counter) and "Add" (outlined and disabled until there's text, then yellow).
  - Over 220 characters, the field shows the error state.
- **Sections:** "Yours · 2" and "Built in · 28", ruled apart.
  - "Hidden 3 · Restore" sits at the right of the Built in label. Restore is 40% opacity when nothing is hidden.
- **Lines:** body/650 Chalk, line-height 1.4. Built-in lines carry their source underneath (small/700, Chalk 2: "Author · Work, Book · tr. Translator").
  - There are no dividers between lines; the first line's words sit `--inner` under the heading.
  - Hover or focus fills the row with Panel and shows its one action at the right: "Delete" for yours, "Hide" for built-in lines.
- **Hide or delete:** the row slides 28px right and fades (220ms), the rows below glide up (260ms), and the hidden count pops.
- **Long lists** scroll inside the page; the header and add row stay put.

### Stats page
`--group` above. One column at most 64rem wide, starting where the other pages' titles start. The header (title and its line) stays put and the sections scroll under it.
- **Header:** "Stats" (page title), then "Every real morning on this laptop. Rehearsals don't count."
- **Streak | Time to get up:** two sections side by side (1fr | 2fr, the left at least 14rem), a `--group` apart. Hidden until there is a morning.
  - **Streak** (with a "?": "Good mornings in a row: up within 10 min of the ring, with every task done. A day without an alarm neither counts nor breaks it."):
    - The flame icon and the current streak, window hero size, Chalk, with "in a row" (small) under it.
    - With no current streak the hero is left out for "A good morning starts a streak." (body/750, Chalk 2). A broken streak never shows a big zero.
    - Two labelled values under it (small/750 label, body/750 value): "Best" ("5 mornings", or "None yet") and "Last 14 days" ("11 of 14 mornings good").
  - **Time to get up · last 30 mornings:** one bar per morning, oldest on the left.
    - Bars are 1.75rem wide with 2px gaps, on a 9rem plot with a 1px Rule-strong baseline. A bar is Chalk up to 10 min and Dim after. A morning nobody was seen standing in keeps its place as a 3px Rule-strong stub.
    - The height stands for at least 15 min and at most 30; a longer bar is cut at the top.
    - A dashed 1px #5A574F line marks 10 min behind the bars, labelled "10 min" (small, Dim) in a gutter at the right. The first and last dates sit under the bars (small, Dim). The chart is as wide as its bars; in a narrow window the bars narrow to fit, so the page never scrolls sideways.
    - Hover fills the bar's column with Panel and shows its tip: "Thu 3 Dec · up after 2:14".
- **Mornings · N:** a table, newest first. Rows are one control tall with a 1px Rule line between; headers are small/750, Chalk 2. Columns:
  - A check for a good morning, nothing otherwise.
  - Day ("Thu 3 Dec", 750).
  - Ring ("06:30", with a small Dim "· early" for an early check-in).
  - Up after (m:ss from the ring, or "Not seen").
  - Done after (m:ss from the ring, or "Stopped").
  - Re-check ("Up", "Gave up", "Stopped" or "None").
  - Plan (Chalk 2, one line, ending in an ellipsis).
  - Selfie, only once there are selfies: the morning's photo, 2rem tall at 4:3, cropped to fill, as taken (not mirrored). A morning without one leaves the cell empty.
  - A missing value is a word in Dim, never a dash.
  - The last 14 show until "Show all 20", a link under the table; "Show fewer" folds them again.
- **Timelapse · 30 photos** (with a "?": "One photo each morning, from the same spot. They stay on this laptop until you delete them."), after the Mornings. Every photo is shown as taken, not mirrored, which is how a selfie timelapse reads.
  - **Player:** a canvas at most 36rem wide in a fixed 4:3 Camera Ground box, so a photo loading never moves anything. Each frame is the photo, contained, with its date ("Fri 4 Dec 2026", Sofia Sans 750, Chalk) on a solid Ground plate in the bottom-right corner, sized to the picture (1/24 of its height), so it is burned into a saved video too.
  - **Beside it** (under it when there is no room), each a small label over its control: Range, "7 d · 30 d · 1 year · All" (30 d at first), and Speed, "4 fps · 8 fps · 12 fps" (8 fps at first). A range counts back from the newest photo, not today, so a month without selfies never empties it. Under them, two ghost buttons of one width, "Play" (play icon) / "Stop" (square icon) and "Save video" / "Saving…", then one line, small/700 Dim: "22 photos · Thu 5 Nov 2026 to Fri 4 Dec 2026".
  - **Playing:** from the range's first photo to its newest, once, at the speed chosen, which can change while it plays. Stopped, it holds the photo it was on. A new range stops it and shows the range's newest photo.
  - **Save video:** draws the range's photos on the player one by one, each encoded (VP8, every frame a key frame) before the next is drawn and stamped with its own time at the chosen speed, so every photo is in the video for exactly its frame time. It runs as fast as the laptop can encode, so a busy laptop only takes longer. Then the browser downloads `nosnooze-timelapse-<first date>-<last date>.webm` to Downloads, and the toast says "Video saved to Downloads". Every frame states its duration in the file, so the last photo holds for its full time too. While it saves, Range and Speed are disabled; Stop, or any delete, ends it and nothing is downloaded.
  - **Strip:** the range's photos in one row, 4.5rem wide at 4:3 with 2px gaps, oldest first, scrolled to the newest. It scrolls sideways inside itself, never the page. The photo on the player has a 2px Chalk outline inside its edge. A click shows that photo. Hover or focus shows a 1.5rem Ground plate with a × at its top-right: delete.
  - **Delete row**, one control tall, under the strip: the link "Delete all photos". Asking (the link, or a photo's ×, which also shows that photo) swaps the row in place for the question and two buttons, focus on Keep: "Delete all 30 photos? They can't be brought back." with a Chalk "Delete all", or "Delete the photo of Fri 4 Dec 2026?" with a Chalk "Delete", then a ghost "Keep". For the photo the selfie spot was set from, a second line (small/650, Chalk 2) under the question: "This is your selfie spot. Deleting it means setting a new spot next time." Keep or Esc puts the link back. A delete toasts "All photos deleted" or "Photo deleted", and the page shows what is left.
  - **One photo:** a still, its date burned in, with no Range, Speed or buttons; the strip has its one photo.
  - **No photos:** the heading "Timelapse" and "No selfies yet. Turn on Morning selfie in Settings." (label/650, Dim).
- **Empty:** with no morning yet, the Mornings heading and "No mornings yet. Your first one shows here." (label/650, Dim), then the Timelapse section.

### Music page
Opened from Settings → Songs → Manage. "← Settings" above the title, "Open folder" (the one primary) at the title's right. Two columns like Settings (2fr | 3fr, the 1px Rule between them), each a stack of ruled sections; under 960px, one column. Under the title only the songs scroll, with the scrollbar at the window edge; how they play stays put beside them.
- **Play order:** a segmented control, "My order · Shuffle · Mine first", with one line under it saying what it does (Mine first: the pinned songs in list order, then the rest shuffled).
- **Next alarm starts:** "Continue · From the top · Pick one", with its line under it. Pick one shows a song picker and "Next alarm only" in the same fixed-height space, so Last time never moves.
- **Last time:** "Stopped at **Song**, 1:42 in", or "No alarm has played a song yet." (Dim).
- **Up next** (the next 6) and **All songs · N**: rows one control high. Each row has its place number (a ▶ preview on hover; one preview at a time, stopped when you leave), the name, its length (from the file, not stored), then a pin in Mine first, and a grip. Hover or focus shows "Play next" and "Skip" over the length. A song that won't play says "Won't play" in Red; a picked song carries a "Picked" tag.
- **Reorder:** drag by the grip (rows slide out of the way and every row shows the place it would take), or focus the grip and use the arrow keys.
- **Rehearsals** play from the current place and never move it.

### Rehearsal
A rehearsal runs the real alarm on demand. Nothing is counted; its camera is recorded like a morning's while the recording switch is on.

**Entry.** "Rehearse a morning" opens a menu: 19rem wide, Panel with a 1px #3A3934 inset, opening from the link (scaleY .94 to 1 plus a fade, 160ms). It holds:
- "Starts in" and a 10 s / 30 s / 60 s segmented control, which remembers the last choice.
- One sentence: "Lie in bed during the count. Then the real ring and routine, and a re-check after 1 min. Nothing is counted."
- One Dim line: "This window closes while it runs."
- A Chalk "Start" button and a ghost "Cancel".

**Count screen.** Start fades the alarm stage in full screen (400ms), in the Split layout:
- **Status row:** only what's on. The camera always shows ("Camera On · nothing saved", or "· recording"). Song and Lamp appear when they switch on. There are no dividers, just 44px gaps.
- **"Rehearsal" tag:** a retry icon plus Extra Condensed 30px, in a 44px box with a 2px Chalk 2 outline. It sits under the status row, and at the top right of the ring view. It stays to the end.
- **Command and sub:** "Go lie in bed" / "Like you're asleep." Once you're in bed: "Stay there" (Chalk) / "It rings at 0:00."
- **Count block,** at the bottom of the left column where the routine list goes:
  - The label "Starts in", with "Esc ends the rehearsal" at the right (an outlined key).
  - The number (Extra Condensed 800, 230px, Chalk).
  - A 30px amber bar that drains.
- **Camera column:** live, the whole picture. The tag changes from "You" to "Walking" to "In bed · ready".
- **Morning row:** the phase word (amber "Counting", then Ringing, Routine, Waiting, Re-check, Finished) and five stops by name only: Count, Ring, Routine, Done, Re-check.

**Flow.** Esc ends it at any point: the stage fades out, and the app shows a toast, "Rehearsal ended · not counted". The app window closes while the alarm screen runs (they share one Chrome profile), so when a rehearsal ends, however it ends, the server opens the app window again on Settings and hands it that toast with its next heartbeat. An early check-in that passes does the same with "Morning done early · re-check at 07:12".
1. The real ring view and routine run unchanged, with the tag.
2. After passing, the Done screen shows "Re-check in" counting down from 1:00, and the alarm screen closes 5 s later.
3. A minute later the re-check opens in its window and behaves as on a real morning.
4. The end: "Rehearsal done" / "Next real alarm Thu 07:15." It shows three result rows (Up from the ring 0:03, Routine passed, Re-check passed), a Chalk "Back to Settings" and a ghost "Rehearse again".

### Camera setup wizard
Reference mock: `private/design/mock-camera-setup.html`. The camera is on for the whole wizard, and only the shapes are saved, never a picture.

**Step bar** (4rem, full width, 1px Rule bottom line):
- **Back cell** (4rem): an arrow plus "Back" ("Settings" on step 1), with a 1px Rule right edge.
- **Five equal steps** across the rest of the width: a 1.75rem number circle and a name (label/750).
  - To do: a 2px #5A574F ring, name in Dim.
  - Now: a yellow circle with Ink text, name in Chalk.
  - Done: a Chalk circle with an Ink check.
  - A 4px bar along the bottom of each step fills yellow while it's current and turns Chalk when done.

**Body:** a left panel `clamp(26rem, 36vw, 30rem)` wide, so the instruction keeps a readable line, then the picture.
- **Left panel** (padding 1.625rem 1.75rem; scrolls only in a very short window):
  - The instruction (page title, yellow; two lines reserved).
  - One sub sentence (body, Chalk 2; two lines reserved).
  - Rows: a 1.5rem mark, a name (body/750) and a state line (label/650). 0.5rem apart, with no dividers. The selected row fills #16140E.
  - The actions, pinned to the bottom, with one primary.
- **Picture:** the live view, mirrored, with "Live · mirrored" on a Ground plate. It keeps the camera's own aspect and grows with the window until it meets the panel's edge or the 9rem kept for the words under it; when it is height-limited it is centred. Under it, one sentence of explanation (body/650, Chalk 2, at most 75 characters a line) at the picture's width.

**Steps:**
1. **Check:**
   - Camera, Picture and Light each tick as their check passes; Light shows a % bar.
   - Person detection names the model in use: "YOLO11", or "Built-in · more mistakes" with a "YOLO11" download button (Downloading…, then the models reload; "Download failed" keeps the button). It never holds up Next.
   - Next turns on when all three pass.
   - Failure states: "No camera" and "Too dark".
2. **Step out:**
   - "Walk out and back" runs on a 10 s count, then the local model maps the bed and doors as outlines.
   - "Still see you · step out" appears as a banner if you're in view.
   - The pose model can see someone in an empty chair or a rumpled bed. After about 6 s of "Still see you" with nobody standing, the local AI is asked once whether a real person is in the picture:
     - While it thinks, the Room empty row reads "Checking with the local AI · about 20 s", and a "Checking" bar shows the elapsed time, like the doors search.
     - "No": the room counts as empty for the rest of the step, and the row reads "Nobody here · furniture fooled the camera". From then on only a standing person counts as in view.
     - "Yes", or no answer: "Still see you · step out" again, and it is asked again only after another 20 s of the same.
     - Without the local AI, it waits as before, with the hint "Fooled by furniture? Move it, or step 2 waits".
     - Only setup asks it; a morning never does.
   - If the AI fails, he gets "Try again" or "Add doors by hand", which goes to step 3.
   - When it's done: "Next, check the shapes."
3. **Fix shapes:** the polygon editor, below. The shapes are fixed before anything is chosen on them.
   - "Check the shapes" / "Fix any that are wrong: drag a point, add a door, or delete one that isn't a door." After a camera move: "Check every shape".
   - "Looks right" moves on at once when nothing is wrong.
   - Door tags read "Door 1", "Door 2" (numbered left to right as seen) until a door has a name, so they match step 4's list. The washroom door's tag stays "Washroom".
4. **Name doors,** on the fixed doors:
   - Picking the washroom door is required: until then the line reads "Pick the washroom door to continue", and each door's tag reads "Door 2 · Washroom?" in yellow, matching its row.
   - One door: "Is this the washroom door?"; "No" goes back to step 3 to add it. No doors: "Add the doors" / "No doors yet. Draw them in step 3."
   - A washroom door deleted in step 3 has to be picked again here.
   - Other doors are Balcony, Other, or a typed name (up to 20 characters, with an "n / 20" counter), as a segmented control on its own line under the door's name. Tags on the picture update as he types.
5. **You in the room:** three tasks, each of which can be skipped.
   - Lie in bed for 5 s, with the hips inside the bed outline, shown by a "Lying 2.9 s" bar.
   - Stand up for 5 s, anywhere outside the bed, with knees in view.
   - Walk out of the washroom door and back.
   - There's no spot area. Mornings keep the 3-minute washroom rule.

**Summary:** what was saved (camera · light, 1 bed · 2 doors, points, door names, 3 of 3 tasks), one line under each step, then "Close" and "Start over" (back to step 1, camera on). A saved map with a bed and a washroom door, not flagged as moved, opens on the summary with the camera off; step 5 reads "3 of 3 done" once all three tasks passed (saved as `checkedAt`, cleared when the bed or washroom outline changes), else "Not done yet".

**Polygon editor:**
- **Areas:** polygons in sensor coordinates (1280×720), with any number of points (3 or more), drawn with 2px non-scaling strokes.
  - Bed: Chalk 2. Doors: Chalk. Tags sit on solid plates.
  - The selected area is yellow, with a 10px square handle at each point (Ground fill, 2px yellow).
- **Point editing:**
  - Drag a point to move it.
  - Click an edge to add a point; a yellow + follows the pointer on the edge.
  - Del or right-click removes a point, and a toast offers "Point removed · Undo".
- **Tools,** two rows of two equal ghost buttons above the primary: "+ Bed area", "+ Door", "Undo", "Delete".
- **Invalid shape:** when edges cross, the outline and its tag turn red ("Bed · edges cross"). The status reads "Edges cross · move a point back, or Undo" (red), and "Looks right" is disabled until it's fixed.
- **Hint line** at the bottom: "Drag a point · Click an edge to add a point · Del or right-click removes a point".

### Motion summary
All motion is transform or opacity, except per-frame text updates. Everything reacts to a state change.

| What | Duration and easing | Explains |
|---|---|---|
| Pose morph | 500ms cubic-bezier(.22,.8,.24,1) | You changed position |
| Hold fill (bar + skeleton) | Linear, the hold time | How long is left |
| Command and sub swap | 380ms cubic-bezier(.2,.8,.2,1), translateY + opacity | New instruction |
| Step-counted stamp | 260ms overshoot, held 700ms | Step counted |
| Routine state colours | 300ms | Step done or now |
| Restart band | 450ms in and out, cubic-bezier(.2,.8,.2,1) | Lay back down; routine reset |
| Full view to routine | 700ms cubic-bezier(.4,0,.2,1), opacity + scale .985 | You're up / thought over |
| Camera on/off | 500ms opacity | Camera opened or closed |
| Selfie reference and rings | Reference 500ms fade, rings 300ms fade; rings turn yellow over 300ms | Where to stand; you are holding |
| Timeline nodes | 400ms scale .5 to 1 + opacity | A time became real |
| Toggle knob | 220ms | Setting changed |
| Page change | 300ms swap, translateX ±28px + opacity | You moved to another page |
| Tab underline | 320ms swap, translateX + scaleX | Which page you're on |
| Menus (camera, rehearse) | 160ms, scaleY .94 to 1 + opacity, from the control | Choices for this control |
| Tomorrow switch | 280ms swap, the yellow block slides | Tomorrow's plan changed |
| Tonight labels, hero time | 360ms swap-in (translateY + opacity) | A time changed |
| Saving, then saved | 700ms bar fill, 260ms check pop, 2.5 s toast | It's saved |
| Hide or delete a thought | 220ms slide out, then 260ms rows glide up; count pops | The line is gone |
| Rehearsal full screen | 400ms fade over the app | The alarm screen took over |
| Working sweep (bed check) | 0.7–1.2s alternate, only while working | The local machine is busy |

**Reduced motion** (`prefers-reduced-motion: reduce`): all transitions and animations go to 0. Hold fills step in thirds. Sweeps stop. States still change.

## Do's and Don'ts

### Do:
- **Do** keep one instruction on screen at a time, as an imperative of 4 words or fewer ("Step back", "Drink water", "Make the bed"), uppercase via CSS, with no punctuation.
- **Do** write sub-lines as one short sentence, second person, ending with a period ("I need to see your knees.", "Cup or bottle to your mouth.").
- **Do** pair every number with a unit or format: "80%", "0.6 s", "1:48", 24-hour times ("06:30").
- **Do** write status as name + state ("Song 80%", "Lamp On", "Camera On · nothing saved") and keep "nothing saved" next to every camera-on state, except the morning selfie, which says "for your selfie", and a recorded alarm, which says "recording".
- **Do** write errors as problem then fix: "Laptop speakers: Bluetooth speakers not connected" / "Turn the speakers on and wait for the chime, then retest."
- **Do** quote thoughts verbatim with attribution "Author · Work, Book · tr. Translator". Mark the user's own lines "Yours".
- **Do** keep fixed boxes for anything that changes (command 2 lines, sub 1 line, meter reserved, tabular counters).
- **Do** show the whole camera picture, still: never zoom or follow.

### Don't:
- **Don't** use glows, neon, gradients, glass, blur or shadows for depth. Surfaces are solid.
- **Don't** use emoji, sparkles, exclamation marks or praise beyond "Good."
- **Don't** put status in pills or chips; they read as buttons.
- **Don't** use yellow for anything except "do this now", or red for anything except restart, fail and full volume.
- **Don't** put text directly on video except the full views' time and lines. Everything else sits on a solid Ground plate.
- **Don't** add a dismiss, snooze or close control to the alarm. The only exit is the routine (for the re-check, being seen up and then its I'm up button), or the emergency stop, which appears in the Settings footer only while it rings. A rehearsal is the one exception: Esc ends it. "Skip today" skips only the selfie, after the alarm has passed. Until 7 Dec 2026 the pilot exit takes the same stop phrase on the alarm screen. Quiet is no way out: lying down, stalling or staying away brings the song back.
- **Don't** show or store any frame outside the live picture. No screenshots, thumbnails, history or "recording" dots: a recording is said in words. Two things are kept, both never sent anywhere: the opt-in morning selfie, taken on the Done screen of a real morning, stored only in `data/selfies` and shown only on the Stats page; and the alarm's camera recordings while that switch is on, stored only in `data/recordings` for 14 days and never shown.
- **Don't** put small tracked uppercase labels above headings, or use stock icon fonts.
- **Don't** invent quote attributions, or show a line longer than 220 characters.
