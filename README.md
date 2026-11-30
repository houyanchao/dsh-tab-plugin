<div align="center">

<img src="./docs/tab-mark-index.png" alt="会话标签栏 Logo" width="96" height="96">

### [DSH](https://deepseek-harness.github.io/deepseek-harness/) 会话标签栏插件

像浏览器一样，每个会话一个标签，高效切换。

[![DSH Plugin](https://img.shields.io/badge/DeepSeek%20Harness-plugin-6128FF)](https://deepseek-harness.github.io/deepseek-harness/)
[![License: GPL-3.0](https://img.shields.io/badge/License-GPL--3.0-blue.svg)](./LICENSE)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](https://github.com/houyanchao/dsh-tab-plugin/pulls)
[![GitHub stars](https://img.shields.io/github/stars/houyanchao/dsh-tab-plugin?style=social)](https://github.com/houyanchao/dsh-tab-plugin)

**简体中文** | [English](./README.en.md)

</div>

## 📖 关于 dsh-tab-plugin 插件

在一个 DSH 窗口里打开多个会话，点顶部标签就能来回切换会话。标签按工作区自动分组，点组名即可收起。哪些会话正在回复、哪些回复还没看，直接看标签就知道。

![在 tab 项目中点击标签，在代码审查和 README 优化会话之间来回切换。](./docs/session-tabs-demo.gif)

## ✨ 功能特性

- **新建与切换会话** — 从侧栏打开已有会话，或点标签栏末尾的「＋」新建会话。点击标签即可切换。
- **按工作区分组** — 不同工作区用颜色区分。点击组名可展开或收起，收起后显示标签总数，当前会话的标签仍可见。
- **查看回复状态** — 蓝色转圈表示运行中，绿点表示回复已完成且未查看，红点表示运行出错。打开对应会话后，状态点会消失。
- **排列与关闭标签** — 在同组内拖动标签可调整顺序。点击「×」可关闭标签，关闭当前标签会切到相邻会话，关闭最后一个标签会收起标签栏。
- **右键管理会话** — 可批量关闭右侧全部标签或同组标签。支持会话菜单的 DSH 版本还可直接分叉，新会话会在原标签右侧打开并自动选中。
- **紧凑会话头部** — 会话标题显示在标签上，「对话」「轨迹」等视图和工具在空间足够时共用一行。

## 📦 安装

### 客户端安装

打开 [DeepSeek Harness](https://www.deepseek.com/harness/) 的「插件」→「添加插件」，输入 `dsh-tab-plugin`，点击「安装」。

![DeepSeek Harness 的「添加插件」入口和包名输入框](./docs/install-client.png)

### 命令行安装

```bash
dsh plugin --profile web add dsh-tab-plugin
```

以上两种方式都会从 npm 安装最新发布版。

### 从源码安装

要使用仓库中的版本，请用 Node.js 24.11 或更高版本在仓库根目录打包。

```bash
npm ci
npm run bundle
npm pack
```

在客户端的「添加插件」中输入生成的 `.tgz` 文件的绝对路径，或在仓库根目录运行以下命令。

```bash
dsh plugin --profile web add "$PWD/dsh-tab-plugin-1.1.0.tgz"
```

## 📄 许可证

本项目基于 [GPL-3.0-or-later](./LICENSE) 协议开源。
