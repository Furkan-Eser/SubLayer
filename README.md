# SubLayer

Your own subtitles and a click-to-translate vocabulary notebook for any website with an HTML5 `<video>` element, including embedded iframe players. Manifest V3, vanilla JavaScript, no build step, no backend.

## Features
- Load `.srt` / `.vtt` subtitles per tab, with an optional second track
- Draggable, customizable dark overlay that works in fullscreen
- Offset sync from a hover bar or the keyboard
- Pause on hover, without resuming a video you paused yourself
- Click a word for a Turkish translation; save it only when you choose to
- Searchable, paginated vocabulary notebook with CSV, Anki and JSON backup export
- Turkish UI by default; English strings included (`utils/i18n.js`)

## Install
1. Clone or download this repository.
2. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the project folder.
4. Reload any tabs that were already open.

Requires Chrome 116 or newer. For `file://` videos, enable "Allow access to file URLs" in the extension details.

## Shortcuts
| Key | Action |
| --- | --- |
| `Z` / `Shift+Z` | Offset -0.5s / -0.1s (subtitles appear later) |
| `X` / `Shift+X` | Offset +0.5s / +0.1s (subtitles appear earlier) |
| `C` | Reset offset |
| `V` | Show or hide subtitles |
| `Esc` | Close the dictionary popover |

## Architecture
| Path | Role |
| --- | --- |
| `background/` | Translation proxy, single writer for words, per-tab state, frame arbitration |
| `content/` | Video detection and Shadow DOM overlay |
| `services/storage.js` | `chrome.storage.local` wrapper, one key per word |
| `services/translator.js` | Swappable translation adapter with cache and timeout |
| `utils/` | SRT/VTT parser with indexed lookup, UI strings |

Scripts are classic files sharing the `globalThis.SubLayer` namespace: ordered in the manifest for content scripts, `<script>` tags in pages and `importScripts` in the service worker.

Subtitles live in `chrome.storage.session`, bound to the tab and site. They are dropped when the tab closes or when you open another site.

## Privacy
Clicked words are sent to `translate.googleapis.com`. This is an unofficial, keyless endpoint that may be rate limited or change without notice. Subtitle files and your vocabulary stay in your browser. Uninstalling the extension deletes them, so export a backup first.

## Limitations
- DRM players or sites that replace the video element frequently may behave differently.
- The overlay is positioned within the frame that contains the video.
- When a bare `<video>` is fullscreened with native controls, hover and word clicks work but dragging does not.
- Closed shadow roots cannot be searched for videos.

## Tests
`node tests/run.js`

## Roadmap
- Automatic subtitle search (for example the OpenSubtitles API)
- Context-aware AI sentence and idiom translation through `translator.js`
- Optional cloud sync (`chrome.storage.sync` or a backend)
- AnkiConnect direct sync
- In-app EN/TR toggle
- Chrome Web Store freemium packaging (free saved-word tier and a Pro tier)

## License
MIT
