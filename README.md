# Auralis

**See the sound.** Auralis is an installable, browser-based live pitch visualizer. It draws pitch as a scrolling trace: the newest point sits near the right edge, older samples drift left, and the trace fades with time. The leading point and trace glow respond to input level.

## Features

- Live microphone pitch tracking using a windowed YIN detector.
- Pitch mapped vertically; recent history mapped horizontally.
- Median-based temporal stabilization with confirmation of large note changes.
- Volume-responsive trace brightness and leading-dot glow.
- Adjustable history duration (1–20 seconds), pitch range, smoothing, and input threshold.
- Freeze/resume, clear history, responsive layout, and PWA install support.
- Audio is processed locally in the browser; no audio is uploaded.

## Run locally

Microphone access requires a secure context. Use GitHub Pages (HTTPS) or a local development server:

```sh
python -m http.server 8000
```

Then open http://localhost:8000.

## Detection notes

The detector analyzes a full 8192-sample window after four-to-one decimation. It removes DC, tapers the analysis window, uses YIN cumulative-mean normalization, and applies a confidence gate. The sensitivity control sets the input RMS floor; smoothing changes the temporal median and note-change hysteresis. Unreliable frames create gaps in the trace while the marker remains at the last reliable pitch.

## Deployment

GitHub Pages deploys on pushes and manual dispatch. A five-minute scheduled check is also enabled as a fallback for commits created through integrations that do not emit push events; it deploys only when the main-branch commit differs from the last successful deployment.

## Project

- Repository: https://github.com/mamefan1945/auralis
- App: Auralis — See the Sound
