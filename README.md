# Auralis

**See the sound.** Auralis is an installable, browser-based live pitch visualizer. It draws pitch as a scrolling trace: the newest point sits near the right edge, older samples drift left, and the trace fades with time. The leading point and trace glow respond to input level.

## Features

- Live microphone pitch tracking using Web Audio API autocorrelation.
- Pitch mapped vertically; recent history mapped horizontally.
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

## Notes

This first foundation uses a lightweight autocorrelation detector. Accuracy depends on the source, microphone, and room; noisy or polyphonic signals can produce unstable readings. Microphone capture and pitch analysis are kept separate from canvas rendering, so visual settings do not restart microphone capture.

## Project

- Repository: https://github.com/mamefan1945/auralis
- App: Auralis — See the Sound
