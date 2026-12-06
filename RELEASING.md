# Publishing a new version

Rewinder looks at the **latest release** of `MrNotFine/Rewinder` when it starts. If the release's version is
higher than the one installed, it offers to install it.

1. Change `"version"` in `package.json` (for example `2.0.1`).
2. On Windows, with `bin/ffmpeg.exe` in place, run `npm run package`. This makes, in `dist/`:
   - `Rewinder-win64.zip` – the full app, for new users
   - `Rewinder-update.zip` and `Rewinder-update.zip.sha256` – what the app downloads to update itself
   - `src/streamdeck/Rewinder.streamDeckPlugin` – the Stream Deck plugin (attach it too, for people who want to install it by hand)
3. On GitHub: **Releases → Draft a new release**
   - Tag: `v2.0.1` (a `v` followed by the same version as `package.json`)
   - Title: `Rewinder 2.0.1`, and a few lines about what changed
   - Attach all three files from step 2, then **Publish release**.

That's it: running copies of Rewinder see the new version the next time they start
(or right away with **Settings → General → Check for updates**).

Notes
- The update file must be named `Rewinder-update…zip` and contain `src/` and `package.json` at the top level.
- If the `.sha256` file is attached, Rewinder refuses a download that doesn't match it.
- Draft and pre-release releases are ignored; only the latest published release counts.
