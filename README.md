<div align="center">

# dsh-tab-plugin

**[DeepSeek Harness](https://deepseek-harness.github.io/deepseek-harness/) 会话标签页插件**

点击标签切换会话 · ＋ 新建独立会话 · × 关闭标签

[![DSH Plugin](https://img.shields.io/badge/DeepSeek%20Harness-plugin-6128FF)](https://deepseek-harness.github.io/deepseek-harness/)
[![License: GPL-3.0](https://img.shields.io/badge/License-GPL--3.0-blue.svg)](./LICENSE)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](https://github.com/houyanchao/dsh-tab-plugin/pulls)
[![GitHub stars](https://img.shields.io/github/stars/houyanchao/dsh-tab-plugin?style=social)](https://github.com/houyanchao/dsh-tab-plugin)

**简体中文** | [English](./README.en.md)

</div>

## 📖 dsh-tab-plugin 是什么？

等一轮长回复时，你可以点会话区顶部的「＋」另开一个问题，再点原来的标签回去看进度。已经在左侧栏打开过的会话都会出现在标签栏里，往返几个话题时可以直接点选。

![在 DSH 中切换首页文案、导航交互和上线清单，打开一个空白会话，再关闭它返回原来的工作。](./docs/session-tabs-demo.gif)

动图录制于 0.1.3，明暗主题截图来自 0.1.7。[浅色截图](./docs/session-tabs.png) · [深色截图](./docs/session-tabs-dark.png)

## ✨ 功能特性

- **切换会话** — 点击 DSH 左侧栏里的会话，会话会在顶部打开一个标签。已有标签的会话会直接切换过去。点击其他标签可随时切回来。
- **按工作区筛选** — 工作区选择器始终显示在标签栏左侧。首次打开时默认为「全部工作区」，可以在新建第一个会话前选好工作区。选中一个工作区后，只展示它已打开的标签。回到「全部工作区」，其他标签按原顺序出现。在侧栏打开其他工作区的会话，当前筛选会跟随切换。
- **查看运行状态** — 会话运行时，标签显示与 DSH 侧栏相同的状态指示。桌面上空间充足时，每个标签右侧都显示「×」。标签拥挤时保留当前标签的「×」。触屏上可直接点「×」。
- **新建会话** — 点标签栏的「＋」创建一个独立会话，默认标题为「新会话页」。DSH 为会话命名后，标签会显示会话名称。即使当前会话还是空白，每次新建的会话也有自己的 ID。在「全部工作区」中，新会话沿用当前会话的工作区。筛选到指定工作区后，新会话建在那里。
- **排列标签** — 按住标签横向拖动，旁边的标签会随之让位。松手确定顺序，按 `Esc` 取消。标签栏较拥挤时，将标签拖到边缘可滚动到更多位置。焦点在标签上时，按左右方向键切换，按 `Ctrl` 加左右方向键调整顺序。标签较多时可以用滚轮或触控板横向浏览。
- **关闭标签** — 点击「×」、用鼠标中键点击标签，或在标签获得焦点时按 `Delete`。关闭当前标签时，若还有标签，会自动切换到相邻的一个。已有历史的会话可以从左侧栏重新打开。关闭标签不会向 DSH 发送停止或归档会话的指令。

## 💾 刷新与草稿

标签列表和顺序保存在当前窗口的会话存储中。在同一窗口刷新页面可以恢复标签。关闭窗口后，这份记录可能会被浏览器或桌面客户端清除。

草稿、消息历史和后台回复由 DSH 管理。切换标签时，输入框显示对应会话在 DSH 中保留的草稿。重启后能否找回未发送的文字，以及从未发过消息的空会话是否出现在历史中，取决于宿主。

## 📦 安装

安装包文件名为 `dsh-tab-plugin-1.0.0.tgz`。已有安装包可直接选一种方式安装。从源码获取时，使用 Node.js 24.11 或更高版本，在插件仓库根目录生成安装包。

```bash
npm ci
npm run bundle
npm pack
```

### 安装方式 1（桌面客户端）

在 DeepSeek Harness 的 **插件 → 添加插件** 中，粘贴安装包在本机的绝对路径，再点击「安装」。例如，若安装包在下载目录，路径可以是 `/Users/alex/Downloads/dsh-tab-plugin-1.0.0.tgz`。请替换成你的实际路径。

![DeepSeek Harness 客户端中的「插件」页面与「添加插件」入口](./docs/install-client.png)

### 安装方式 2（Web 命令行）

在安装包所在目录运行以下命令。

```bash
dsh plugin --profile web add "$PWD/dsh-tab-plugin-1.0.0.tgz"
dsh web
```

## 📄 许可证

本项目基于 [GPL-3.0-or-later](./LICENSE) 协议开源。
