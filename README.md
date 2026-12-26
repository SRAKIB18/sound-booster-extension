# Sound Booster

A Chrome Manifest V3 extension for boosting and shaping audio in the current tab.

The supplied light and dark logos are used in the popup, with the waveform mark used as the extension icon.

## Install locally

1. Open `chrome://extensions` in Chrome and turn on **Developer mode**.
2. Choose **Load unpacked** and select this folder.
3. Open a page with audio, choose the Sound Booster toolbar button, then press **Enable booster**.

## Features

- Tab audio gain from 100% to 600%, mute, reset, and a peak limiter.
- Five-band EQ, bass and treble controls, stereo width, and mono output.
- Dynamic compression and Movie, Music, Voice, Gaming, Headphone, and Podcast presets.
- One saved custom preset, live audio meter, dark and light themes, and settings saved per website. If the booster was enabled for a site, opening the popup on that site resumes it.
- Shortcuts: `Alt+Shift+B` toggles the booster; `Alt+Shift+Up` and `Alt+Shift+Down` change gain. Chrome lets you change these in `chrome://extensions/shortcuts`.

Audio is captured and processed in an extension offscreen document so it keeps working after the popup closes. Chrome blocks extensions from capturing protected pages and some browser-internal pages.
