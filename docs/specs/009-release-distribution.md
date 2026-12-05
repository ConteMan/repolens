# 009: 发布流水线与分发（GoReleaser / Homebrew / Windows）

- 状态：已实现
- 关联：roadmap M7、v1 迭代清单（version 显示 dev）

## 问题

CLI 通过预编译归档和包管理器分发，用户可在没有 Go 环境的机器上安装，并按安装来源升级。

## 行为

1. **统一发布**。推送 `vX.Y.Z` 标签后，工作流使用 GoReleaser 为 Darwin、Linux、Windows 分别构建 amd64 和 arm64 归档，并生成 `checksums.txt`、Homebrew cask 和 Scoop 清单。维护者核对 CLI 与桌面包的来源提交，校验同一份草稿中的产物后公开 Release。版本约定见[统一发布决策](../decisions/ADR-009-unified-release.md)，操作步骤见[发布手册](../desktop-release.md)。
2. **版本显示修复**：`cli.Version` 保持 ldflags 注入为主；为空时回退 `debug.ReadBuildInfo().Main.Version`（覆盖 `go install @vX.Y.Z` 场景），仍无则 `dev`。`index.json` 的 `generator` 同步受益。
3. **Homebrew**。正式版公开后，维护者将生成的 CLI cask 同步到 `ConteMan/homebrew-tap`。用户通过 `brew install --cask conteman/tap/repolens` 安装，通过 `brew upgrade --cask repolens` 升级。
4. **Windows**：Release 页直接下载 zip（解压即用的单 exe）；提供 Scoop manifest——bucket 寄宿在 `homebrew-tap` 仓的 `bucket/` 目录（单卫星仓，2026-07-07 确认；`scoop bucket add conteman https://github.com/ConteMan/homebrew-tap` + `scoop install repolens`）。winget 提交后置（需微软审核流程，v1.x 观望）。
5. **升级方案**：
   - 包管理器安装的：交给 `brew upgrade` / `scoop update`，`repolens upgrade` 检测到该来源时提示对应命令而不自更新；
   - 直接下载 / go install 的：`repolens upgrade` 查 GitHub Releases API，下载校验（checksums）后原子替换自身；
   - **隐私立场**：联网查版本仅发生在用户显式运行 `upgrade` / `upgrade --check` 时，无任何后台或随命令附带的版本上报；产物零外部请求约束不变。

## 边界与非目标

- 本规格覆盖 CLI 分发。桌面安装包的签名、公证和更新清单见[桌面发布手册](../desktop-release.md)。
- 不做 apt/rpm/AUR/nix（社区有需求再说）；
- 不做自动后台更新与更新提醒推送；
- winget 观望，不阻塞本 spec 验收；
- 不改变 `go install` 路径的可用性。

## 验收

- 从同一标签生成六份 CLI 归档，按 `checksums.txt` 验证下载内容。公开 Release 与包管理器清单指向同一版本。
- mac（brew）、windows（zip 解压）、linux（tar.gz）三平台实测 `repolens version` 显示正确版本号；
- `go install @vX.Y.Z` 后 `repolens version` 不再显示 `dev`；
- `repolens upgrade` 在直接下载安装下完成一次真实自更新；brew 安装下正确提示改用 `brew upgrade`；
- CI 质量门禁全绿。
