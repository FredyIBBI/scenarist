# Icons (placeholder — generate before bundling)

`tauri.conf.json` lists the standard Tauri bundle icons, but no icon
files are committed in this scaffold yet, so `cargo tauri build` will
stop until they exist. Generate the whole set from one square source
image (1024×1024 PNG recommended; the desktop app's `../app/icon.png`
which is Fredy's first logo image converted/resized only, works as input):

```sh
cd desktop
cargo tauri icon app/icon.png
```

That writes `32x32.png`, `128x128.png`, `128x128@2x.png`, `icon.icns`
(macOS), `icon.ico` (Windows) and the mobile sizes into this folder.
