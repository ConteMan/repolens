package theme

import (
	"crypto/sha256"
	"embed"
	"encoding/json"
	"fmt"
	"html/template"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strings"

	"github.com/ConteMan/repolens/brand"
	"github.com/ConteMan/repolens/internal/render"
	"github.com/ConteMan/repolens/internal/source"
)

//go:embed templates/*.tmpl assets/site.css assets/site.js assets/mermaid.min.js
var embedded embed.FS

// Renderer owns the parsed template set and static theme resources.
type Renderer struct {
	assetVersion string
	templates    *template.Template
	customCSS    string
	hasCustomCSS bool
	vars         map[string]string
}

// Crumb is one breadcrumb item. Path is the complete repository-relative path
// ("." for root), while Href is already relative to the current page. Current
// marks the terminal crumb so templates can render it without a link.
type Crumb struct {
	Label   string
	Path    string
	Href    string
	Current bool
	Root    bool
}

// TreeNode is the file-tree shape consumed by the "tree" template. Href is
// already relative to the current page. Directories use Expanded for the
// current-path ancestors and Current when the directory page itself is active.
type TreeNode struct {
	Name     string
	Path     string
	Href     string
	Kind     string
	IsDir    bool
	Current  bool
	Expanded bool
	Children []*TreeNode
}

// DirEntry is one child row rendered by the "dirlist" template. Href is
// already relative to the current directory page.
type DirEntry struct {
	Name       string
	Path       string
	Href       string
	Kind       string
	Size       int64
	LastCommit *source.Commit
	IsDir      bool
}

type PageData struct {
	DirectoryFiles   string
	ContentWidth     string
	ContentAlign     string
	Title, SiteTitle string
	FaviconPath      string
	RelRoot          string
	TreePosition     string
	Breadcrumbs      []Crumb
	Tree             *TreeNode
	Kind             string
	KindLabel        string
	KindLabelKey     string
	Body             template.HTML
	TOC              []render.TOCItem
	MirrorHref       string
	SourceHref       string
	FileSize         int64
	RepoPath         string
	TOCPanel         string
	UI               map[string]string
	LastCommit       *source.Commit
	HasMermaid       bool
	NoIndex          bool
	HidePageTitle    bool
	SearchEnabled    bool
	SnapshotID       string
	HeadExtra        template.HTML
	DirEntries       []DirEntry
	// Lang is the configured site language. Empty defaults to Simplified Chinese.
	Lang string
	// Terms are the glossary entries referenced on this page, after
	// front-matter overrides, in first-appearance order.
	Terms []render.GlossaryTerm
}

// New creates a Renderer from built-in templates plus optional user overrides.
func New(overrideDir, customCSS string, vars map[string]string) (*Renderer, error) {
	tpl, err := template.New("layout").Funcs(template.FuncMap{
		"shortHash":      shortHash,
		"shortHash7":     shortHash7,
		"formatDate":     formatDate,
		"formatInfoDate": formatInfoDate,
		"formatSize":     formatSize,
		"iconName":       iconName,
		"baseName":       pathBase,
	}).ParseFS(embedded, "templates/*.tmpl")
	if err != nil {
		return nil, err
	}
	if overrideDir != "" {
		if err := applyOverrides(tpl, overrideDir); err != nil {
			return nil, err
		}
	}

	hash := sha256.New()
	for _, name := range []string{"site.js", "site.css"} {
		data, err := embeddedAsset(name)
		if err != nil {
			return nil, err
		}
		hash.Write(data)
	}
	copiedVars := make(map[string]string, len(vars))
	for k, v := range vars {
		copiedVars[k] = v
	}
	return &Renderer{
		assetVersion: fmt.Sprintf("%x", hash.Sum(nil)[:8]),
		templates:    tpl,
		customCSS:    customCSS,
		hasCustomCSS: customCSS != "",
		vars:         copiedVars,
	}, nil
}

func (r *Renderer) Page(w io.Writer, d PageData) error {
	view := struct {
		PageData
		AssetVersion string
		VarsCSS      template.CSS
		HasCustomCSS bool
	}{
		PageData:     fillPageDefaults(d),
		AssetVersion: r.assetVersion,
		VarsCSS:      template.CSS(r.varsCSS()),
		HasCustomCSS: r.hasCustomCSS,
	}
	return r.templates.ExecuteTemplate(w, "layout", view)
}

// RootIndex renders the standalone redirect without loading the browser theme assets.
func (r *Renderer) RootIndex(w io.Writer, d PageData) error {
	view := struct {
		PageData
		Mark template.HTML
	}{
		PageData: fillPageDefaults(d),
		Mark:     template.HTML(brand.MarkSVG),
	}
	return r.templates.ExecuteTemplate(w, "root-index", view)
}

func fillPageDefaults(d PageData) PageData {
	if d.FaviconPath == "" {
		d.FaviconPath = "_assets/favicon.svg"
	}
	if d.DirectoryFiles == "" {
		d.DirectoryFiles = "auto"
	}
	if d.ContentWidth == "" {
		d.ContentWidth = "standard"
	}
	if d.ContentAlign == "" {
		d.ContentAlign = "left"
	}
	if d.TreePosition == "" {
		d.TreePosition = "left"
	}
	if d.TOCPanel == "" {
		d.TOCPanel = "floating"
	}
	if d.Lang == "" {
		d.Lang = "zh-CN"
	}
	if d.UI == nil {
		d.UI = UIStrings(d.Lang)
	}
	if d.KindLabel == "" {
		d.KindLabelKey = kindLabelKey(d.Kind)
		d.KindLabel = d.UI[d.KindLabelKey]
		if d.KindLabel == "" {
			d.KindLabel = d.Kind
		}
	}
	return d
}

func (r *Renderer) WriteAssets(outDir string) error {
	assetsDir := filepath.Join(outDir, "_assets")
	if err := os.MkdirAll(assetsDir, 0o755); err != nil {
		return err
	}
	for _, name := range []string{"site.css", "site.js", "mermaid.min.js"} {
		data, err := embeddedAsset(name)
		if err != nil {
			return err
		}
		if err := os.WriteFile(filepath.Join(assetsDir, name), data, 0o644); err != nil {
			return err
		}
	}

	if err := os.WriteFile(filepath.Join(assetsDir, "favicon.svg"), brand.FaviconSVG, 0o644); err != nil {
		return err
	}

	chromaCSS, err := chromaCSS()
	if err != nil {
		return err
	}
	if err := os.WriteFile(filepath.Join(assetsDir, "chroma.css"), []byte(chromaCSS), 0o644); err != nil {
		return err
	}
	if r.customCSS != "" {
		data, err := os.ReadFile(r.customCSS)
		if err != nil {
			return err
		}
		if err := os.WriteFile(filepath.Join(assetsDir, "custom.css"), data, 0o644); err != nil {
			return err
		}
	}
	return nil
}

func embeddedAsset(name string) ([]byte, error) {
	data, err := fs.ReadFile(embedded, "assets/"+name)
	if err != nil {
		return nil, err
	}
	if name == "site.js" {
		translations, err := json.Marshal(map[string]map[string]string{"zh-CN": uiZH, "en": uiEN})
		if err != nil {
			return nil, err
		}
		data = []byte(strings.Replace(string(data), "/* REPOLENS_UI_STRINGS */ {}", string(translations), 1))
	}
	return data, nil
}

func chromaCSS() (string, error) {
	light, err := render.StylesCSS("github")
	if err != nil {
		return "", err
	}
	dark, err := render.StylesCSS("github-dark")
	if err != nil {
		return "", err
	}
	return light + "\n@media (prefers-color-scheme: dark) {\n" + dark + "\n}\n", nil
}

func applyOverrides(tpl *template.Template, dir string) error {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return err
	}
	sort.Slice(entries, func(i, j int) bool { return entries[i].Name() < entries[j].Name() })
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		name := strings.TrimSuffix(entry.Name(), filepath.Ext(entry.Name()))
		switch name {
		case "layout", "page", "dirlist", "tree":
		default:
			continue
		}
		data, err := os.ReadFile(filepath.Join(dir, entry.Name()))
		if err != nil {
			return err
		}
		text := string(data)
		if !strings.Contains(text, "{{define") {
			text = `{{define "` + name + `"}}` + text + `{{end}}`
		}
		if _, err := tpl.Parse(text); err != nil {
			return err
		}
	}
	return nil
}

func (r *Renderer) varsCSS() string {
	if len(r.vars) == 0 {
		return ""
	}
	keys := make([]string, 0, len(r.vars))
	for key := range r.vars {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	var b strings.Builder
	b.WriteString(":root{")
	for _, key := range keys {
		b.WriteString("--")
		b.WriteString(key)
		b.WriteByte(':')
		b.WriteString(r.vars[key])
		b.WriteByte(';')
	}
	b.WriteByte('}')
	return b.String()
}

func shortHash(hash string) string {
	if len(hash) <= 12 {
		return hash
	}
	return hash[:12]
}

func shortHash7(hash string) string {
	if len(hash) <= 7 {
		return hash
	}
	return hash[:7]
}

func formatDate(commit *source.Commit) string {
	if commit == nil {
		return ""
	}
	return commit.Time.Format("2006-01-02")
}

func formatInfoDate(commit *source.Commit) string {
	if commit == nil {
		return ""
	}
	return commit.Time.Format("2006-01-02 15:04")
}

func formatSize(size int64, isDir bool) string {
	if isDir {
		return "-"
	}
	if size < 1024 {
		return fmt.Sprintf("%d B", size)
	}
	units := []string{"KiB", "MiB", "GiB", "TiB"}
	value := float64(size)
	for _, unit := range units {
		value = value / 1024
		if value < 1024 {
			return fmt.Sprintf("%.1f %s", value, unit)
		}
	}
	return fmt.Sprintf("%.1f PiB", value/1024)
}

func iconName(kind string, isDir bool) string {
	if isDir || kind == "dir" {
		return "folder"
	}
	switch kind {
	case "markdown", "markdown-source":
		return "markdown"
	case "html", "html-embed", "html-direct", "html-source":
		return "html"
	case "code":
		return "code"
	case "image":
		return "image"
	case "binary":
		return "binary"
	default:
		return "file"
	}
}

func pathBase(p string) string {
	if p == "" {
		return ""
	}
	return path.Base(p)
}

// UIStrings returns built-in theme UI strings for site.language. Chinese
// variants use zh; every other language falls back to English.
func UIStrings(lang string) map[string]string {
	source := uiEN
	if lang == "" || strings.HasPrefix(strings.ToLower(lang), "zh") {
		source = uiZH
	}
	out := make(map[string]string, len(source))
	for key, value := range source {
		out[key] = value
	}
	return out
}

func kindLabelKey(kind string) string {
	switch kind {
	case "markdown":
		return "kind_markdown"
	case "markdown-source":
		return "kind_markdown_source"
	case "html", "html-embed", "html-direct":
		return "kind_html"
	case "html-source":
		return "kind_html_source"
	case "code":
		return "kind_code"
	case "image":
		return "kind_image"
	case "binary":
		return "kind_binary"
	case "dir":
		return "kind_dir"
	default:
		return ""
	}
}

var uiZH = map[string]string{
	"root_crumb":       "根目录",
	"language":         "界面语言",
	"language_current": "简体中文",
	"language_code":    "zh-CN",
	"breadcrumbs":      "面包屑导航",
	"layout":           "布局",
	"layout_width":     "正文宽度",
	"layout_align":     "正文对齐",
	"width_standard":   "标准",
	"align_left":       "靠左",
	"align_center":     "居中",
	"align_right":      "靠右",
	"layout_reset":     "恢复默认",
	"layout_restored":  "已恢复默认布局",
	"path_copied":      "路径已复制",
	"copy_code":        "复制代码",
	"copy_hash":        "复制完整哈希",
	"hash_copied":      "哈希已复制",
	"hash_copy_failed": "复制哈希失败",
	"expand_commit":    "展开提交说明",
	"collapse_commit":  "收起提交说明",
	"code_copied":      "代码已复制",
	"code_copy_failed": "复制失败，请手动复制代码",
	"copy_failed":      "复制失败，请手动复制路径",

	"open_full_screen":     "全屏打开",
	"open_html":            "打开 HTML 文件",
	"open_image":           "打开图片",
	"html_preview":         "HTML 预览",
	"bytes":                "%s 字节",
	"loading_site":         "正在加载…",
	"open_site":            "打开站点",
	"not_found":            "页面不存在",
	"not_found_hint":       "你访问的路径在本站没有对应内容，可能来自指向仓库之外的链接。",
	"dir_files":            "目录文件（%s）",
	"dir_name":             "名称",
	"dir_updated":          "更新时间",
	"dir_empty":            "没有文件",
	"tree":                 "文件树",
	"tree_title":           "文件树（收起/浮出）",
	"tree_actions":         "文件树操作",
	"tree_expand_all":      "全部展开",
	"tree_collapse_all":    "全部折叠",
	"tree_locate_current":  "定位当前文件",
	"tree_resize":          "调整文件树宽度",
	"pin_tree":             "固定",
	"pin_tree_title":       "固定为侧栏",
	"back":                 "后退",
	"forward":              "前进",
	"toc":                  "本页目录",
	"toc_title":            "目录面板",
	"zoom_out":             "缩小",
	"zoom_in":              "放大",
	"viewer_title":         "图片与图表预览",
	"viewer_open":          "打开预览",
	"viewer_fit":           "适应窗口",
	"viewer_close":         "关闭预览",
	"viewer_original":      "下载原图",
	"viewer_svg":           "下载 SVG",
	"viewer_png":           "下载 PNG",
	"viewer_error":         "无法下载，请尝试在浏览器中另存原图。",
	"viewer_png_error":     "PNG 导出失败，请尝试下载 SVG。",
	"width":                "布局宽度",
	"width_narrow":         "窄栏",
	"width_default":        "默认",
	"width_full":           "全宽",
	"info":                 "页面信息",
	"path":                 "路径",
	"type":                 "类型",
	"size":                 "大小",
	"last_updated":         "最后更新",
	"commit":               "Commit",
	"view_raw":             "查看原始文件",
	"copy_path":            "复制路径",
	"copied":               "已复制路径",
	"source":               "查看源码",
	"return_rendered":      "返回渲染视图",
	"download":             "下载",
	"download_raw":         "原始文件",
	"search":               "搜索（/）",
	"search_label":         "站内搜索",
	"search_placeholder":   "输入关键词…",
	"tree_filter":          "筛选文件名",
	"tree_filter_clear":    "清除文件筛选",
	"tree_filter_empty":    "没有匹配的文件",
	"search_intro":         "按文件名或章节标题查找",
	"search_empty":         "无匹配结果",
	"search_unavailable":   "搜索不可用",
	"search_files":         "文件",
	"search_headings":      "章节",
	"search_select":        "选择",
	"search_open":          "跳转",
	"search_escape":        "关闭",
	"snapshot_update":      "此站点已有新版本。",
	"snapshot_reload":      "重新加载",
	"kind_markdown":        "Markdown",
	"kind_markdown_source": "Markdown 源码",
	"kind_html":            "HTML",
	"kind_html_source":     "HTML 源码",
	"kind_code":            "代码",
	"kind_image":           "图片",
	"kind_binary":          "二进制",
	"kind_dir":             "目录",
	"glossary":             "术语",
	"glossary_term_label":  "%s（术语，查看解释）",
	"glossary_fab":         "本页术语",
	"glossary_index":       "本页术语",
	"glossary_back":        "返回列表",
	"glossary_close":       "关闭",
	"glossary_summary":     "通用含义",
	"glossary_page":        "本文语境",
	"glossary_warning":     "注意",
	"glossary_source":      "来源",
}

var uiEN = map[string]string{
	"root_crumb":       "root",
	"language":         "Interface language",
	"language_current": "English",
	"language_code":    "en",
	"breadcrumbs":      "Breadcrumbs",
	"layout":           "Layout",
	"layout_width":     "Content width",
	"layout_align":     "Content alignment",
	"width_standard":   "Standard",
	"align_left":       "Left",
	"align_center":     "Center",
	"align_right":      "Right",
	"layout_reset":     "Reset to defaults",
	"layout_restored":  "Default layout restored",
	"path_copied":      "Path copied",
	"copy_code":        "Copy code",
	"copy_hash":        "Copy full hash",
	"hash_copied":      "Commit hash copied",
	"hash_copy_failed": "Could not copy commit hash",
	"expand_commit":    "Expand commit message",
	"collapse_commit":  "Collapse commit message",
	"code_copied":      "Code copied",
	"code_copy_failed": "Copy failed. Copy the code manually.",
	"copy_failed":      "Copy failed. Copy the path manually.",

	"open_full_screen":     "Open full screen",
	"open_html":            "Open HTML file",
	"open_image":           "Open image",
	"html_preview":         "HTML preview",
	"bytes":                "%s bytes",
	"loading_site":         "Loading…",
	"open_site":            "Open site",
	"not_found":            "Page not found",
	"not_found_hint":       "This path has no content on this site. The link may point outside the repository.",
	"dir_files":            "Directory files (%s)",
	"dir_name":             "Name",
	"dir_updated":          "Updated",
	"dir_empty":            "No files",
	"tree":                 "Repository tree",
	"tree_title":           "Repository tree",
	"tree_actions":         "Repository tree actions",
	"tree_expand_all":      "Expand all",
	"tree_collapse_all":    "Collapse all",
	"tree_locate_current":  "Locate current file",
	"tree_resize":          "Resize repository tree",
	"pin_tree":             "Pin",
	"pin_tree_title":       "Pin as sidebar",
	"back":                 "Back",
	"forward":              "Forward",
	"toc":                  "On this page",
	"toc_title":            "Table of contents",
	"zoom_out":             "Zoom out",
	"zoom_in":              "Zoom in",
	"viewer_title":         "Image and diagram viewer",
	"viewer_open":          "Open preview",
	"viewer_fit":           "Fit to window",
	"viewer_close":         "Close preview",
	"viewer_original":      "Download original",
	"viewer_svg":           "Download SVG",
	"viewer_png":           "Download PNG",
	"viewer_error":         "Download failed. Try saving the original image in your browser.",
	"viewer_png_error":     "PNG export failed. Try downloading the SVG.",
	"width":                "Layout width",
	"width_narrow":         "Narrow",
	"width_default":        "Default",
	"width_full":           "Full",
	"info":                 "Page information",
	"path":                 "Path",
	"type":                 "Type",
	"size":                 "Size",
	"last_updated":         "Last updated",
	"commit":               "Commit",
	"view_raw":             "View raw file",
	"copy_path":            "Copy path",
	"copied":               "Path copied",
	"source":               "View source",
	"return_rendered":      "Back to rendered view",
	"download":             "Download",
	"download_raw":         "Raw file",
	"search":               "Search (/)",
	"search_label":         "Site search",
	"search_placeholder":   "Enter a keyword…",
	"tree_filter":          "Filter by filename",
	"tree_filter_clear":    "Clear file filter",
	"tree_filter_empty":    "No matching files",
	"search_intro":         "Find a file or section by name",
	"search_empty":         "No matching results",
	"search_unavailable":   "Search unavailable",
	"search_files":         "Files",
	"search_headings":      "Headings",
	"search_select":        "Select",
	"search_open":          "Open",
	"search_escape":        "Close",
	"snapshot_update":      "A newer version of this site is available.",
	"snapshot_reload":      "Reload",
	"kind_markdown":        "Markdown",
	"kind_markdown_source": "Markdown source",
	"kind_html":            "HTML",
	"kind_html_source":     "HTML source",
	"kind_code":            "Code",
	"kind_image":           "Image",
	"kind_binary":          "Binary",
	"kind_dir":             "Directory",
	"glossary":             "Glossary",
	"glossary_term_label":  "%s (term, view definition)",
	"glossary_fab":         "Terms on this page",
	"glossary_index":       "Terms on this page",
	"glossary_back":        "Back to list",
	"glossary_close":       "Close",
	"glossary_summary":     "General meaning",
	"glossary_page":        "In this page",
	"glossary_warning":     "Note",
	"glossary_source":      "Source",
}
