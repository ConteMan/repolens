# 架构总览

## 定位

repolens 从 Git 仓库生成可部署到静态托管的浏览站点。CLI、本地 Web 管理界面和原生桌面工作区共用 Go 构建管线。站点生成后，读者通过浏览器访问，Agent 和命令行工具可以直接读取原始文件及索引。

部署与认证由托管平台负责。商业化和多租户托管服务在项目范围之外。

```mermaid
flowchart TD
    CLI[CLI] --> Build[共享构建管线]
    Web[本地 Web 管理界面] --> Build
    Desktop[原生桌面工作区] --> Build
    Repo[Git 仓库] --> Build
    Build --> Raw[镜像层 · 原始文件]
    Build --> View[浏览层 · 预渲染页面]
    Build --> Index[Agent 视图 · 文本与索引]
```

## 双层输出

镜像层保留仓库路径，浏览层为同一份内容生成阅读页面。两层的路径约定见[双层输出决策](../decisions/ADR-001-two-layer-output.md)。

```
dist/
├── <repo 原样路径>            # 镜像层：文件原样复制，路径一字不改
├── view/<repo 路径>[/]        # 浏览层：生成的阅读页面
├── llms.txt / llms-full.txt   # Agent 视图
├── index.json                 # 机器可读站点索引
├── _assets/                   # 站点自身的 CSS / JS / 字体与快照元数据（非仓库内容）
└── robots.txt
```

- **镜像层**：仓库文件逐字节复制。`docs/report.html` 位于 `/docs/report.html`，其相对引用的资源和内链天然成立——"HTML 内链可跳转"靠**不破坏**实现，而非改写。镜像层同时就是 Agent / curl 的 raw 访问层。
- **浏览层**：带站点框架（文件树侧栏、面包屑、顶栏）的生成页面。Markdown 渲染为 HTML，代码文件带行号高亮展示，HTML 文件以 iframe 嵌入（指向镜像层原路径），目录生成 listing 页。
- 为什么不能单层：渲染后的 HTML 若放在 `foo.md` 原路径，静态托管按扩展名返回 `text/markdown`，浏览器行为不可控。路径镜像给原始内容、前缀路径给渲染视图，是唯一在所有静态平台一致成立的方案。代价是内容存两份，对文档类仓库可接受。

## URL 约定

| 内容 | URL | 落地文件 |
|---|---|---|
| 原始文件（镜像层） | `/<repo 路径>` | `dist/<repo 路径>` |
| 文件浏览页 | `/view/<repo 路径>/`（保留原扩展名 ＋ 尾斜杠，如 `/view/docs/foo.md/`） | `view/<repo 路径>/index.html` |
| 目录页 | `/view/<目录>/` | `view/<目录>/index.html` |
| 站点根 | `/` 跳转 `/view/`，渲染 `site.home`（默认根 README） | meta-refresh 页 |

文件浏览页以目录下的 `index.html` 落盘。即使原文件扩展名是 `.md`，静态服务器也能按 HTML 返回浏览页。站内链接使用相对路径，因此同一份产物可以部署在域名根目录或子路径下。

## 浏览层交互

构建器为每个文件生成独立页面。浏览器端脚本负责文件树、局部导航和更新提示。选型依据见[预渲染与渐进增强](../decisions/ADR-002-prerendered-mpa.md)。

- 每个文件预渲染为独立页面，无 JS 也可读，每页是真实 URL；
- 共享一份手写原生 JS（无框架、无打包器）：sessionStorage 保持文件树展开状态、可选 pjax 式内容区局部替换；
- 文件树带类型图标、当前文件高亮、目录折叠，位置可配置（默认左侧）；
- HTML 浏览页 = iframe 指向镜像层原路径，样式与站点框架互不污染；工具栏提供"全屏打开原文件"与"查看源码"。单仓库单租户，iframe 默认同源不加 sandbox，配置留禁脚本选项；
- 目录页：有 README 渲染 README；正文下方提供可折叠的目录文件列表，自动模式下有正文时折叠、无正文时展开。列表展示名称、类型、大小和 Git 最后修改时间；
- 每次成功构建生成一个不透明快照 ID，浏览页与稳定同源资源 `_assets/snapshot.json` 同时携带该 ID。薄增强层仅在页面可见且在线时按保守周期探测，并在页面重新可见或恢复联网时立即探测；请求使用相对 URL 并显式绕过缓存。检测到新快照后显示可访问、非阻塞的更新提示，由访问者主动重新加载，不自动刷新、不抢焦点；网络失败静默降级；
- Mermaid 例外：构建期渲染需拖 headless browser，不值得。vendor 一份本地 mermaid.js，仅含图表页面懒加载（不违背零外部请求约束，含图表页面的无 JS 可读性打折，接受）。

## 渲染管线

内容集合来自 `git ls-tree`（而非工作目录）：`.gitignore` 天然生效，构建结果只由 `repo + ref` 决定，可复现。本地未提交内容预览走 `serve --worktree` 显式开关。

规则模型：**(glob 匹配 → 处理管线 → 参数)**，按序级联、后者覆盖前者（editorconfig 语义），全局默认等价第 0 条规则。详见 [config.md](config.md)。

- Markdown：goldmark ＋ 扩展（GFM、脚注、TOC、标题锚点、front-matter、Mermaid）。指向仓库内 `.md` 的相对链接在 **AST 层**（ASTTransformer）改写为 `/view/` 路径，不做渲染后文本替换；可选的术语标注（`[文本](term:key)` ＋ 仓库内术语库）同样在 AST 层处理，默认关闭，见[仓库可选约定](../decisions/ADR-007-optional-repo-conventions.md)和[术语标注规格](../specs/017-glossary-terms.md)；
- 代码：chroma 构建期高亮，Markdown 代码块与独立代码文件页共用；
- 用户 HTML：不解析不修改，镜像原样 + iframe 浏览页；
- 超过 `max_file_size` 的文件与二进制文件：只进镜像层，浏览页给下载链接；
- git 元数据：一次 `git log --name-status` 全量建映射（禁止逐文件 git log），每页注入最后修改时间，可选 commit 链接。

## Agent 视图

- `llms.txt`：站点说明 ＋ 路径约定（浏览页在 `/view/`，原始文件在原路径）＋ 按目录树组织的内容清单；术语库非空时附术语表小节；
- `llms-full.txt`（可选）：全部文本内容拼接，有大小上限；
- `index.json`：文件树 ＋ 类型 ＋ 大小 ＋ git 最后修改时间，一次请求拿全貌；
- 每个浏览页 `<head>` 含 `<link rel="alternate" type="text/markdown">` 指向镜像层原文件。

## 访问控制

私有站点由部署平台控制访问，例如使用反向代理认证或在内网托管。生成的页面使用相对链接，并从站点本地加载脚本、字体和样式。默认输出 `noindex` 和 `robots.txt`，提示搜索引擎跳过索引。客户端加密属于[路线图](../roadmap.md)列出的范围外能力。

## 技术栈

CLI 通过 `go:embed` 内嵌生成站点和本地管理界面的资源。依赖选择依据见[技术栈决策](../decisions/ADR-003-tech-stack.md)。

| 组件 | 选型 |
|---|---|
| Markdown | yuin/goldmark（＋ abhinav 系扩展） |
| 高亮 | alecthomas/chroma |
| CLI | spf13/cobra |
| YAML | goccy/go-yaml（gopkg.in/yaml.v3 已归档） |
| 文件监听 | fsnotify/fsnotify |
| Git | 调用[系统 Git](../decisions/ADR-004-system-git.md)，复用用户的认证配置 |
| 生成站点增强层 | 手写原生 JS/CSS，零运行时依赖 |
| 本地管理界面 | React + TypeScript + Base UI + Vite；静态产物 go:embed，见[本地管理界面选型](../decisions/ADR-006-react-base-ui-admin.md) |

## 包结构

| 包 | 职责 |
|---|---|
| `cmd/repolens`、`cmd/repolens-desktop` | CLI 与原生桌面程序入口 |
| `internal/cli` | 命令注册、参数解析与执行 |
| `internal/config` | 配置加载、双信任域合并、规则级联求值 |
| `internal/source` | git 操作：clone / fetch / ls-tree / log 映射 |
| `internal/render` | goldmark 管线、chroma、链接改写 |
| `internal/site` | 站点组装：镜像层、浏览层、llms.txt、index.json、robots.txt |
| `internal/theme` | 内置模板（layout / page / dirlist / tree）与静态资源，go:embed |
| `internal/server` | 本地预览：net/http ＋ fsnotify 重建 |
| `internal/ui` | 本地 Web 管理界面与 API |
| `internal/desktop` | 原生桌面工作区 |

主题定制三级：CSS 变量 → 追加 CSS → 模板覆盖（逃生舱）。内置模板保持少而稳定，模板名即公开 API。
