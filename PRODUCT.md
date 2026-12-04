# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

People who snooze. They stack phone alarms, scroll in bed when they do wake, and go back to sleep. At alarm time they are half-asleep and groggy, in a dark room, 2 to 3 m from a laptop on a desk. They use Settings and "Test tonight" in the evening before bed, also in a dim room.

## Product Purpose

Make the laptop on the desk the alarm. At wake time it plays a song loudly and can switch on a lamp. The song stops only when the desk camera sees you standing at the desk and doing a randomized morning routine. Success: you are up on the first alarm, do the routine, and are still up 30 minutes later, most mornings.

## Positioning

The alarm cannot be dismissed from bed. It is ended by your body at the desk (standing, drinking water, a made bed, a washroom trip), judged by local AI on the laptop, never by a button alone.

## Operating Context

- Windows 11 laptop, lid open, plugged in, on the desk overnight; its screen may be off. A webcam on the desk that can see the bed. Speakers. Optional lamp on a USB relay (COM port).
- Alarm page: full-screen Chrome in its own profile, viewed from 2 to 3 m. Possibly 1280x720.
- Settings: standalone Chrome app window (no tabs or address bar), about 1100x800.
- Evening Windows notification (default 23:30) reminds you to leave the laptop on, lid open, plugged in.

## Capabilities and Constraints

- Routine tasks, random order daily: drink water (cup or bottle to mouth), make the bed (local vision model checks a frame held in memory), washroom trip (out of the room at least 3 min, then back standing).
- A task counts only while you are standing at the desk (hips and knees visible, torso upright). Lying down again restarts the routine and brings the song back to full volume. A task the camera or the vision model cannot judge (no cup seen for 2 minutes, a bed check that cannot run or keeps saying no, 10 minutes in view without passing) is let go and noted, so no task can trap you.
- 30 minutes after finishing, a short re-check looks from a window: once the camera sees you up (standing, or the bed empty), one click on "I'm up" passes it. Back in bed, or no click in 2 minutes, it rings full screen until you are seen up and click. It gives up after 10 minutes. The morning alarm itself never stops on its own.
- Camera failure or covered camera switches to a fallback: type a long random phrase at the keyboard. The song keeps playing until done.
- No dismiss button. Closing the tab does not stop the alarm. Emergency stop lives in Settings and needs a typed phrase, slow on purpose.
- Settings: weekday times with off toggles, a "Tomorrow" override (time / skip / normal), next alarm shown big, evening reminder time, optional name, camera name, lamp COM port, emergency stop, link to Test tonight.
- Test tonight: next alarm, wake task, wake timers, sign-in after sleep off, songs present, volume/device, vision model, room map, camera permission, camera sees you, sound test, lamp test, screen comes back, sleep test; each pass/fail with a one-line fix.
- Server binds 127.0.0.1:4748. Strict CSP `default-src 'self'`: no CDN fonts, images, or scripts. Fonts must be self-hosted.
- While it rings: the screen is turned on and kept on, and the volume is set to 100% (the song itself rises from 40%); the laptop's own volume comes back when it stops.

## Brand Commitments

- Name: "NoSnooze".
- Full dark mode only. No bright whites at night.
- Calm, not glowy: no neon glow, glassmorphism, purple-blue AI gradients, sparkles, or emoji.
- Little text; icons and "?" hints instead of paragraphs. No layout shifts or stray scrollbars. Every state designed (empty, error, loading, success).

## Product Principles

1. Unbeatable from bed: nothing on screen can end the alarm except the routine done standing.
2. Never silently fail: every failure path ends in a louder or fallback task, never silence.
3. Private by construction: local AI only, nothing uploaded, recordings for tuning kept on the laptop for 14 days and only while that switch is on, camera on only during the alarm, and that state always visible.
4. Readable half-asleep: one instruction at a time, legible from across a dark room.
5. Zero nightly effort: the default needs no action; overrides are quick.

## Accessibility & Inclusion

Alarm screen must be readable at 2 to 3 m by a groggy viewer in a dark room. Body text at least 4.5:1 contrast. Hearing safety: the song starts at 40% of full volume and rises over a minute.
