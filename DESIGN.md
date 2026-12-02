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
  label:
    fontFamily: "Sofia Sans, sans-serif"
    fontSize: "24px"
    fontWeight: 750
    lineHeight: 1.2
  window-hero:
    fontFamily: "Sofia Sans Extra Condensed, sans-serif"
    fontSize: "140px"
    fontWeight: 800
    lineHeight: 0.9
    fontFeature: "\"tnum\" 1"
  page-title:
    fontFamily: "Sofia Sans Extra Condensed, sans-serif"
    fontSize: "46px"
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
    fontSize: "24px"
    fontWeight: 800
    lineHeight: 1
    fontFeature: "\"tnum\" 1"
  window-body:
    fontFamily: "Sofia Sans, sans-serif"
    fontSize: "17px"
    fontWeight: 650
    lineHeight: 1.35
    fontFeature: "\"tnum\" 1"
  window-label:
    fontFamily: "Sofia Sans, sans-serif"
    fontSize: "15px"
    fontWeight: 750
    lineHeight: 1.3
  window-small:
    fontFamily: "Sofia Sans, sans-serif"
    fontSize: "13px"
    fontWeight: 700
    lineHeight: 1.35
rounded:
  none: "0px"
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
    rounded: "{rounded.control}"
    height: "40px"
    padding: "0 15px"
  button-ghost:
    textColor: "{colors.chalk}"
    rounded: "{rounded.control}"
    height: "40px"
    padding: "0 15px"
  text-link:
    textColor: "{colors.chalk-2}"
    rounded: "{rounded.control}"
    height: "32px"
    padding: "0 10px"
  field:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.chalk}"
    rounded: "{rounded.control}"
    height: "40px"
    padding: "0 12px"
  tab:
    textColor: "{colors.chalk-2}"
    height: "48px"
  tab-badge:
    backgroundColor: "{colors.alarm-red}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    height: "18px"
  toggle-on:
    backgroundColor: "{colors.chalk}"
    rounded: "{rounded.pill}"
    width: "46px"
    height: "26px"
  segmented-selected:
    backgroundColor: "{colors.signal-yellow}"
    textColor: "{colors.ink}"
    height: "36px"
---

# Design System: NoSnooze

Product truth lives in `PRODUCT.md`.

## Overview

**Creative North Star: "The Morning Drill"**

One instruction at a time, readable from 2–3 m in a dark room by someone half asleep. The alarm screen works like a drill card: a huge command in condensed capitals, your own body on a live camera picture next to it, and two timelines (the routine and the morning) that always say where you are. Colour is never decoration. Yellow means do this now, amber means waiting or getting louder, red means restart or fail, and chalk means done or a plain fact. Everything else is near-black.

The camera picture is the centrepiece and the privacy promise at once. It is cropped and followed live (auto-framing), drawn over with your pose skeleton, and never saved. Every surface says so in words ("nothing saved"). Settings and Test tonight are used at night before bed and speak the same language, quieter.

Motion exists only to explain a state change: you moved, a hold is filling, a step is counted, the routine restarted, the camera turned off. Nothing glows, pulses or decorates.

**Key Characteristics:**
- Near-black ground (#0C0C0B) with hairline 2px rules between regions. No shadows, glass, gradients or glow.
- Sofia Sans Extra Condensed 800 in capitals for commands, times and numbers; Sofia Sans for everything else. Tabular figures everywhere, so counters never jitter.
- Every region on the alarm has one job and one label: Do this (left column), You · live (camera), Routine (list), Morning (timeline).
- Full-screen moments (Ring, Up, Thought) take over the whole screen, then cross-fade into the routine layout.
- Kiosk: 1920×1080, edge to edge, no browser chrome, no scrolling, no layout shift.

## Colors

Near-black and chalk, with three signal colours that each mean exactly one thing.

### Primary
- **Signal Yellow** (#FFC53D): "do this now", and nothing else. Used for the command text, the hold fill (bar and skeleton), the "Now" routine number, the morning timeline's current-time dot, the move-counted stamp, the primary button and the focus ring. 12.4:1 on ground.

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
- **Camera Ground** (#100F0E): behind the live video, visible when the crop or video is off.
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
- **Ring line** (800, 170px, uppercase, yellow): "Get up." (Up view: "Good.") Line A above it is 84px chalk.
- **Thought time** (800, 200px): the clock on the thought screen.
- **Command** (800, 140px, line-height 0.9, uppercase): the one instruction. The box is fixed at two lines (252px) so nothing below it moves.
- **Number** (800, 72px + 32px unit in Sofia Sans 700): hold seconds, volume, countdowns.
- **Phase** (800, 60px, uppercase): the morning phase word (Ringing, Routine, Restart, Waiting, Re-check, Finished).
- **Quote** (Sofia Sans 650, line-height 1.18, sentence case, 960px measure): 92px up to 70 characters, 70px up to 140, 58px up to 220. Longer lines are refused when added.
- **Sub** (Sofia Sans 650, 42px, line-height 1.3, chalk 2): one sentence under the command.
- **Status value** (Sofia Sans 800, 30px) under a **status name** (Sofia Sans 700, 20px, chalk 2).
- **Label** (Sofia Sans 750, 24px, chalk 2): region labels ("You · live", "Morning"), tags and routine names (28px).

### Hierarchy (app window 1100×800)
- **Window hero** (Extra Condensed 800, 140px): the next alarm time.
- **Page title** (Extra Condensed 800, 46px): "Test tonight", "Thoughts", and the wizard instruction (in yellow).
- **Time field** (Extra Condensed 800, tabular): 24px in 40px fields and on the Tonight stops; 20px in 30px fields.
- **Window body** (Sofia Sans 650–750, 17px, line-height 1.35–1.4): values, list lines, sub sentences.
- **Window label** (Sofia Sans 750, 15px, chalk 2): group labels, tabs, links and buttons.
- **Small** (Sofia Sans 650–750, 13px): captions and stop names. 12px only for badges, tags and "optional".
- **Rehearsal count** (Extra Condensed 800, 230px), on the alarm stage.

### Scaling rule
Build the alarm as a fixed 1920×1080 stage and scale it uniformly to the screen: `transform: scale(min(vw/1920, vh/1080))`, centred, with letterbox bars in Ground. Never reflow. On the same 15.6" panel at 1280×720 the stage scales by 0.667 and every element keeps its physical size. The 140px command has a cap height of about 92px (1.7 cm on this panel), above the ~47px minimum for reading at 3 m.

### Named Rules
**The Tabular Rule.** Every number that changes while visible uses tabular figures (`font-variant-numeric: tabular-nums`) and sits in a fixed-width box, so counting never moves anything.

**The Capitals Are Commands Rule.** Uppercase Extra Condensed only for commands, times, numbers and phase words. Sentences, quotes and UI stay in sentence case in Sofia Sans.

## Layout

**Alarm stage (Split).** 1920×1080 kiosk, no scrolling. A CSS grid with 2px gaps that show Rule through:
- **Columns:** 780px (Do this) | 1138px (camera).
- **Rows:** 928px | 150px (Morning).

**Left column** (padding 40px 52px 34px), top to bottom:
- Status row (≈70px).
- Command box (margin-top 34px, fixed 252px).
- Sub-line (margin-top 18px, min-height 60px, one line, no wrap).
- Meter (margin-top 30px): label row, then a 30px bar plus a number.
- Routine list, pinned to the bottom (5 rows × 50px, 2px gaps).

The restart band overlays the left column at top 402px. The meter keeps its space when empty (opacity 0), so the list never moves.

**Camera column:** the live view fills the whole 1138×928 cell, edge to edge.
- "You · live" label on a Ground plate at 28px, 24px.
- Target box at the top-right corner.
- Move-counted stamp at right 28px, top 250px.

**Morning row:** a 300px legend cell (label plus phase word, padding 22px 20px 18px 52px), then the timeline cell. The track is inset 40px left and 64px right, at y 84px.

**Full views** (Ring, Up, Thought): a full-stage layer above the routine layout.
- Camera fills 1920×1080.
- Time at 64px, 34px.
- 136px Ground bar at the bottom holds the status row and a volume bar (max 760×26px).
- Ring: the message sits bottom-left (left 68px, bottom 178px). It switches to the right side when your framed box centre is left of the screen middle, so text never covers you.
- Thought: the quote sits at left 72px, top 290px (960px wide), with the author line 34px below and the progress line at bottom 200px.

**App window:** one 1100×800 window with a tab bar and four pages. See App shell, Settings page, Test tonight page, Thoughts page and Camera setup wizard under Components.

**Spacing rhythm:** 4 / 8 / 12 / 16 / 24 / 28 / 40 / 52 / 64px. Region padding on the stage is 40–64px. Pages in the app window use 30–48px. Rows are 8px apart, and groups 20–40px. There's more space above a group than inside it, and spacing separates groups, not lines.

**The No Shift Rule.** Every box whose content changes has a fixed size: the command (2 lines), the sub (one line), the meter (reserved when empty), status values (fixed width), counters (tabular), and settings rows (min-height). States swap content, never geometry.

## Elevation & Depth

Flat. There are no shadows anywhere. Depth comes only from tone (Ground, then Panel, then Panel Done) and from 1–2px rules. Overlays on the camera are solid Ground plates, never translucent or blurred. One exception that isn't elevation: timeline dots carry a 6px Ground ring (`box-shadow: 0 0 0 6px #0C0C0B`) so they cut cleanly through the line behind them.

**The Solid Plate Rule.** Anything over video sits on solid Ground (labels, target box) or a solid signal colour (tags, band). No glass, no blur, no scrims, no gradients.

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
  - Song: "40%" steady (chalk); "64% ↑" rising (amber, with up arrow); "80% ↑" full (red); "Off" (dim, struck speaker icon).
  - Lamp: "On" / "Off".
  - Camera: "On · nothing saved" (yellow camera icon); "Off · nothing was saved" (dim, struck icon).
- **Never** a pill, chip or button shape: these are facts, not controls.

### Command block
The one instruction.
- **Text:** Command type, Signal Yellow. It becomes Chalk when something is completed ("Stretch done", "Done", "All done") and Alarm Red on restart ("Get up"). Fixed 252px box; long commands wrap to a second line inside it.
- **Sub:** one sentence of guidance in Chalk 2.
- **Change motion:** the new text enters from 60px below with a fade (380ms, cubic-bezier(.2,.8,.2,1)). The sub does the same from 24px below.
- **Restart band:** 92px Red Band strip across the left column at top 402px. It shows the restart icon (52px) and "BACK IN BED · STARTING OVER" (Extra Condensed 54px, Ink). It slides in from the left (translateX(-101%) to 0, 450ms, cubic-bezier(.2,.8,.2,1)), holds about 2 s and slides out the same way.

### Meter
One bar plus a number under the sub-line, in one of four kinds:

| Kind | Fill | Number | Label |
|---|---|---|---|
| **hold** | Yellow, linear over the hold time | Seconds left ("0.6 s") | "Hold · move 1 of 2" |
| **volume** | Amber, red at full | "80%" | "Louder until you stand" / "Full volume" |
| **countdown** | Amber | "17:53" | "Re-check in" |
| **none** | Space kept, opacity 0 | | |

The track is Panel with a 2px Rule inset; the fill animates by `scaleX` only.

### Routine list
Where you are in the routine. Five rows of 50px, 2px Rule gaps, pinned to the bottom of the left column. Columns: 46px number square, 40×48 mini pose figure, name (28px/750), state word on the right (24px/750).

| State | Number square | Name | State word | Mini figure |
|---|---|---|---|---|
| **Next** | 2px Rule ring, Dim number | Chalk 2 | "Next", Dim | Dim |
| **Now** | Yellow fill, Ink number | Chalk | "Now", yellow | Yellow |
| **Done** | Chalk fill, Ink number | Chalk | Check icon + "Done", Chalk | Chalk 2 |
| **Again** (after restart) | Red fill | Chalk | "Again", red | — |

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
- **Legend:** the phase word, coloured by phase: Ringing amber, Routine yellow, Restart red, Waiting amber, Re-check yellow, Finished chalk.

### Live camera panel and auto-framing
The camera picture, cropped to follow you. The C270 delivers 1280×960 (4:3, the full sensor; 1280×720 is a 16:9 crop that loses floor and ceiling). The math uses the actual video size. The panel shows a scaled, translated crop of it. Frames stay in memory, are drawn to the screen, and are never saved or sent.

**Framing math (run every frame)**
1. Take the pose model's head-to-toe box. Raised arms count.
2. Pad it: 12% of box size above, 6% below, 15% each side (box size = max(width, height)).
3. Choose zoom `z` (screen px per sensor px) so the padded box fits the panel's **safe rect**. Clamp `z` between `max(W/videoWidth, H/videoHeight)` (video always covers the panel) and the 2.5× rule (never crop below 40% of the sensor width).
4. Translate so the padded box centre lands on the safe rect centre. Clamp so the video never leaves the panel edges.

**Safe rects**
- Split camera panel: x 60, y 96, 840×780 (keeps you clear of the label and the target box).
- Ring view: x 380, y 250, 1440×600.
- Thought view: x 1200, y 150, 660×620, framing only head to chest (box bottom at chest height).

**Easing:** move the current crop (zoom and centre) toward the target with `k = 1 − exp(−dt / 450ms)`. Ignore target changes under 4% of the panel (deadzone).

**Edge cases**

| Case | Behaviour |
|---|---|
| Nobody in frame | Hold the last crop 1 s, then ease to the whole room over 1.2 s. Show "Out of frame · waiting" (30px/750 on a Ground plate, centred). |
| Two people | Lock onto the track that left the bed area. Never frame others. If the lock is lost with two people visible, frame both. |
| Too close | Zoom can't show what the sensor can't see. Show an amber "↓ Knees out of frame" tag centred 22px from the bottom. |

**Overlays**, drawn in the same transform as the video:
- **Pose skeleton:** Chalk lines (1.7 units) and joint dots (2.3 units, ground outline).
- **Hold fill:** a yellow copy of the skeleton, revealed from the feet up by a clip that rises linearly with hold progress.
- **Knee joints:** turn yellow when the knees are visible.
- **Target ghost:** the target pose in Chalk at 26% opacity on your body.

**Person tag:** a 42px square tag that follows the top-left of your box, clamped to the safe rect. Chalk with Ink text by default: "You", "Walking", "Up". Amber for "Too close" and "Walking away", red for "In bed" (on restart), yellow for "Holding". Each has a 24px icon.

**Target box:** a Ground plate at the panel's top-right corner holding a 120×140 solid Chalk pose figure and "Target". It fades in and out (300ms) with each prompt.

**Camera off:** video fades to 0 (500ms). A camera-off icon (110px), "Camera off" (36px/750) and "Nothing was saved" (26px) fade in.

**Move-counted stamp:** a 104px yellow square with an Ink check (68px). It enters at scale .55 to 1 with opacity (260ms, cubic-bezier(.2,.9,.3,1.25)) and is visible for 700ms.

### Pose figure system
One jointed rig used for the target box, the mini figures and the ghost.
- **Geometry:** a 120×140 view box. Hip (60,80), torso to (60,44), head dot at (60,26), shoulders at (60,46).
- **Bones:** upper arm 20 units, forearm 19, thigh 26, shin 25.
- **Strokes:** 11 units with round caps; head stroke 21.
- **Poses** are joint angles in degrees. Positive rotates a down-pointing limb toward the screen's left. All poses are mirrored, so your right hand appears on the screen's right. Bones not listed are 0.

| Pose | Upper arm L / R | Forearm L / R | Thigh L / R | Shin L / R | Root / torso |
|---|---|---|---|---|---|
| stand | 12 / −12 | | 6 / −6 | | |
| arms out | 90 / −90 | | 6 / −6 | | |
| hands on hips | 50 / −50 | −70 / 70 | 6 / −6 | | |
| hands on head | 140 / −140 | 65 / −65 | 6 / −6 | | |
| turn left | 38 / 30 | −30 / −24 | 16 / −4 | −14 / 0 | |
| drink | 14 / −60 | 0 / −148 | 7 / −7 | | cup on right hand |
| walk | −22 / 22 | −8 / 10 | 24 / −20 | −4 / 14 | |
| make the bed | 112 / 120 | | 6 / −4 | −10 / 0 | root translate(16,0), torso −68 |
| lie | 4 / −4 | | 3 / −3 | | root translate(0,42) rotate(−90) scale(.85) |

- **Turn right** mirrors turn left.
- **Step back** is stand with root translate(0,14) scale(.78).
- **Prompt commands:** "Arms out", "Hands on hips", "Hands on head", "Turn left", "Turn right", "Step back". There are no hands-up prompts: the camera frames you head to feet with no room above your head.
- **Pose change:** every joint rotates to its new angle over 500ms, cubic-bezier(.22,.8,.24,1).

### Full views: Ring, Up, Thought
The whole stage; the camera fills it.

**Ring** (the instant the alarm fires)
- Live view framed on you in bed.
- Ring time (330px, Chalk).
- "You set this." (84px, Chalk) over "Get up." (170px, yellow).
- Bottom bar: status row and a volume bar rising in amber.
- Skeleton at 55% opacity.

**Up** (you stand): the line swaps to "Up. Good." and the Thought view follows. After the Thought the layer fades out (opacity, 700ms, cubic-bezier(.4,0,.2,1)) while the routine layout fades in from scale .985.

**Thought** (once per morning, right after Up: the first time you are classified standing, wherever you are)
- **Picture:** the layer returns with the video dimmed to 42% and framed head to chest on the right. No skeleton and no tags.
- **Text:** thought time (200px), the quote at the length-based size, then the author line: author (Chalk 800) and "Work, Book · tr. Translator" (Chalk 2), 30px.
- **Progress line:** 960px in timeline style (dashed base, Chalk fill, yellow dot), with "Routine in 0:14" counting down, right-aligned below.
- **Song:** dips to 30% (steady, chalk).
- **Timing:** holds 15 s (progress runs 14 s), then framing guidance only if needed ("Step back" etc. until you are fully in frame), then the routine. There is no "To the desk" step. Lying down during it restarts as usual; it does not show again that session.
- **Not on the morning timeline:** at 60 min scale, 15 s is not a visible span.

### App shell
One app window (Chrome app mode) holds every page; the alarm itself stays a separate full-screen stage. Reference mock: `private/design/mock-settings.html`.

**Size.** The window opens at 1100×800 and can be maximized. Pages live in a 1100×720 frame under the bars. When maximized, the frame is 1240×820, centred, and the extra space is plain Ground. Nothing stretches.

**Title bar** (32px, #070707): a 16px yellow mark, then "NoSnooze".

**Tab bar** (48px, 1px Rule bottom line):
- **Brand:** a 14px yellow square plus "NOSNOOZE" (Extra Condensed 800, 24px), 140px wide.
- **Tabs:** an 18px icon plus a label (Sofia Sans 750, 15px), in this order:
  - Settings (gear)
  - Test tonight (task). Its red badge shows how many checks fail (18px pill, Ink 12px/800).
  - Camera setup (camera)
  - Thoughts (sun)
- **Tab states:** a tab is Chalk 2 and turns Chalk when current. One 3px yellow underline slides to the current tab (translateX + scaleX, 320ms). Hover fills the tab with Panel.
- **Camera status,** at the far right on every page: "Camera off · nothing was saved" (Dim icon) or "Camera on · nothing saved" (yellow icon).

**Routes.** These are hash routes, so reloads and links land on the right page:
- `#/settings` (the default)
- `#/test`
- `#/camera`
- `#/thoughts`

These open other pages:
- Settings: "Details →" opens Test tonight, "Manage →" opens Thoughts, and "Set up" under Devices opens Camera setup.
- Test tonight: "Open Camera setup →" opens Camera setup.
- Leaving Camera setup by a tab keeps the wizard's progress.
- Leaving Settings with unsaved changes keeps them until you come back, unless the settings were saved elsewhere in between; then they are dropped with the toast "Settings changed elsewhere".
- After a page change the focus moves to the new page's heading.

**Page change.** The new page slides in from the side of its tab, translateX(±28px) to 0 with opacity 0 to 1 over 300ms (swap easing). The old page leaves the other way. Reduced motion swaps instantly.

**One primary action per page.** It's the only yellow button on the page:
- Settings: "Save changes", shown only when something changed.
- Test tonight: "Run all".
- Thoughts: "Add", disabled until there's text.
- Camera setup: "Next" or "Done".

Everything else is a ghost button or a text link (icon + 15px/750 Chalk 2, with Panel fill and Chalk text on hover).

### Settings page
Two columns: 420px | 1fr. The only line is the 1px Rule between them; there are no other dividers. Each column has 30px 32px padding, and its groups spread from top to bottom (space-between). A 56px footer sits below.

**Left column: when it rings.**
- **Next alarm:**
  - A label row: a 10px yellow dot (the alarm is on) and "Next alarm" (15px/750, Chalk 2).
  - The time (Extra Condensed 800, 140px).
  - One quiet line under it (17px/700, Chalk 2, with the date in Chalk). It never repeats the time:
    - Usual: "Thu 3 Dec · in 7 h 12 min".
    - Tomorrow only: "Thu 3 Dec · just tomorrow · in 7 h 57 min".
    - Skipped: "Fri 4 Dec · tomorrow skipped · in 1 day 7 h".
    - No day on: a Dim dot, a Dim "Off" in place of the time, and "No alarm set · switch on a day".
- **Tomorrow:**
  - A 13px label above a segmented control: Usual / Skip / Other time, 3 × 72px, 36px tall.
  - The yellow block slides under the choice (280ms).
  - With Other time, a 72×36 time field fades in to its right (250ms, 8px slide).
- **Rehearse a morning:** a text link (play icon) with a "?". It opens the Rehearse menu (see Rehearsal).
  - In the 60 minutes before an alarm, it becomes a yellow "I'm up · do it now" button. That starts the routine at once, with no count.
- **Tonight,** pinned to the bottom of the column: three stops on a 3px dashed Rule-strong line.
  - **Reminder** (left): an editable 60×30 time field. This is the bedtime reminder setting.
  - **Ring** (at 62%): a yellow ring, with its name and time in yellow.
  - **Re-check** (right): Ring + 30 min.
  - Labels sit under each stop: name 13px/750, time Extra Condensed 24px.
  - "7 h 45 min sleep" (13px/650, Dim) sits above the long stretch.
  - The stops are deliberately not to scale, so the three can never collide. A new time swaps the labels in place (360ms swap-in).
  - Skip: Ring and Re-check fade out, and "No ring tomorrow" (amber, 13px/750) appears at the right.

**Right column: everything else.**
- **Every week:** a seven-day strip of equal columns with 10px gaps, and a "?" hint ("Switch a day off and it never rings"). Each column holds:
  - The day (800; tomorrow's day in yellow).
  - A 72×40 time field.
  - A toggle.
  - A 16px note: "Off" in Dim, or tomorrow's one-off in yellow ("07:15 once", "Skipped").
  - Hover fills the column with Panel.
- **Check it works | After you stand:** two equal columns with a 40px gap.
  - Check it works: a 14-cell strip (10px), "11 pass · 3 to fix · today 17:02" (counts in Chalk and red), a ghost "Run the checks" button, and a "Details →" link.
  - After you stand: "30 thoughts" (17px/750) plus "one shows for 15 s" (14px, Chalk 2), the optional name as "Good morning, [your name]" (the Up view greets you by it), and a "Manage →" link.
- **Devices:** three columns (250px | 1fr | 1fr), each with a 13px label and icon. Their menus open upward, since they sit at the bottom of the page.
  - **Camera:** a select showing the camera in use. Its menu lists the connected cameras and tags the one "in use". A "Set up" link sits below.
  - **Lamp:** "No relay connected" with a "?", or, once a serial port is found or set, the port select ("No lamp", then the ports).
  - **Songs:** "5 songs" with "Play 3 s" and "Folder" links.

**Footer** (56px, 1px Rule top line):
- **Clean:** a check and "All saved · 23:18" (Chalk 2).
- **Dirty:** #16140E with a 2px yellow top line. "2 unsaved changes", plus what changed ("Sunday on · tomorrow 07:15", 13px, Chalk 2), a ghost "Discard", and a yellow "Save changes" (min-width 150px, so "Saving…" doesn't shift it).
- **Saving:** a 48×4 Ink bar fills inside the button. Then the clean state returns: the check pops (260ms), and a Chalk toast ("Saved · next alarm Thu 3 Dec, 07:15", 44px, 2.5 s) rises above the footer.
- **While an alarm rings,** the footer becomes the emergency stop: a 2px red top line, the stop icon, "Emergency stop · type", the phrase (Extra Condensed 24px), a field and a ghost "Stop". It isn't shown at any other time, and nothing else on the page moves.

### Test tonight page
Padding 36px 48px, with no dividers.
- **Header:** "Test tonight" (Extra Condensed 800, 46px), with a yellow "Run all" at the right. Below it: "Last run today 17:02 · next alarm Thu 3 Dec, 07:15" (15px/650, Chalk 2).
- **Strip:** 14 cells, 12px tall, 4px gaps. A pass is Chalk, a fail red, a running check yellow, and one still to run is outlined.
- **To fix** (shown first, with its count in red). One row per failure, 20px apart:
  - A 24px red square with an Ink ×.
  - The name (17px/750, Chalk).
  - One sentence (15px, Chalk 2) that states the problem, then the fix.
  - One ghost action: "Retest" or "Open Camera setup →".
- **Pass:** the count, with "Show details" at the right. The passes sit in a three-column grid (check + name, 15px/650, Chalk 2). Show details adds each result line. Checks still to run sit in the same grid with an outlined mark; the ones Run all leaves out (lamp, sleep) carry their own small action.
- **Running:** the row's mark becomes a 3px yellow ring, its line turns yellow ("Playing…"), and its strip cell turns yellow. A pass pops its check (260ms). Checks that talk while they run or wait for an answer (camera, sound, lamp, sleep) get a full row under "Checking", above the fixes; the quick server checks just ring yellow in the grid.
- **Restored:** the page opens on the last run, with each result's line, so the fixes show without running anything.
- **The 14 checks,** in page order. The first nine run on the server:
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
  - Sleep test
- **Fix lines** name the fix for the problem found: a muted device says unmute, a device at 0% says turn it up, a busy camera says close the other app.

### Thoughts page
Padding 36px 48px. One 720px column, left aligned, for a comfortable line length.
- **Header:** "Thoughts" (46px), then one line: "One shows for 15 s the first time you stand. None repeats until all have shown."
- **Add row:**
  - A field ("Add a line you want to wake up to", with a "0 / 220" counter) and "Add" (outlined and disabled until there's text, then yellow).
  - Over 220 characters, the field shows the error state.
- **Groups:** "Yours · 2" and "Built in · 28" (15px/750), with 34px above each.
  - "Hidden 3 · Restore" sits at the right of the Built in label. Restore is 40% opacity when nothing is hidden.
- **Lines:** 17px/650 Chalk, line-height 1.4. Built-in lines carry their source underneath (13px/700, Chalk 2: "Author · Work, Book · tr. Translator").
  - There are no dividers.
  - Hover or focus fills the row with Panel and shows its one action at the right: "Delete" for yours, "Hide" for built-in lines.
- **Hide or delete:** the row slides 28px right and fades (220ms), the rows below glide up (260ms), and the hidden count pops.
- **Long lists** scroll inside the page; the header and add row stay put.

### Rehearsal
A rehearsal runs the real alarm on demand. Nothing is stored or counted.

**Entry.** "Rehearse a morning" opens a menu: 300px wide, Panel with a 1px #3A3934 inset, opening from the link (scaleY .94 to 1 plus a fade, 160ms). It holds:
- "Starts in" and a 10 s / 30 s / 60 s segmented control, which remembers the last choice.
- One sentence: "Lie in bed during the count. Then the real ring and routine, and a re-check after 1 min. Nothing is saved."
- One Dim line: "This window closes while it runs."
- A Chalk "Start" button and a ghost "Cancel".

**Count screen.** Start fades the alarm stage in full screen (400ms), in the Split layout:
- **Status row:** only what's on. The camera always shows ("Camera On · nothing saved"). Song and Lamp appear when they switch on. There are no dividers, just 44px gaps.
- **"Rehearsal" tag:** a retry icon plus Extra Condensed 30px, in a 44px box with a 2px Chalk 2 outline. It sits under the status row, and at the top right of the ring view. It stays to the end.
- **Command and sub:** "Go lie in bed" / "Like you're asleep." Once he's in bed: "Stay there" (Chalk) / "It rings at 0:00."
- **Count block,** at the bottom of the left column where the routine list goes:
  - The label "Starts in", with "Esc ends the rehearsal" at the right (an outlined key).
  - The number (Extra Condensed 800, 230px, Chalk).
  - A 30px amber bar that drains.
- **Camera column:** live and auto-framed. The tag changes from "You" to "Walking" to "In bed · ready".
- **Morning row:** the phase word (amber "Counting", then Ringing, Routine, Waiting, Re-check, Finished) and five stops by name only: Count, Ring, Routine, Done, Re-check.

**Flow.** Esc ends it at any point: the stage fades out, and the app shows a toast, "Rehearsal ended · nothing saved". The app window closes while the alarm screen runs (they share one Chrome profile), so when a rehearsal ends, however it ends, the server opens the app window again on Settings and hands it that toast with its next heartbeat. An early check-in that passes does the same with "Morning done early · re-check at 07:12".
1. The real ring view and routine run unchanged, with the tag.
2. After passing: "Passed" / "Quick re-check in a minute." The camera is off, and the same count block counts down "Re-check in" from 1:00.
3. The re-check behaves as on a real morning.
4. The end: "Rehearsal done" / "Next real alarm Thu 07:15." It shows three result rows (Up from the ring 0:03, Routine passed, Re-check passed), a Chalk "Back to Settings" and a ghost "Rehearse again".

### Camera setup wizard
Reference mock: `private/design/mock-camera-setup.html`. The camera is on for the whole wizard, and only the shapes are saved, never a picture.

**Step bar** (64px, 1px Rule bottom line):
- **Back cell** (64px): an arrow plus "Back" ("Settings" on step 1), with a 1px Rule right edge.
- **Five equal steps:** a 28px number circle and a name (15px/750). Fine-tune carries a 12px "optional".
  - To do: a 2px #5A574F ring, name in Dim.
  - Now: a yellow circle with Ink text, name in Chalk.
  - Done: a Chalk circle with an Ink check.
  - A 4px bar along the bottom of each step fills yellow while it's current and turns Chalk when done.

**Body:** a 392px left panel, then the picture.
- **Left panel** (padding 26px 28px):
  - The instruction (Extra Condensed 46px, yellow; two lines reserved).
  - One sub sentence (17px, Chalk 2).
  - Rows: a 24px mark, a name (16px/750) and a state line (14px/650). 8px apart, with no dividers. The selected row fills #16140E.
  - The actions, pinned to the bottom, with one primary.
- **Picture** (707×398): the live view, mirrored, with "Live · mirrored" on a Ground plate. Under it, one sentence of explanation (16px/650, Chalk 2, padding 22px 28px).

**Steps:**
1. **Check:**
   - Camera, Picture and Light each tick as their check passes; Light shows a % bar.
   - Next turns on when all three pass.
   - Failure states: "No camera" and "Too dark".
2. **Step out:**
   - "Walk out and back" runs on a 10 s count, then the local model maps the bed and doors as outlines.
   - "Still see you · step out" appears as a banner if he's in view.
   - If the AI fails, he gets "Try again" or "Add doors by hand".
3. **Name doors:**
   - Picking the washroom door is required: until then the line reads "Pick the washroom door to continue".
   - Other doors are Balcony, Other, or a typed name (up to 20 characters, with an "n / 20" counter). Tags on the picture update as he types.
4. **Fine-tune** (optional): the polygon editor, below.
5. **You in the room:** three tasks, each of which can be skipped.
   - Lie in bed for 5 s, with the hips inside the bed outline, shown by a "Lying 2.9 s" bar.
   - Stand up for 5 s, anywhere outside the bed, with knees in view.
   - Walk out of the washroom door and back.
   - There's no spot area. Mornings keep the 3-minute washroom rule.

**Summary:** what was saved (camera · light, 1 bed · 2 doors, door names, points, 3 of 3 tasks), then "Close".

**Polygon editor:**
- **Areas:** polygons in sensor coordinates (1280×720), with any number of points (3 or more), drawn with 2px non-scaling strokes.
  - Bed: Chalk 2. Doors: Chalk. Tags sit on solid plates.
  - The selected area is yellow, with a 10px square handle at each point (Ground fill, 2px yellow).
- **Point editing:**
  - Drag a point to move it.
  - Click an edge to add a point; a yellow + follows the pointer on the edge.
  - Del or right-click removes a point, and a toast offers "Point removed · Undo".
- **Tools,** on one row: "+ Bed area", "+ Door", "Undo", "Delete" (small ghost buttons).
- **Invalid shape:** when edges cross, the outline and its tag turn red ("Bed · edges cross"). The status reads "Edges cross · move a point back, or Undo" (red), and Done is disabled until it's fixed.
- **Hint line** at the bottom: "Drag a point · Click an edge to add a point · Del or right-click removes a point".

### Motion summary
All motion is transform or opacity, except per-frame text updates. Everything reacts to a state change.

| What | Duration and easing | Explains |
|---|---|---|
| Pose morph | 500ms cubic-bezier(.22,.8,.24,1) | You changed position |
| Hold fill (bar + skeleton) | Linear, the hold time | How long is left |
| Command and sub swap | 380ms cubic-bezier(.2,.8,.2,1), translateY + opacity | New instruction |
| Move-counted stamp | 260ms overshoot, held 700ms | Move counted |
| Routine state colours | 300ms | Step done or now |
| Restart band | 450ms in and out, cubic-bezier(.2,.8,.2,1) | Lay back down; routine reset |
| Full view to routine | 700ms cubic-bezier(.4,0,.2,1), opacity + scale .985 | You're up / thought over |
| Camera framing | Exponential follow, τ 450ms, 4% deadzone | Following you |
| Camera on/off | 500ms opacity | Camera opened or closed |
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

**Reduced motion** (`prefers-reduced-motion: reduce`): all transitions and animations go to 0. Framing snaps to target. Hold fills step in thirds. Sweeps stop. States still change.

## Do's and Don'ts

### Do:
- **Do** keep one instruction on screen at a time, as an imperative of 4 words or fewer ("Step back", "Hands on hips", "Arms out"), uppercase via CSS, with no punctuation.
- **Do** write sub-lines as one short sentence, second person, ending with a period ("I need to see your knees.", "Cup or bottle to your mouth.").
- **Do** pair every number with a unit or format: "80%", "0.6 s", "1:48", 24-hour times ("06:30").
- **Do** write status as name + state ("Song 80%", "Lamp On", "Camera On · nothing saved") and keep "nothing saved" next to every camera-on state.
- **Do** write errors as problem then fix: "Laptop speakers: Bluetooth speakers not connected" / "Turn the speakers on and wait for the chime, then retest."
- **Do** quote thoughts verbatim with attribution "Author · Work, Book · tr. Translator". Mark the user's own lines "Yours".
- **Do** keep fixed boxes for anything that changes (command 2 lines, sub 1 line, meter reserved, tabular counters).
- **Do** frame you head to toe, and widen to the whole room when nobody is there.

### Don't:
- **Don't** use glows, neon, gradients, glass, blur or shadows for depth. Surfaces are solid.
- **Don't** use emoji, sparkles, exclamation marks or praise beyond "Good."
- **Don't** put status in pills or chips; they read as buttons.
- **Don't** use yellow for anything except "do this now", or red for anything except restart, fail and full volume.
- **Don't** put text directly on video except the full views' time and lines. Everything else sits on a solid Ground plate.
- **Don't** add a dismiss, snooze or close control to the alarm. The only exit is the routine, or the emergency stop, which appears in the Settings footer only while it rings. A rehearsal is the one exception: Esc ends it.
- **Don't** show or store any frame outside the live crop. No screenshots, thumbnails, history or "recording" dots.
- **Don't** put small tracked uppercase labels above headings, or use stock icon fonts.
- **Don't** invent quote attributions, or show a line longer than 220 characters.
