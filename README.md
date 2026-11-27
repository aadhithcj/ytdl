# SIDECAR

A Chrome extension that turns the YouTube video you are already watching into a local **MP3** or **MP4** file.

SIDECAR is a Manifest V3 popup plus a small Node.js companion registered as a Chrome native-messaging host. The companion uses `yt-dlp` and `ffmpeg`, runs only while a job is active, and never exposes a localhost server. By default output lands in:

```
%USERPROFILE%\Downloads\SIDECAR
```

You can change the destination folder from the popup; the choice is saved locally.

## What it does

- Reads the active YouTube tab automatically. No URL pasting.
- Shows live title, channel, duration, and thumbnail.
- **MP3** at 128 / 192 / 256 / 320 kbps.
- **MP4** at the resolutions the video actually offers (up to 2160p), with audio merged.
- Runs the download in a detached worker, so closing the popup does not cancel the job.
- Reports real progress, completion, cancellation, and errors in the popup.

## Requirements

- Windows 10/11.
- Google Chrome 116 or newer.
- [Node.js](https://nodejs.org) 18 or newer (the companion is a Node script).
- Internet access on first setup to download `yt-dlp` and `ffmpeg`.

## Install

### 1. Register the local companion

From the project folder:

```powershell
powershell -ExecutionPolicy Bypass -File .\native\install.ps1
```

The script:

- downloads `yt-dlp.exe`, `ffmpeg.exe`, and `ffprobe.exe` into `native\bin` if missing;
- writes the native host manifest to `%LOCALAPPDATA%\SIDECAR\com.sidecar.ytdl.json`;
- registers `com.sidecar.ytdl` under `HKCU:\Software\Google\Chrome\NativeMessagingHosts`.

No server is started and no background process is left running.

### 2. Load the extension

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Choose **Load unpacked** and select the `extension` folder.
4. Pin SIDECAR to the toolbar.

The extension ID is fixed by the `key` field in `manifest.json`, so the ID stays `olgigcmhlgapmmabanacjhmlfimahpen` on every machine.

### 3. Use it

1. Open a YouTube watch page.
2. Click the SIDECAR toolbar icon.
3. Pick **MP3** or **MP4** and a quality.
4. Press **DOWNLOAD**.
5. Use **OPEN FOLDER** when the job completes.

## How it works

```
popup/popup.js
      │  chrome.runtime messages
      ▼
background.js  ──connectNative──▶  com.sidecar.ytdl (host.cmd → host.js)
                                          │
                                          ├─ yt-dlp metadata / extraction
                                          ├─ detached worker.js
                                          └─ status files in %LOCALAPPDATA%\SIDECAR\tasks
```

- **`extension/background.js`** owns the native port, request IDs, timeouts, tab detection, and polling.
- **`native/host.js`** speaks Chrome's 4-byte length-prefixed JSON protocol, resolves tools, fetches metadata, and spawns one detached worker per download.
- **`native/worker.js`** runs `yt-dlp`, parses progress, writes status JSON, and handles cancellation.
- The popup polls task status, so the UI can close and reopen mid-download without losing the job.

## Project layout

```
extension/
  manifest.json          MV3 manifest, fixed key, permissions
  background.js          service worker, native bridge, tab detection
  popup/                 popup HTML, CSS, JS and all UI states
  assets/                icons, Archivo woff2, thumbnail fallback
native/
  host.js                native-messaging host
  worker.js              detached download worker
  host.cmd               launcher written by install.ps1
  install.ps1            one-time setup
  uninstall.ps1          registry and manifest cleanup
  bin/                   yt-dlp.exe, ffmpeg.exe, ffprobe.exe (downloaded)
scripts/
  preview-server.js      static preview server for UI work
  make-icons.js          regenerates the PNG toolbar icons
.impeccable/             design direction, review screenshots, test scripts
PRODUCT.md               product truth and constraints
DESIGN.md                visual system and design rationale
```

## Development

Preview the popup in a normal browser tab:

```powershell
node scripts\preview-server.js
# http://localhost:4173/extension/popup/popup.html?preview=ready
```

Preview states: `ready`, `mp4`, `progress`, `saved`, `setup`, `error`, `novideo`.

Regenerate icons:

```powershell
node scripts\make-icons.js
```

### Testing the native host directly

```powershell
node .impeccable\host-test.js
```

The test scripts in `.impeccable/` speak the native protocol without Chrome.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| **COMPANION NOT FOUND** | Re-run `native\install.ps1`, then reload the extension. |
| **TOOLS MISSING** | Delete `native\bin` and re-run `install.ps1` (without `-SkipTools`). |
| Download fails immediately | Update `yt-dlp.exe`; YouTube changes break old extractors. |
| MP4 has no audio | Confirm `ffmpeg.exe` and `ffprobe.exe` exist in `native\bin`. |
| Extension loads with a different ID | Do not edit the `key` field in `manifest.json`. |
| `--load-extension` does nothing | Chrome 137+ ignores it in branded builds; load unpacked through `chrome://extensions`, or test with Chrome for Testing. |

Logs from the companion go to stderr. When Chrome starts the host, stderr is not visible; run `node native\host.js` manually and send a framed message if you need to debug.

## Uninstall

```powershell
powershell -ExecutionPolicy Bypass -File .\native\uninstall.ps1
# also delete downloaded binaries:
powershell -ExecutionPolicy Bypass -File .\native\uninstall.ps1 -RemoveTools
```

Then remove the extension from `chrome://extensions`.

## Legal

SIDECAR is for personal, permitted downloads. You are responsible for complying with YouTube's Terms of Service and with the rights of the content you download. Do not use it to redistribute material you do not own.
