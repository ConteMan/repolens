# 006: 主题、模板与增强层（internal/theme）

- 状态：已实现
- 关联：roadmap M3、ADR-002、ADR-003、Issue #37、Issue #55、Issue #65

## 问题

浏览层的全部视觉与交互：内置模板集、CSS、文件树增强 JS、Mermaid 懒加载、三级定制机制。交互形态参照 docu.md（常驻文件树 ＋ 内容区 ＋ 顶栏）。

## 行为

1. **模板集**（html/template，go:embed，模板名即公开 API，宁缺毋滥）：
   - `layout` —— 页面骨架：顶部工具栏（文件树、历史导航、面包屑、TOC、缩放、宽度、页面信息、源码、下载、搜索）、文件树侧栏、内容区、浮动面板；
   - `page` —— 文件页正文（Markdown / Code / HTML iframe / Image / Binary 五种形态的分支在此）；
   - `dirlist` —— 目录页（README 正文来自 `PageData.Body`，子项表格来自 `PageData.DirEntries`）；
   - `tree` —— 文件树侧栏（递归 partial：目录折叠控件与目录页链接为同级交互元素，不在 `<summary>` 内嵌链接；类型图标、当前项高亮、祖先默认展开、其余按 `tree_expand_depth`）。
   - 内容区顶部的派生标题仅用于没有自身文章标题的页面：Markdown 文件页，以及由 Markdown README / `site.home` 提供正文的目录页隐藏该标题，直接按正文实际内容展示；代码、HTML、图片、二进制文件页、合并 `index.html` 的目录页和无正文目录页继续显示。`PageData.Title` 仍用于浏览器 `<title>`、搜索与 Agent 元数据，不改变 spec 003 的标题提取规则。
2. **CSS**：手写单文件 `_assets/site.css`，顶部集中定义 CSS 变量（颜色、字号、`--sidebar-width` 等）；`theme.vars` 在页面 `<head>` 内联 `:root { … }` 覆盖；支持 `prefers-color-scheme` 深色模式（同样走变量）。固定侧栏与浮动覆盖层使用定高 flex 导航，树级操作和搜索入口保留在顶部，仅根文件树列表占用剩余高度并滚动。chroma 样式表由 spec 004 的 `StylesCSS` 生成为 `_assets/chroma.css`（亮/暗两份，media query 切换）。Markdown 正文与目录 README 中，同级列表项留出适度间距，嵌套分组之间加大留白。正文的段落、引用、代码和表格使用一致的块间距。GFM 表格在自身容器内横向滚动；长 JSON、URL、token 可在单元格内断行，代码块限制最大宽度并保留内部滚动，且不得引起页面级横向溢出或压扁无关列。原始 HTML 表格与目录表格继续使用窄屏全局滚动兜底。
3. **增强 JS**：手写单文件 `_assets/site.js`（无框架、无打包器，目标 ~200 行）：
   - 文件树折叠状态持久化（sessionStorage，key 为目录路径）；
   - 文件树提供全部展开、全部折叠与定位当前文件操作；固定树与浮动树同步，批量更新按唯一路径持久化一次；
   - 树项目与面包屑对截断文本提供完整仓库相对路径的原生 tooltip 和无障碍名称；
   - 根文件树列表独立滚动并保持位置，操作与搜索区域不随树滚动；
   - pjax：拦截站内浏览页链接，fetch 目标页并替换内容区 / 顶栏 / TOC / 树高亮 ＋ history.pushState，失败回退整页跳转；
   - 站点新鲜度：按 spec 016 探测 `_assets/snapshot.json`；新快照只显示可访问更新提示和重新加载操作，网络失败静默降级。
   - 无 JS 时一切可读可导航（`<details>` 或默认展开态兜底）。
   - 图片与图表预览：Markdown 正文和目录 README 中，点击无链接图片或成功渲染的 Mermaid，或聚焦后按 Enter / 空格，打开同一个模态预览器。带链接的图片保持原有导航。初始适应窗口，支持按钮、滚轮、触控板、双指缩放、拖动平移和复位。按 Esc、点击空白处或关闭按钮返回原阅读位置。预览期间隔离页面快捷键。切页时关闭，返回后可重新打开。
   - 普通图片下载原文件，跨域图片受浏览器和源站权限限制。Mermaid 在浏览器内导出完整的独立 SVG 或默认 2 倍 PNG，超大图限制画布尺寸，导出失败时保留预览并提示。缩放与平移不改变导出范围。界面随站点语言和系统明暗主题变化，不依赖外部服务。
4. **Mermaid**：vendor `mermaid.min.js`（UMD 构建，版本写入文件头注释与 CHANGELOG）到 `_assets/`；仅 `HasMermaid` 的页面注入 `<script defer>` 与初始化调用。首次访问与站内切页使用相同的严格安全模式和系统明暗主题。流程图默认由 Mermaid 内置 ELK 布局，使用带圆角的正交连线，分支汇入时分开箭头。保留文档中的图表源码与自定义配色，图表容器背景透明，宽图可在容器内横向滚动。
5. **三级定制**：
   - `theme.vars` → 内联 `:root` 覆盖（site 层传入）；
   - `theme.css` → 复制该文件到 `_assets/custom.css` 并在 layout 末尾引入；
   - `theme.templates` → 目录中与内置同名的模板覆盖内置（`template.ParseFS` 后再 Parse 覆盖）。
6. **资源输出**：`Renderer.WriteAssets(outDir)` 把全部静态资源写到 `dist/_assets/`；页面对资源的引用一律相对路径（由 site 层传入的深度前缀计算）。

## 接口契约

```go
package theme

type Renderer struct{ /* 解析后的模板集 ＋ 资源 */ }

// overrideDir / customCSS 可为空；vars 为 theme.vars
func New(overrideDir, customCSS string, vars map[string]string) (*Renderer, error)

type DirEntry struct {
    Name, Path, Href, Kind string // Href 为相对当前目录页的链接
    Size                   int64
    LastCommit             *source.Commit
    IsDir                  bool
}

type Crumb struct {
    Label, Path, Href string // Path 为完整仓库相对路径；根为 "."
    Current           bool
}

type PageData struct {
    Title, SiteTitle string
    RelRoot          string   // 当前页到站点根的相对前缀，如 "../../"
    Breadcrumbs      []Crumb
    Tree             *TreeNode // 全树，含展开/高亮标记
    Kind             string    // markdown|html-embed|html-direct|code|image|binary|dir
    Body             template.HTML
    TOC              []render.TOCItem
    MirrorHref       string // 相对路径
    SourceHref       string // 源码子页或源码页返回渲染视图的相对路径；无则为空
    FileSize         int64  // 文件页原始大小；目录页为 0，信息面板隐藏
    RepoPath         string // 仓库相对路径，目录页为目录路径或空
    TOCPanel         string // floating|inline；floating 由 layout 渲染浮动面板
    KindLabel        string // 当前语言下的类型文案；空则由 theme 回退
    UI               map[string]string // zh/en 内置主题字符串表
    LastCommit       *source.Commit
    HasMermaid        bool
    NoIndex           bool
    HidePageTitle     bool
    SnapshotID       string        // 当前输出快照的不透明标识
    HeadExtra        template.HTML // rel=alternate 等，site 层拼装
    DirEntries       []DirEntry    // 仅目录页使用；由 dirlist 模板渲染子项表格
    Lang             string        // <html lang>，取 site.language，空则省略（v1 收尾接线，2026-07-05）
}

func (r *Renderer) Page(w io.Writer, d PageData) error
func (r *Renderer) WriteAssets(outDir string) error
```

## 边界与非目标

- 不做多主题内置（一套默认主题 ＋ 三级定制）；
- 不引入图标字体/外部字体（系统字体栈；文件类型图标用内联 SVG sprite）；
- 搜索 UI v1 不做（顶栏预留位置即可）。

## 验收

- 模板渲染单测：五种 Kind ＋ 目录页的 golden HTML；Markdown 与带 Markdown 正文的目录页不输出派生标题，其他文件页与目录页保留；vars 覆盖生效；模板覆盖生效；文件树批量操作与完整路径标注存在，且 `<summary>` 不含链接或按钮后代；主题 CSS 合同覆盖 GFM 表格的容器滚动、长内容断行、代码块边界与键盘焦点；
- 产物中无任何外部 origin 引用（配合 spec 005 自检）；
- 禁 JS 环境下手工验证树可导航、内容可读；
- 视觉验收：对本仓库构建，维护者认可默认主题观感（docu.md 级整洁度）；
- `gofmt` / `go vet` / `go test` 通过。
