# XC-CU

XC-CU is an unofficial Chrome extension for claude.ai. See how much of your session and weekly limits you’ve used, when they reset, and how much context your current chat is using. When a chat gets long, carry an editable summary into a new conversation.

## Features

- **Usage at a glance.** See the most urgent limit from the Chrome toolbar, claude.ai sidebar, or message box. Open the panel for reset times, weekly pace, and a daily allowance estimate when enough usage data is available.
- **Today and History.** The toolbar popup shows the current week and up to 90 days of locally tracked activity, including usage by model.
- **Continue in new chat.** Generate a summary in your browser, edit it, and place it in a new chat as an unsent draft.
- **Limit reminders and draft recovery.** Enable Chrome notifications for usage thresholds and resets. If you reach a limit, the extension can keep a local backup of the text in your message box.

## Install in Chrome

1. Open the [latest release](https://github.com/Tarekgrourou/XC-CU/releases/latest) and download the `XC-CU-…-chrome.zip` file under **Assets**.
2. Extract the ZIP to a folder you want to keep.
3. Open `chrome://extensions`, turn on **Developer mode**, and choose **Load unpacked**. Select the extracted folder containing `manifest.json`.
4. Sign in to claude.ai and refresh any open tabs. Use the sidebar usage row to open the panel, or pin XC-CU in Chrome to open Today and History from its toolbar icon.

### Build from source

You’ll need Git, Node.js 18 or later with npm, and Chrome 111 or later.

```sh
git clone https://github.com/Tarekgrourou/XC-CU.git
cd XC-CU
npm ci
npm run build
```

Follow the Chrome loading steps above and select the `dist` folder inside `XC-CU`.

After rebuilding, click **Reload** on the extension card and refresh claude.ai. The build runs TypeScript checks, Vitest, and a layout test in Chrome or Chromium. If the layout test can’t locate your browser, set `CHROME_BIN` to its executable path and rerun the build.

## Preview

![Design preview of the usage row, composer line, panel, and toolbar ring on claude.ai](docs/v3-handoff/screens/R3InPlace.png)

See the [v3 design handoff](docs/v3-handoff/HANDOFF.md) for the panel, popup, settings, and dark mode.

## Privacy and compatibility

XC-CU reads usage from your signed-in claude.ai session. It reads the open conversation to estimate context and build a summary when requested. Usage history, settings, and saved drafts are stored in your browser. The extension contacts only claude.ai and includes no analytics. It can fill the message box, and you decide when to send.

The Chrome manifest requests `storage`, `alarms`, and `notifications`, with site access limited to `https://claude.ai/*`. You can export usage data or clear tracked data from the extension’s settings. [Chrome manifest](public/manifest.json)

Usage figures depend on what claude.ai makes available for your account. Changes to claude.ai can affect the extension. XC-CU is independent of Anthropic.

## Development and feedback

Run `npm run preview` to try the interface with sample data at `http://localhost:5178`. Run `npm test` for tests or `npm run dev` to rebuild on file changes. [Architecture and development notes](CLAUDE.md)

Report bugs and request features through [GitHub Issues](https://github.com/Tarekgrourou/XC-CU/issues). Include your Chrome version and steps to reproduce. Use sample data or redact private chat content from screenshots.

[MIT License](LICENSE)
