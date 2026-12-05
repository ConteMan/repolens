# 003: Markdown 渲染管线（internal/render）

- 状态：已实现
- 关联：roadmap M2、ADR-002、ADR-003、[design/architecture.md](../design/architecture.md) 渲染管线一节

## 问题

把仓库内 Markdown 渲染为浏览页正文 HTML：GFM、TOC、标题锚点、front-matter、Mermaid，并在 AST 层把指向仓库内文件的相对链接改写为正确的站内路径。

## 行为

1. **goldmark 组装**：`yuin/goldmark` ＋ `extension.GFM` ＋ `go.abhg.dev/goldmark/anchor`（标题锚点）＋ `go.abhg.dev/goldmark/frontmatter` ＋ `go.abhg.dev/goldmark/toc`（提取 TOC 结构，不内联进正文，交模板渲染侧栏/页首）＋ `go.abhg.dev/goldmark/mermaid`（ClientRenderer 模式：输出 `<pre class="mermaid">`，脚本注入由 theme 层负责）。代码块经 chroma 高亮（与 spec 004 共用 highlighter）。GFM 表格由 NodeRenderer 在 `<table>` 外包裹可聚焦的 `.table-scroll` 区域，Header / Row / Cell 仍沿用 goldmark 默认渲染；不额外创建同名 `region` landmark。
   - 围栏代码块按作者标记的语言或别名在构建期高亮；未知或未标记语言按纯文本展示。浏览页悬停或键盘聚焦代码块操作时，在首行右侧显示原始语言标记及复制按钮，未标记时省略语言。工具与代码共用首行空间，显隐时首行位置和块高度稳定。触屏直接显示操作。复制保留代码中的缩进和换行，排除显示行号，并提示操作结果。启用 Mermaid 的图表继续按图表呈现。
   - 行内代码使用等宽字体、随主题切换的中性底色和细边框，跨行时每一段均保留边界。
2. **标题与 TOC**：`frontmatter_title: true` 时 front-matter 的 `title` 为页面标题，否则取首个 H1，再退化为文件名。TOC 仅在标题数 ≥ 阈值（默认 3）且 `toc: true` 时返回。标题 ID 由完整标题文本生成：先移除首尾 ASCII 空白，Unicode 字母、数字与组合标记保留并转小写，空白及 ASCII `-` / `_` 转为 `-`，其他标点与符号移除；结果为空时回退为 `heading`，同页重复 ID 依次追加 `-1`、`-2`。英文标题沿用 goldmark 的既有结果（如 `Document Heading` → `document-heading`），`5.6 广告` 生成 `56-广告`。标题元素 `id`、标题自链接、TOC `Anchor` 与搜索索引 `headings[].anchor` 必须复用同一个 ID。
   - 兼容策略：纯 ASCII 标题的既有 fragment 保持不变。旧版本为含非 ASCII 字符标题生成的缺损 fragment 不保留别名；该算法可能让多个不同标题退化为相同基础 ID（如 `heading-N`），无法在不产生重复 ID 或错误跳转的前提下提供可靠兼容。站点重新构建后，外部保存的此类旧 fragment 需要更新。
3. **链接改写**（ASTTransformer，作用于 Link 与 Image 节点）：
   - 跳过：含 scheme 的绝对 URL、`//` 开头、`#` 开头（页内锚点）、`mailto:` 等；
   - `/` 开头的绝对路径：保持不动（v1 不解释，文档声明）；
   - 相对路径：先与当前文件所在 repo 目录做 `path.Join` 归一化得到目标 repo 路径（越出仓库根的保持不动）；
   - 目标在内容集合中且**有浏览页**（由回调判定，见接口）：Link 改写为当前**浏览页**到目标**浏览页**的相对路径，fragment 保留；
   - 目标在内容集合中但无浏览页（二进制、超限、`render:false`）以及所有 Image：改写为当前浏览页到目标**镜像路径**的相对路径；
   - 目标不在内容集合中：保持不动。
   - 相对路径计算基准：当前页 URL 为 `view/<repo-path>`（文件页）；实现统一用一个 `relTo(fromURL, toURL string) string` 助手，配套充分测试。
4. **安全**：goldmark 默认不渲染原始 HTML；开启 `html.WithUnsafe()`——仓库内容本就是单租户可信内容（与镜像层直出 HTML 一致），文档中声明此立场。

## 接口契约

```go
package render

type MarkdownOptions struct {
    TOC bool; TOCMinHeadings int; Anchors bool
    Mermaid bool; FrontmatterTitle bool
}

type PageRef struct {
    Path string // 当前文件的 repo 相对路径
    // Resolve 判定目标 repo 路径的去向："view"（有浏览页）、
    // "mirror"（仅镜像）、""（不在内容集合，保持原样）
    Resolve func(target string) string
}

type TOCItem struct{ Title, Anchor string; Level int; Children []TOCItem }

type MarkdownResult struct {
    HTML       template.HTML
    Title      string
    TOC        []TOCItem
    HasMermaid bool
    Meta       map[string]any // front-matter 原文
}

func NewMarkdown() *Markdown // 组装一次，可并发复用
func (m *Markdown) Render(src []byte, ref PageRef, opts MarkdownOptions) (MarkdownResult, error)
```

`render` 不导入 `internal/config`，选项结构自持有；site 层负责 config → options 的映射。

## 边界与非目标

- 不解析、不修改用户的 `.html` 文件（ADR-001）；
- 数学公式（math）v1 Out，选项字段可预留但不实现；
- 不做渲染结果缓存（v1 全量构建）。

## 验收

- golden-file 测试：GFM 表格（含长 JSON、URL、token 与可聚焦滚动容器）/ 任务列表、TOC 提取、front-matter 标题、mermaid 代码块输出 `<pre class="mermaid">`、代码块高亮 class 存在；
- 标题 ID 测试覆盖英文兼容、`5.6 广告`、纯中文、混合语言、重复标题与空结果回退，并断言标题元素、自链接、TOC 与搜索索引使用相同 ID；
- 链接改写表驱动测试覆盖行为 3 的每一分支（含 fragment 保留、`../` 越根、图片 vs 链接、深层目录相对路径正确性）；
- 并发 Render 无 data race（`go test -race`）；
- `gofmt` / `go vet` / `go test` 通过。
