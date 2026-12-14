# 产品路线图

## 当前方向

repolens 面向单个 Git 仓库生成可离线阅读、可静态托管的站点。v1.x 的维护范围包括生成站点的阅读与检索体验、CLI 与桌面工作区的构建一致性，以及各平台的安装与升级。文件名和章节标题已支持本地搜索。

具体任务和待决策提案在 [GitHub Issues](https://github.com/ConteMan/repolens/issues) 讨论。调整以下范围边界前，由维护者确认方向。已发布功能按版本查阅[更新记录](../CHANGELOG.md)，行为与验收条件见[功能规格](specs/README.md)。

### 桌面安装附带 CLI

桌面安装包随附同版本的完整 `repolens` 命令，用户可按需启用。已有独立 CLI 的用户继续通过原渠道管理命令，CI 和自动化仍有独立 CLI 安装入口。先验证签名安装包与应用内更新，再实现终端入口和冲突处理，最后同步发布与安装文档。[安装规划与验收](specs/024-desktop-bundled-cli.md)

## 当前范围之外

- 全文搜索、格式导出（PDF、DOCX、EPUB）。
- 正文术语的启发式自动加注、全站术语索引页。涉及术语建议或新 URL 的提案须符合[可选仓库约定](decisions/ADR-007-optional-repo-conventions.md)和[输出路径约定](decisions/ADR-001-two-layer-output.md)。
- 客户端加密、多仓库聚合和部署服务。访问控制由部署平台提供。
- 增量构建、数学公式渲染、Mermaid 以外的图表引擎。
- 主题市场和插件系统。

## 里程碑

历史文档使用 M 编号引用交付范围，可在下表查找对应规格。

| 历史里程碑 | 规格 |
|---|---|
| M1 骨架 | — |
| M2 核心管线 | [001–005](specs/README.md) |
| M3 浏览层 | [006–007](specs/README.md) |
| M4 收尾 | [008](specs/README.md) ＋ 收尾项 |
| M5 浏览体验 | [010–012](specs/README.md) |
| M6 图形界面 | [013](specs/README.md) |
| M7 分发 | [009](specs/README.md) |
| M8 UI 输出 | [014](specs/README.md) |
| M9 浏览体验增强 | [015](specs/README.md) |
| M10 站点新鲜度 | [016](specs/README.md) |
| M11 术语标注 | [017–018](specs/README.md) |
| M12 Skill 分发 | [019](specs/README.md) |
| M13 浏览站阅读体验 | [020](specs/020-browser-reading.md) |
| M14 原生规则编辑 | [021](specs/021-native-desktop-rules.md)、[022](specs/022-native-workspace.md) |
| M15 统一分发 | [023](specs/023-unified-windows.md) |
