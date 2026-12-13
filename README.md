<p align="center"><img src="src/assets/icon.png" width="96" alt=""></p>
<h1 align="center">Rewinder</h1>
<p align="center">Instant replay for your games, and a video compressor. For Windows.</p>

Rewinder keeps the last moments of your screen in a rolling buffer. Press your keybind and the last
15 seconds, 30 seconds or a few minutes are saved as a clip, with nothing interrupting the game.
Everything runs on your PC: nothing is uploaded.

## Features

- **Replay buffer**: save the last 15 s to 5 min with one keybind, even while Rewinder is in the background.
- **Game detection**: starts recording by itself when a game opens and stops when it closes.
- **Separate sounds**: game, apps and microphone are kept apart, so you can adjust or mute each one later.
- **Clip gallery**: search, filter by game, favourites, hover-to-preview, rename, copy a clip to the clipboard.
- **Clip editor**: trim and set the volume of each sound, then save a new clip.
- **Compressor**: shrink any video to a size limit (8 MB, 25 MB, …) so it fits a chat app.
- **In-game card** when a clip is saved, an optional REC badge, and a small always-on-top mini window.
- **Marked moments**: a second keybind marks "that was good" while you play; save any mark from Home within a few minutes.
- **Session recap**: when a game closes, see how long you played and every clip from that session (keep, edit or delete).
- **Share to Discord**: shrinks a clip under Discord's upload limit if needed and copies it, ready to paste.
- **Montage**: pick clips in the gallery and join them into one video, with straight cuts or quick fades.
- **Storage manager**: space used per game, automatic clean-up of old clips (favourites are kept) and a low-disk warning.
- **Desktop widget**: a small always-on-top bar with buffer state, Save and Mark.
- **GIF export** in the compressor, an in-game play timer, and settings search.
- **Themes**: Light, Dark, Midnight, Ember, Moss, Violet, OLED black and Sand, plus automatic updates from this page.

## Stream Deck

Rewinder comes with a Stream Deck plugin. In Rewinder open **Settings → Stream Deck** and click
**Install the Stream Deck plugin** (or double-click `Rewinder.streamDeckPlugin` from the release page).

Keys: **Save Clip** (pick any length per key), **Replay Buffer** (shows how much is ready), **Microphone**,
**Clip Length** (a key, or a dial on Stream Deck +), **Favourite / Copy / Edit Last Clip** and **Open Rewinder**.
The plugin talks to Rewinder on your PC only (`127.0.0.1`) using a private key stored in
`%LOCALAPPDATA%\Rewinder\streamdeck.json`. You can switch it off in the same settings page.

## Download

1. Go to [Releases](https://github.com/MrNotFine/Rewinder/releases/latest) and download **Rewinder-win64.zip**.
2. Extract the whole folder anywhere (for example `Documents\Rewinder`) and run **Rewinder.exe**.
3. Rewinder is not code-signed, so Windows SmartScreen may warn you the first time: click **More info → Run anyway**.

Rewinder checks this page for a new version each time it starts and installs it with one click.
Settings and clips from ClipFit (the old name) are moved over automatically.

## Building from source

Requires Node.js 18 or newer.

```
npm install
npm start            # run from source
npm run plugin       # rebuild the Stream Deck plugin (src/streamdeck/Rewinder.streamDeckPlugin)
npm run package      # Windows build in dist/ (put ffmpeg.exe in bin/ first, see bin/README.md)
```

See [RELEASING.md](RELEASING.md) for how to publish a new version.

## License

Rewinder is free software under the [GNU General Public License v3.0 or later](LICENSE).
Release builds include an unmodified static build of [FFmpeg](https://ffmpeg.org) (GPL), see `bin/README.md`,
and `ApplicationLoopback.exe` for per-app audio (see `src/vendor`).
