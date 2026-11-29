<div align="center">

# dsh-tab-plugin

**Session tabs for [DeepSeek Harness](https://deepseek-harness.github.io/deepseek-harness/)**

Switch conversations · Create a separate session · Close a tab

[![DSH Plugin](https://img.shields.io/badge/DeepSeek%20Harness-plugin-6128FF)](https://deepseek-harness.github.io/deepseek-harness/)
[![License: GPL-3.0](https://img.shields.io/badge/License-GPL--3.0-blue.svg)](./LICENSE)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](https://github.com/houyanchao/dsh-tab-plugin/pulls)
[![GitHub stars](https://img.shields.io/github/stars/houyanchao/dsh-tab-plugin?style=social)](https://github.com/houyanchao/dsh-tab-plugin)

[简体中文](./README.md) | **English**

</div>

## 📖 What is dsh-tab-plugin?

While a long reply is being generated, click **+** at the top of the conversation to ask a separate question. Click the original tab to check on the reply. Conversations you open from the sidebar join the same tab strip, so you can switch between topics in one window.

![Switch between homepage copy, navigation, and a launch checklist, then open and close a new conversation in DSH.](./docs/session-tabs-demo.gif)

The demo shows version 0.1.3. Both theme screenshots show version 0.1.7. [Light mode](./docs/session-tabs.png) · [Dark mode](./docs/session-tabs-dark.png)

## ✨ Features

- **Switch conversations** — Click a conversation in the DSH sidebar to open it in a tab. If its tab is already open, DSH selects it. Click any tab to return to that conversation.
- **Filter by workspace** — The workspace selector is always visible at the start of the tab strip. It defaults to **All workspaces**, so you can choose a workspace before opening your first conversation. Return to **All workspaces** to see the other tabs in their original order. Opening a conversation from another workspace in the sidebar switches the active filter to that workspace.
- **See which sessions are running** — Running tabs use the same indicator as the DSH sidebar. When space allows, every desktop tab shows **×**. In a crowded strip, the current tab keeps its close button. On a touchscreen, tap **×** directly.
- **Create a session** — Click **+** to start a separate conversation titled **New conversation**. The tab shows the conversation title once DSH names it. Each new session gets its own ID, even when the current one is still empty. In **All workspaces**, the new session follows the current conversation’s workspace. With a workspace selected, the new session is created there.
- **Arrange tabs** — Drag a tab horizontally and its neighbors slide aside. Release to place it or press `Esc` to cancel. Hold a tab near the edge of a crowded strip to scroll further. With a tab focused, use the arrow keys to switch and `Ctrl` + Left or Right to move it. Scroll through a crowded strip with the mouse wheel or trackpad.
- **Close a tab** — Click **×**, middle-click the tab, or press `Delete` while the tab has focus. Closing the active tab selects a neighboring one if any remain. You can reopen a saved conversation from the sidebar. Closing a tab sends no stop or archive command to DSH.

## 💾 Refreshing the window and restoring drafts

The tab list and its order are saved in the current window’s session storage. Refreshing that window restores the tabs. Closing the window can clear this record, depending on your browser or desktop client.

DSH manages drafts, messages, and ongoing replies. When you switch tabs, the composer shows the draft DSH has retained for that session. Your host determines whether unsent text survives a restart and whether a session where you never sent a message appears in the sidebar history.

## 📦 Installation

If you already have `dsh-tab-plugin-1.0.0.tgz`, install it using either method below. To create the archive from source, use Node.js 24.11 or later and run these commands in the plugin repository root.

```bash
npm ci
npm run bundle
npm pack
```

### Method 1 (desktop client)

In DeepSeek Harness, open **Plugins → Add plugin**, paste the archive’s absolute path on your machine, and click **Install**. For example, if the archive is in your Downloads folder on macOS, the path might be `/Users/alex/Downloads/dsh-tab-plugin-1.0.0.tgz`. Use your own file’s path.

![The Plugins page and Add plugin button in the DeepSeek Harness client](./docs/install-client.png)

### Method 2 (Web CLI)

Run these commands in the directory containing the archive.

```bash
dsh plugin --profile web add "$PWD/dsh-tab-plugin-1.0.0.tgz"
dsh web
```

## 📄 License

This project is licensed under [GPL-3.0-or-later](./LICENSE).
