# PointAndRead

A read-aloud extension for Microsoft Edge and Google Chrome.

Reads the page aloud, line by line, and marks the line on the page in yellow. It is controlled from a small popup
under the toolbar icon. The reading goes on when the popup closes.

Speech: `chrome.tts`, the voices of your browser and system. Edge has the "Natural" voices (listed first); Chrome does not.
The extension has no server of its own, but online voices send the text to the voice provider (Microsoft or Google).

## Screenshots

The line that is read now is marked in yellow, and the popup controls the reading.

![Reading a page](screenshots/reading.png)

"Click to start": a blue box shows where the reading will start.

![Click to start](screenshots/click.png)

Find a voice by typing.

<img src="screenshots/voices.png" alt="Voice picker" width="420">

## What it reads

- On a Claude artifact page: the artifact itself (it is in a frame from `claudeusercontent.com`).
- On a Jira issue: the summary, the description and the comments.
- Else the main text of the page (`article`, `main`, or the whole body).
- If you selected text, it starts at the selection and goes on to the end.
- "Click to start": it starts at the place you click.

## Voice

Click the voice in the popup: the voices are grouped by language. Type to fuzzy find: every word must match the name,
language, country or code, as one piece or as close letters (`en nat`, `aria`, `chnse`). ↑ ↓ move, Enter picks, Esc
clears. A new voice says a short hello (or, while reading, goes on in the new voice).

## Keys (work in any browser window)

| Key | Does |
| --- | --- |
| Ctrl+G | Then click on the page: read from the place you click. While you move the mouse, the line it will start from has a blue dashed box, and the note at the top shows its first words. Esc cancels. The click does not open links. |
| Ctrl+E | Next line |
| Ctrl+Shift+G | Open the popup |
| Ctrl+B | Pause / resume |
| (none) | Previous line, read the page, stop: set a key at `chrome://extensions/shortcuts` |

The browser gives a key only if nothing else has it. See and change the keys at `chrome://extensions/shortcuts`
(or "change keys" in the popup).

Right-click -> **Read aloud from here** also works.

## Install (developer mode)

1. Download this repository (or clone it).
2. Open `edge://extensions` or `chrome://extensions`.
3. Turn on **Developer mode**.
4. **Load unpacked** -> pick the folder.

After you change the code, press **Reload** on the extension card.

## Install and upgrade (Linux, macOS)

The same command does both. It puts the latest release in `~/.local/share/pointandread` (needs `wget` and `unzip`):

```sh
wget -qO- https://raw.githubusercontent.com/elyoni/PointAndRead/master/install.sh | bash
```

The first time, load that folder with **Load unpacked**. After an upgrade, press **Reload** on the extension card.

## Make a release

Raise `version` in `manifest.json`, commit and push to `master`. GitHub Actions builds the zip and publishes the release.
A push with the same version does not make a new release.

## Files

- `manifest.json`: Manifest V3.
- `background.js`: the reading engine (speech, state, keys, menu).
- `page.js`: runs in the web page: cuts the text into lines, marks the line, waits for the click.
- `popup.html`, `popup.js`, `popup.css`: the toolbar popup.
- `voices.js`: the voice picker (groups, fuzzy find).
