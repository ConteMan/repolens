# Repolens 桌面版更新记录

## 1.13.0

- Markdown 图片和 Mermaid 图表共用放大预览器，支持拖动、双指或滚轮缩放和适应窗口。可下载图片原文件，或将完整图表导出为 SVG 和高清 PNG。
- 修复带链接的 Markdown 图片可能无法显示的问题。点击这类图片仍会打开链接。已有站点需重新构建并部署。

- Open Markdown images and Mermaid diagrams in a shared viewer. Pan, pinch, use the scroll wheel or fit the content to the window. Download original images or export entire diagrams as SVG or high-resolution PNG.
- Fixed broken images nested in Markdown links. Clicking these images still follows the link. Rebuild and redeploy existing sites to apply the update.

## 1.12.2

内置 Mermaid 升级至 12.4.1。流程图默认使用 ELK 布局，圆角折线和分开的箭头让多分支关系更清晰。图表背景与正文融为一体，窄屏可在宽流程图内横向滚动。已有站点重新构建后生效。

Upgraded the bundled Mermaid to 12.4.1. Flowcharts now use ELK by default, with rounded orthogonal lines and separate arrowheads for branches. Diagrams blend into the page background. On narrow screens, scroll horizontally within wide flowcharts. Rebuild existing sites to apply the update.

## 1.12.1

生成的站点在跳转时显示居中的 Repolens 折页标志和加载环。点击标志可手动进入站点。重新构建并部署已有站点即可使用新样式。

Generated sites now show the centered Repolens mark and a loading ring during redirects. Select the mark to open the site manually. Rebuild and redeploy existing sites to see the new design.

## 1.12.0

桌面安装包随附 CLI。在应用设置中启用终端命令，已有独立安装可继续通过原渠道升级。修复 Windows 上读取 Git 归档时构建可能卡住的问题。

Desktop installers include the CLI. Enable the terminal command in app settings. Existing standalone installations keep their own update channel. Fixed a hang when reading Git archives on Windows.

## 1.11.0

- 桌面端生成的站点支持调整浮动侧栏宽度、复制代码和提交哈希、展开提交说明。搜索和顶栏工具同步更新。

## 1.10.0

- 新增 Windows x64 原生桌面工作区和安装程序。
- CLI、macOS 和 Windows 桌面版共用同一版本和发布页。

## 0.1.0 — 2026-11-25

- 在 macOS 上打开 Git 仓库，通过六个设置标签编辑站点配置，在保存前检查字段和 YAML 差异。
- 直接在应用内构建站点，并在默认浏览器中预览最近一次成功构建。
- 支持中英文界面、可调侧栏、签名更新和重启安装。使用苔墨折页应用图标。
