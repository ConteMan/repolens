# repolens 仓库约定

- 与维护者沟通、编写设计文档、提交说明和 GitHub Issue / PR 时使用中文。代码与注释使用英文。提交遵循 Conventional Commits，每次提交聚焦一个逻辑变更。
- README 和 CONTRIBUTING 以中文为默认，同一 PR 同步英文镜像，保留顶部语言切换链接。
- 修改架构、配置 schema、URL 约定或公开 CLI 行为前，先更新对应设计文档或 ADR。取代已有 ADR 时，新增决策记录，说明原因和取代关系。
- 改动涉及随产品分发的 Agent Skill 时，同步更新 `SKILL.md` 和示例，确保使用者在自己的仓库也能独立使用。
- 生成站点所需的脚本、字体与样式随二进制分发，由站点本地提供。使用 CLI 和生成的站点无需 Node 环境。
- 扩大产品范围前，由维护者确认并更新[路线图](docs/roadmap.md)。依赖选型、Issue 跟踪、设计基线和提交前检查遵循[贡献指南](CONTRIBUTING.md)。
