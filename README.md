# NoSnooze

A Windows alarm that does not let you snooze. At wake time your laptop plays a song, loudly. It stops only when the desk camera sees you standing up and doing a short, randomized morning routine.

## How it works

- A small local Node server (127.0.0.1:4748) plays the alarm in a full-screen Chrome window; Windows Task Scheduler wakes the laptop and starts it.
- There is no dismiss button. Closing the window does not stop the alarm.
- The camera checks your pose in the browser. You stand, hold a few stretch prompts, drink water, make the bed and go to the washroom, in a random order each day.
- Lying back down restarts the routine and brings the volume back up.
- A short re-check rings 30 minutes after you finish, to make sure you stayed up.
- Privacy: everything runs on your laptop. The camera is on only while the alarm runs, frames stay in memory, nothing is saved or uploaded.

## Requirements

- Windows 11, Node 26+, Google Chrome, a webcam
- Optional: [Ollama](https://ollama.com) with `qwen2.5vl:3b` for the bed check and finding the door
- Optional: a USB relay to switch a lamp on

## Install and first run

1. `git clone` this repository and `npm ci`.
2. `npm run vendor` downloads the pose model and library into `public/vendor`.
3. `windows\build.cmd` compiles the launcher and helper with the compiler that ships with Windows.
4. Run `windows\setup.ps1` once from an elevated PowerShell. It prints each change before making it: no password on wake, wake timers on, lid action off, and shortcuts.
5. Put your songs (mp3, m4a, ogg or wav) in `data\songs`.
6. Open NoSnooze from the shortcut, set your times in Settings, then run Test tonight and Camera setup.

## Development

`npm run check` runs the tests (`node --test`) and knip.

- `server/`: HTTP API, alarm state, scheduling, Windows integration
- `public/`: the alarm page and the app window (`app.html`: Settings, Test tonight, Camera setup and Thoughts, one module each in `public/js/pages/`); `public/js/logic/` holds the pure routine, pose and schedule logic
- `windows/`: launcher, helper, scheduled-task templates, setup script
- `content/`: starter library of daily thoughts
- `tools/`: vendoring and vision benchmarks
- `test/`: unit and route tests
- `data/`: your settings, songs and Chrome profiles (not in git)
