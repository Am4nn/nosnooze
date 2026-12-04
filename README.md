# NoSnooze

A Windows alarm that does not let you snooze. At wake time your laptop plays a song, loudly. It stops only when the desk camera sees you standing up and doing a short, randomized morning routine.

## How it works

- A small local Node server (127.0.0.1:4748) plays the alarm in a full-screen Chrome window; Windows Task Scheduler wakes the laptop and starts it.
- There is no dismiss button. Closing the window does not stop the alarm.
- The camera checks your pose in the browser. You stand, drink water, make the bed and go to the washroom, in a random order each day.
- Lying back down restarts the routine and brings the volume back up.
- A short re-check rings 30 minutes after you finish, to make sure you stayed up.
- Privacy: everything runs on your laptop. The camera is on only while the alarm runs, and nothing is uploaded. While the recording switch in Settings is on (the default), each alarm's camera is saved small (640 wide, 15 fps) with its pose numbers in `data\recordings`, to improve the tracking; they are kept 14 days, stop while the disk has under 2 GB free or they take 3 GB, and "Delete all" there removes them at once, ending any recording under way. The only other pictures saved are the morning selfies, if you turn them on: one a morning, in `data\selfies`, kept until you delete them.
- Logs: `data\logs`, kept 14 days, no pictures or names.

## Requirements

- Windows 11, Node 26+, Google Chrome, a webcam
- Optional: [Ollama](https://ollama.com) with `qwen2.5vl:3b` for the bed check and finding the door
- Optional: a USB relay to switch a lamp on
- Optional: better person detection (YOLO11, AGPL-3.0, separate repo) · download it in Camera setup

## Install and first run

1. `git clone` this repository and `npm ci`.
2. `npm run vendor` downloads the pose models and libraries into `public/vendor`.
3. `windows\build.cmd` compiles the launcher and helper with the compiler that ships with Windows.
4. Run `windows\setup.ps1` once from an elevated PowerShell. It prints each change before making it: no password on wake, wake timers on, lid action off, USB devices kept powered (so the camera never drops off), and shortcuts.
5. Put your songs (mp3, m4a, ogg or wav) in `data\songs`.
6. Open NoSnooze from the shortcut, set your times in Settings, then run Test tonight and Camera setup.

## Better person detection (optional)

The built-in pose model sometimes sees a person in an empty chair or a rumpled bed. [YOLO11n-pose](https://docs.ultralytics.com/tasks/pose/) by Ultralytics rarely does. It is licensed AGPL-3.0, so it is not part of this repository: it is published on its own in [Am4nn/nosnooze-models](https://github.com/Am4nn/nosnooze-models).

In Camera setup, step 1, press Download next to Person detection. The file (about 12 MB) is checked against a pinned hash and saved to `data\models`; any other file is refused. Without it, NoSnooze uses the built-in model.

YOLO11 misses someone lying down, so with it the built-in model still watches the bed.

## Development

`npm run check` runs the tests (`node --test`) and knip.

- `server/`: HTTP API, alarm state, scheduling, Windows integration
- `public/`: the alarm page and the app window (`app.html`: Settings, Test tonight, Camera setup and Thoughts, one module each in `public/js/pages/`); `public/js/logic/` holds the pure routine, pose and schedule logic
- `windows/`: launcher, helper, scheduled-task templates, setup script
- `content/`: starter library of daily thoughts
- `tools/`: vendoring, vision benchmarks, and `score-camera.js`, which replays camera recordings and scores how steady the tracking is
- `test/`: unit and route tests
- `data/`: your settings, songs, selfies, camera recordings, the voice guide's recordings (`voice/<line>.mp3`; without one, a Windows voice reads that line) and Chrome profiles (not in git)
