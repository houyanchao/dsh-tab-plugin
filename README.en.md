<div align="center">

# dsh-tab-plugin

**Session tabs for [DeepSeek Harness](https://deepseek-harness.github.io/deepseek-harness/)**

Switch conversations · Create a new session · Close a tab

[![DSH Plugin](https://img.shields.io/badge/DeepSeek%20Harness-plugin-6128FF)](https://deepseek-harness.github.io/deepseek-harness/)
[![License: GPL-3.0](https://img.shields.io/badge/License-GPL--3.0-blue.svg)](./LICENSE)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](https://github.com/houyanchao/dsh-tab-plugin/pulls)
[![GitHub stars](https://img.shields.io/github/stars/houyanchao/dsh-tab-plugin?style=social)](https://github.com/houyanchao/dsh-tab-plugin)

[简体中文](./README.md) | **English**

</div>

## 📖 What is dsh-tab-plugin?

While a long reply is being generated, click **+** at the top of the conversation to ask a separate question. Click the original tab to check on the reply. Conversations you open from the sidebar join the same tab strip, so you can switch between topics in one window.

![In the full DSH window, switch between sessions in the tab workspace, create a session with the plus button, and switch to a session in the timeline workspace.](./docs/session-tabs-demo.gif)

Both theme screenshots show version 0.1.7. [Light mode](./docs/session-tabs.png) · [Dark mode](./docs/session-tabs-dark.png)

## ✨ Features

- **Switch conversations** — Click a conversation in the DSH sidebar to open it in a tab. If its tab is already open, DSH selects it. Click any tab to return to that conversation.
- **Compact conversation header** — Views such as Chat and Trajectory sit on the left, with the mode label and existing tools on the right. They share one row when space allows. The active tab shows the session name. The header no longer repeats it, and the session context menu moves to the tab. Child sessions retain their native breadcrumbs.
- **Group by workspace** — All open conversations share one tab strip. Each group starts with its workspace name on a label filled with the group color. Hover over the name to see “Workspace: name” in a tooltip. Click the name to collapse the group and see its total number of open tabs. The active tab stays visible. Expand the group to see its tabs and hide the count. A colored line runs beneath the group name and its tabs. At the active tab it curves up around the sides and top, then returns to the baseline. A gap separates adjacent groups. The groups in the strip take colors from left to right in the order of Chrome’s group color picker: blue, purple, pink, red, orange, yellow, green, cyan, and grey. Only groups with open tabs count. Eleven more colors follow, for 20 in all, and past 20 groups the colors start over. When groups open, close, or change order, the colors follow their new positions. Light and dark themes each have their own shades. Tabs without a workspace appear individually at the end of the strip.
- **See which sessions are running** — A spinning blue ring appears beside **×** while a session runs. When a run in another tab finishes, the ring turns into a green dot. If the host reports that the run failed, the dot is red. Opening the tab clears it. On hosts that support it, the tab uses the host's existing unread state, so marking the session read in the sidebar clears the dot. Every tab always shows **×**, even in a crowded strip.
- **Create a session** — Each click on **+** at the end of the strip opens a separate new conversation, even when the current one is still blank. Its tab joins the workspace DSH selects for the new conversation. If no workspace is selected, the tab appears with the ungrouped conversations at the end of the strip.
- **Arrange tabs** — Drag a tab horizontally within its group and its neighbors slide aside. Release to place it or press `Esc` to cancel. Hold a tab near the edge of a crowded strip to scroll further. With a tab focused, use the arrow keys to move focus, press Enter or Space to open the focused conversation, and press `Ctrl` + Left or Right to move the tab. Scroll through a crowded strip with the mouse wheel or trackpad.
- **Close a tab** — Click **×**, middle-click the tab, or press `Delete` while the tab has focus. Closing the active tab selects a neighboring one if any remain. You can reopen a saved conversation from the sidebar. Right-click a tab to open the same session menu as the sidebar, with rename, mark read, fork, copy id, and archive. Choosing **Fork session** from a tab opens and selects the new branch immediately to the right of the source tab when creation succeeds. Pin is omitted, because a tab has no pinned position. **Close all tabs to the right** and **Close tabs to the right in this group** follow at the end. Hosts without the shared session menu show only those two items. Tabs in collapsed groups close too. If the active tab is among them, the tab you right-clicked becomes active. Closing a tab sends no stop or archive command to DSH.

## 💾 Refreshing the window and restoring drafts

The current window saves open tabs, their order within each group, and which groups are collapsed in session storage. Refreshing that window restores the tabs. Closing the window can clear this record, depending on your browser or desktop client.

DSH manages drafts, messages, and ongoing replies. When you switch tabs, the composer shows the draft DSH has retained for that session. Your host determines whether unsent text survives a restart and whether a session where you never sent a message appears in the sidebar history.

## 📦 Installation

If you already have `dsh-tab-plugin-1.1.0.tgz`, install it using either method below. To create the archive from source, use Node.js 24.11 or later and run these commands in the plugin repository root.

```bash
npm ci
npm run bundle
npm pack
```

### Method 1 (desktop client)

In DeepSeek Harness, open **Plugins → Add plugin**, paste the archive’s absolute path on your machine, and click **Install**. For example, if the archive is in your Downloads folder on macOS, the path might be `/Users/alex/Downloads/dsh-tab-plugin-1.1.0.tgz`. Use your own file’s path.

![The Plugins page and Add plugin button in the DeepSeek Harness client](./docs/install-client.png)

### Method 2 (Web CLI)

Run these commands in the directory containing the archive.

```bash
dsh plugin --profile web add "$PWD/dsh-tab-plugin-1.1.0.tgz"
dsh web
```

## 📄 License

This project is licensed under [GPL-3.0-or-later](./LICENSE).
