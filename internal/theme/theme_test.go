package theme

import (
	"bytes"
	"html/template"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/ConteMan/repolens/internal/render"
	"github.com/ConteMan/repolens/internal/source"
)

func TestPageKindsRender(t *testing.T) {
	t.Parallel()

	renderer := newRendererWithLayout(t, `{{template "page" .}}`)
	for _, tc := range []struct {
		name string
		kind string
		body string
		want string
	}{
		{name: "markdown", kind: "markdown", body: "<p>Markdown</p>", want: `class="page page-markdown"`},
		{name: "html embed", kind: "html-embed", body: `<iframe class="html-preview"></iframe>`, want: `class="page page-html-embed"`},
		{name: "html direct", kind: "html-direct", body: `<div class="toolbar"></div>`, want: `class="page page-html-direct"`},
		{name: "code", kind: "code", body: `<pre class="chroma"></pre>`, want: `class="page page-code"`},
		{name: "image", kind: "image", body: `<img class="preview" alt="">`, want: `class="page page-image"`},
		{name: "binary", kind: "binary", body: `<a download>Download</a>`, want: `class="page page-binary"`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var out bytes.Buffer
			err := renderer.Page(&out, PageData{
				Title:     tc.name,
				SiteTitle: "test",
				Kind:      tc.kind,
				Body:      html(tc.body),
			})
			if err != nil {
				t.Fatalf("Page() error = %v", err)
			}
			if !strings.Contains(out.String(), tc.want) {
				t.Fatalf("output missing %q\n%s", tc.want, out.String())
			}
			assertGoldenCompact(t, "kind_"+tc.kind+".golden.html", out.String())
		})
	}
}

func TestDerivedPageTitleVisibility(t *testing.T) {
	t.Parallel()

	renderer, err := New("", "", nil)
	if err != nil {
		t.Fatalf("New() error = %v", err)
	}

	for _, tc := range []struct {
		name          string
		kind          string
		body          string
		hidePageTitle bool
		wantHeading   string
	}{
		{name: "markdown", kind: "markdown", body: `<h1 id="article">Article</h1>`, hidePageTitle: true, wantHeading: "Article"},
		{name: "directory readme", kind: "dir", body: `<h1 id="readme">README</h1>`, hidePageTitle: true, wantHeading: "README"},
		{name: "code", kind: "code", body: `<pre>code</pre>`, wantHeading: "Derived"},
		{name: "directory listing", kind: "dir", wantHeading: "Derived"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var out bytes.Buffer
			err := renderer.Page(&out, PageData{
				Title:         "Derived",
				SiteTitle:     "test",
				Kind:          tc.kind,
				Body:          html(tc.body),
				HidePageTitle: tc.hidePageTitle,
			})
			if err != nil {
				t.Fatalf("Page() error = %v", err)
			}
			got := out.String()
			if !strings.Contains(got, `<title>Derived - test</title>`) {
				t.Fatalf("browser title missing\n%s", got)
			}
			if gotCount := strings.Count(got, "<h1"); gotCount != 1 {
				t.Fatalf("h1 count = %d, want 1\n%s", gotCount, got)
			}
			if !strings.Contains(got, ">"+tc.wantHeading+"</h1>") {
				t.Fatalf("visible heading %q missing\n%s", tc.wantHeading, got)
			}
		})
	}
}

func TestDirectoryDisclosureDefaults(t *testing.T) {
	renderer := newRendererWithLayout(t, `{{template "page" .}}`)
	for _, mode := range []string{"auto", "expanded", "collapsed"} {
		for _, body := range []template.HTML{"", "<p>Intro</p>"} {
			var out bytes.Buffer
			err := renderer.Page(&out, PageData{Kind: "dir", DirectoryFiles: mode, Body: body, Lang: "zh-CN"})
			if err != nil {
				t.Fatal(err)
			}
			wantOpen := mode == "expanded" || (mode == "auto" && body == "")
			gotOpen := strings.Contains(out.String(), `<details class="dir-list" open>`)
			if gotOpen != wantOpen || !strings.Contains(out.String(), "目录文件（0）") || !strings.Contains(out.String(), "没有文件") {
				t.Errorf("mode=%q body=%q: unexpected directory disclosure: %s", mode, body, out.String())
			}
		}
	}
}

func TestDirlistGoldenHTML(t *testing.T) {
	t.Parallel()

	renderer := newRendererWithLayout(t, `{{template "page" .}}`)
	var out bytes.Buffer
	err := renderer.Page(&out, PageData{
		Title:     "docs",
		SiteTitle: "test",
		Kind:      "dir",
		Body:      html("<p>Intro</p>"),
		DirEntries: []DirEntry{
			{Name: "guides", Href: "guides/", Kind: "dir", IsDir: true},
			{
				Name:       "README.md",
				Href:       "README.md/",
				Kind:       "markdown",
				Size:       1536,
				LastCommit: &source.Commit{Hash: "0123456789abcdef", Time: time.Date(2026, 7, 4, 10, 0, 0, 0, time.UTC)},
			},
		},
	})
	if err != nil {
		t.Fatalf("Page() error = %v", err)
	}
	assertGoldenCompact(t, "dirlist.golden.html", out.String())
}

func TestVarsCustomCSSAndMermaidInjection(t *testing.T) {
	t.Parallel()

	customCSS := filepath.Join(t.TempDir(), "theme.css")
	if err := os.WriteFile(customCSS, []byte(".custom{color:red}\n"), 0o644); err != nil {
		t.Fatalf("write custom css: %v", err)
	}
	renderer, err := New("", customCSS, map[string]string{
		"sidebar-width": "340px",
		"accent":        "#c2410c",
	})
	if err != nil {
		t.Fatalf("New() error = %v", err)
	}

	var out bytes.Buffer
	if err := renderer.Page(&out, PageData{Title: "x", SiteTitle: "test", Kind: "markdown"}); err != nil {
		t.Fatalf("Page() error = %v", err)
	}
	got := out.String()
	if !strings.Contains(got, `<style>:root{--accent:#c2410c;--sidebar-width:340px;}</style>`) {
		t.Fatalf("vars CSS missing or unsorted\n%s", got)
	}
	if !strings.Contains(got, `_assets/custom.css`) {
		t.Fatalf("custom CSS link missing\n%s", got)
	}
	if strings.Contains(got, `mermaid.min.js`) {
		t.Fatalf("mermaid script injected without HasMermaid\n%s", got)
	}

	out.Reset()
	if err := renderer.Page(&out, PageData{Title: "x", SiteTitle: "test", Kind: "markdown", HasMermaid: true}); err != nil {
		t.Fatalf("Page() with mermaid error = %v", err)
	}
	if !strings.Contains(out.String(), `_assets/mermaid.min.js`) {
		t.Fatalf("mermaid script missing when HasMermaid=true\n%s", out.String())
	}
}

func TestHybridTreeLayoutRendering(t *testing.T) {
	t.Parallel()

	renderer, err := New("", "", nil)
	if err != nil {
		t.Fatalf("New() error = %v", err)
	}

	var out bytes.Buffer
	err = renderer.Page(&out, PageData{
		Title:         "guide.md",
		SiteTitle:     "test",
		RelRoot:       "../../",
		Kind:          "markdown",
		Body:          html("<p>Guide</p>"),
		SearchEnabled: true,
		Tree: &TreeNode{IsDir: true, Children: []*TreeNode{
			{
				Name:     "docs",
				Path:     "docs",
				Href:     "../",
				Kind:     "dir",
				IsDir:    true,
				Expanded: true,
				Children: []*TreeNode{
					{Name: "guide.md", Path: "docs/guide.md", Href: ".", Kind: "markdown", Current: true},
				},
			},
		}},
	})
	if err != nil {
		t.Fatalf("Page() error = %v", err)
	}
	got := out.String()

	for _, want := range []string{
		`<div class="tb-group js-only">`,
		`<button class="tb-btn" id="btn-tree" type="button"`,
		`<button class="tb-btn" id="btn-back" type="button"`,
		`<button class="tb-btn" id="btn-fwd" type="button"`,
		`<nav class="tb-crumbs" data-i18n-aria-label="breadcrumbs" aria-label="面包屑导航">`,
		`<button class="tb-btn js-only" id="btn-zoom-out" type="button"`,
		`<span class="zoom-readout js-only" id="zoom-readout">100%</span>`,
		`<button class="tb-btn preference-toggle" id="btn-layout" type="button" aria-expanded="false" aria-controls="layout-menu"`,
		`data-width="standard" data-align="left"`,
		`name="layout-width" value="standard" checked`,
		`name="layout-align" value="left" checked`,
		`<span class="info-wrap js-only" id="info-wrap">`,
		`<button class="tb-btn js-only" id="btn-search" type="button"`,
		`<div class="search-modal" id="search-modal" role="dialog" data-i18n-aria-label="search_label" aria-label="站内搜索"`,
		`<use href="#icon-tree"></use>`,
		`<nav class="tree-nav" id="tree-src" data-i18n-aria-label="tree" aria-label="文件树">`,
		`<div class="sidebar-resizer js-only" id="sidebar-resizer" role="separator" data-i18n-aria-label="tree_resize" aria-label="调整文件树宽度" aria-orientation="vertical" aria-valuemin="220" aria-valuemax="520" aria-valuenow="300" tabindex="0"></div>`,
		`data-tree-filter-input data-i18n-aria-label="tree_filter" aria-label="筛选文件名"`,
		`<ul class="tree" data-tree-scroll>`,
		`<div class="tree-actions js-only" role="group" data-i18n-aria-label="tree_actions" aria-label="文件树操作">`,
		`data-tree-action="expand" data-i18n-title="tree_expand_all" title="全部展开" data-i18n-aria-label="tree_expand_all" aria-label="全部展开"`,
		`data-tree-action="collapse" data-i18n-title="tree_collapse_all" title="全部折叠" data-i18n-aria-label="tree_collapse_all" aria-label="全部折叠"`,
		`data-tree-action="locate" data-i18n-title="tree_locate_current" title="定位当前文件" data-i18n-aria-label="tree_locate_current" aria-label="定位当前文件"`,
		`<span class="tree-chevron" aria-hidden="true"></span>`,
		`<div class="scrim" id="scrim" aria-hidden="true"></div>`,
		`<div class="overlay" id="tree-overlay" role="dialog" data-i18n-aria-label="tree" aria-label="文件树">`,
		`<nav class="overlay-tree" id="overlay-tree" data-i18n-aria-label="tree" aria-label="文件树"></nav>`,
		`<button class="tb-btn" id="btn-pin-tree" type="button"`,
		`<details data-tree-path="docs" open>`,
		`<summary title="docs" aria-label="docs">`,
		`<a class="tree-dir" href="../" title="docs" aria-label="docs">`,
		`title="docs/guide.md" aria-label="docs/guide.md"`,
		`<symbol id="icon-markdown" viewBox="0 0 16 16"><path d="M3 1.5h6.5L13 5v9.5H3z"/><path d="M9.5 1.5V5H13"/><path d="M5.3 8.2h5.4M5.3 10.7h5.4"/></symbol>`,
	} {
		if !strings.Contains(got, want) {
			t.Fatalf("output missing %q\n%s", want, got)
		}
	}
	if strings.Contains(got, `data-tree="collapsed"`) || strings.Contains(got, `data-tree-mode="floating"`) {
		t.Fatalf("no-JS fallback should render the fixed sidebar by default\n%s", got)
	}
}

func TestTreeSummaryHasNoInteractiveDescendants(t *testing.T) {
	t.Parallel()

	renderer, err := New("", "", nil)
	if err != nil {
		t.Fatalf("New() error = %v", err)
	}
	var out bytes.Buffer
	err = renderer.Page(&out, PageData{
		Title:     "guide.md",
		SiteTitle: "test",
		Kind:      "markdown",
		Tree: &TreeNode{IsDir: true, Children: []*TreeNode{{
			Name:  "docs",
			Path:  "docs",
			Href:  "../",
			Kind:  "dir",
			IsDir: true,
			Children: []*TreeNode{{
				Name: "guide.md", Path: "docs/guide.md", Href: ".", Kind: "markdown",
			}},
		}}},
	})
	if err != nil {
		t.Fatalf("Page() error = %v", err)
	}

	got := out.String()
	summaries := regexp.MustCompile(`(?s)<summary\b[^>]*>.*?</summary>`).FindAllString(got, -1)
	if len(summaries) == 0 {
		t.Fatalf("output missing summary\n%s", got)
	}
	for _, summary := range summaries {
		if strings.Contains(summary, "<a ") || strings.Contains(summary, "<button") {
			t.Fatalf("summary contains an interactive descendant: %s", summary)
		}
	}
	for _, want := range []string{
		`<summary title="docs" aria-label="docs">`,
		`</a>
  <details data-tree-path="docs"`,
		`<a class="tree-dir" href="../" title="docs" aria-label="docs">`,
	} {
		if !strings.Contains(got, want) {
			t.Fatalf("output missing %q\n%s", want, got)
		}
	}
}

func TestTreePositionRendering(t *testing.T) {
	t.Parallel()

	renderer, err := New("", "", nil)
	if err != nil {
		t.Fatalf("New() error = %v", err)
	}

	for _, tc := range []struct {
		name         string
		treePosition string
		want         string
	}{
		{name: "default", want: `data-tree-position="left"`},
		{name: "right", treePosition: "right", want: `data-tree-position="right"`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var out bytes.Buffer
			err := renderer.Page(&out, PageData{
				Title:        "guide.md",
				SiteTitle:    "test",
				Kind:         "markdown",
				TreePosition: tc.treePosition,
			})
			if err != nil {
				t.Fatalf("Page() error = %v", err)
			}
			if !strings.Contains(out.String(), tc.want) {
				t.Fatalf("output missing %q\n%s", tc.want, out.String())
			}
		})
	}
}

func TestHybridTreeAssetsExposeContract(t *testing.T) {
	t.Parallel()

	renderer, err := New("", "", nil)
	if err != nil {
		t.Fatalf("New() error = %v", err)
	}
	outDir := t.TempDir()
	if err := renderer.WriteAssets(outDir); err != nil {
		t.Fatalf("WriteAssets() error = %v", err)
	}

	css := readTestOutput(t, outDir, "_assets/site.css")
	for _, want := range []string{
		`.tree-chevron`,
		`.tree-dir`,
		`.tree-actions`,
		`.tree-action:focus-visible`,
		`.tree-nav > .tree`,
		`.overlay-tree > .tree`,
		`border-right: 1.6px solid var(--muted);`,
		`body[data-tree="collapsed"] .sidebar`,
		`body[data-tree-mode="floating"] .sidebar`,
		`body[data-tree-position="right"] .shell`,
		`body[data-tree-position="right"] .sidebar`,
		`body[data-tree-position="right"] .overlay`,
		`.sidebar-resizer {`,
		`left: calc(var(--sidebar-effective-width) - 12px);`,
		`width: 24px;`,
		`touch-action: none;`,
		`.sidebar-resizer:focus-visible`,
		`body[data-sidebar-resizing="true"] .shell`,
		`@media (forced-colors: active)`,
		`.scrim`,
		`.overlay`,
		`body[data-overlay="open"] .overlay`,
		`.tb-crumbs`,
		`.toc-panel`,
		`body[data-width="narrow"] .content`,
		`.info-panel`,
		`.dl-menu`,
		`.search-modal`,
		`body[data-search="open"] .scrim`,
		`.search-item mark`,
		`.snapshot-notice {`,
		`.snapshot-notice[hidden]`,
		`.snapshot-notice button:focus-visible`,
	} {
		if !strings.Contains(css, want) {
			t.Fatalf("site.css missing %q\n%s", want, css)
		}
	}

	js := readTestOutput(t, outDir, "_assets/site.js")
	for _, want := range []string{
		`var treePreferenceKey = "repolens:tree:preference";`,
		`var sidebarStoragePrefix = "repolens:sidebar-width:v1:";`,
		`function sidebarStorageKey()`,
		`Math.floor(Math.min(sidebarMaxWidth, window.innerWidth * viewportLimit))`,
		`resizer.setPointerCapture(event.pointerId);`,
		`resizer.addEventListener("pointercancel"`,
		`event.key === "Home"`,
		`event.key === "End"`,
		`event.key === "ArrowLeft"`,
		`localRemove(sidebarStorageKey());`,
		`storageGet("localStorage", key)`,
		`window.matchMedia("(max-width: 1023px)")`,
		`overlayTree.innerHTML = treeSource.innerHTML;`,
		`event.key === "Escape"`,
		`sessionSet(keyFor(detail), detail.open ? "open" : "closed");`,
		`detail.getAttribute("data-tree-bulk-state") === state`,
		`sessionSet(statePrefix + path, state);`,
		`target.scrollIntoView({ block: "nearest" });`,
		`sessionSet(scrollKey, String(container.scrollTop));`,
		`window.fetch(url.href, { credentials: "same-origin" })`,
		`window.history.pushState({ pjax: true }, "", url.href);`,
		`navigator.clipboard.writeText(text)`,
		`window.fetch(modal.getAttribute("data-search-src"), { credentials: "same-origin" })`,
		`markText(label, item.label, query);`,
		`var snapshotCheckInterval = 60000;`,
		`url.searchParams.set("repolens-check", String(Date.now()));`,
		`cache: "no-store"`,
		`document.addEventListener("visibilitychange"`,
		`window.addEventListener("online", checkSnapshot);`,
		`window.location.reload();`,
	} {
		if !strings.Contains(js, want) {
			t.Fatalf("site.js missing %q\n%s", want, js)
		}
	}
}

func TestSnapshotFreshnessPageDataAndStrings(t *testing.T) {
	t.Parallel()

	renderer, err := New("", "", nil)
	if err != nil {
		t.Fatalf("New() error = %v", err)
	}
	var out bytes.Buffer
	err = renderer.Page(&out, PageData{
		Title:      "snapshot",
		SiteTitle:  "test",
		Kind:       "dir",
		RelRoot:    "../../../",
		Lang:       "zh-CN",
		SnapshotID: "0123456789abcdef0123456789abcdef",
	})
	if err != nil {
		t.Fatalf("Page() error = %v", err)
	}
	html := out.String()
	for _, want := range []string{
		`data-snapshot-id="0123456789abcdef0123456789abcdef"`,
		`data-snapshot-src="../../../_assets/snapshot.json"`,
		`id="snapshot-notice" role="status" aria-live="polite" aria-atomic="true" hidden`,
		`此站点已有新版本。`,
		`id="snapshot-reload" type="button" data-i18n="snapshot_reload">重新加载</button>`,
	} {
		if !strings.Contains(html, want) {
			t.Fatalf("snapshot page missing %q\n%s", want, html)
		}
	}
	if got := UIStrings("en")["snapshot_update"]; got != "A newer version of this site is available." {
		t.Fatalf("en snapshot_update = %q", got)
	}
	if got := UIStrings("en")["snapshot_reload"]; got != "Reload" {
		t.Fatalf("en snapshot_reload = %q", got)
	}
}

func TestSidebarResizeStrings(t *testing.T) {
	t.Parallel()

	if got := UIStrings("zh-CN")["tree_resize"]; got != "调整文件树宽度" {
		t.Fatalf("zh tree_resize = %q", got)
	}
	if got := UIStrings("en")["tree_resize"]; got != "Resize repository tree" {
		t.Fatalf("en tree_resize = %q", got)
	}
}

func TestMarkdownTableAssetsExposeOverflowContract(t *testing.T) {
	t.Parallel()

	renderer, err := New("", "", nil)
	if err != nil {
		t.Fatalf("New() error = %v", err)
	}
	outDir := t.TempDir()
	if err := renderer.WriteAssets(outDir); err != nil {
		t.Fatalf("WriteAssets() error = %v", err)
	}

	css := readTestOutput(t, outDir, "_assets/site.css")
	for _, want := range []string{
		`.table-scroll {`,
		`max-width: 100%;`,
		`overflow-x: auto;`,
		`overscroll-behavior-inline: contain;`,
		`.table-scroll:focus-visible {`,
		`outline: 2px solid var(--accent);`,
		`.table-scroll > table {`,
		`width: max-content;`,
		`min-width: 100%;`,
		`.table-scroll th,`,
		`max-width: 36rem;`,
		`overflow-wrap: anywhere;`,
		`.table-scroll td code {`,
		`.table-scroll td pre {`,
		`max-width: min(36rem, calc(100vw - 4rem));`,
		`white-space: pre;`,
		`.content {`,
		`min-width: 0;`,
		`.table-scroll > table {`,
		`display: table;`,
		`overflow: visible;`,
	} {
		if !strings.Contains(css, want) {
			t.Fatalf("site.css missing %q\n%s", want, css)
		}
	}
	if !strings.Contains(css, "table {\n    display: block;\n    overflow-x: auto;\n  }") {
		t.Fatalf("site.css missing narrow-screen fallback for unwrapped tables\n%s", css)
	}
}

func TestToolbarPageDataAndLanguage(t *testing.T) {
	t.Parallel()

	renderer, err := New("", "", nil)
	if err != nil {
		t.Fatalf("New() error = %v", err)
	}

	var out bytes.Buffer
	err = renderer.Page(&out, PageData{
		Title:         "guide.md",
		SiteTitle:     "test",
		Lang:          "en",
		RelRoot:       "../../",
		Kind:          "markdown",
		RepoPath:      "docs/guide.md",
		FileSize:      1536,
		MirrorHref:    "../../docs/guide.md",
		SourceHref:    "source/",
		TOCPanel:      "floating",
		TOC:           []render.TOCItem{{Level: 2, Anchor: "intro", Title: "Intro"}},
		SearchEnabled: true,
		LastCommit: &source.Commit{
			Hash:    "0123456789abcdef",
			Time:    time.Date(2026, 7, 8, 9, 30, 0, 0, time.UTC),
			Subject: "docs: update guide",
		},
		Breadcrumbs: []Crumb{
			{Label: "root", Path: ".", Href: "../../"},
			{Label: "docs", Path: "docs", Href: "../"},
			{Label: "guide.md", Path: "docs/guide.md", Current: true},
		},
	})
	if err != nil {
		t.Fatalf("Page() error = %v", err)
	}
	got := out.String()
	for _, want := range []string{
		`<html class="no-js" lang="en">`,
		`title="Page information"`,
		`<div class="info-row"><span data-i18n="path">Path</span><code data-page-path>docs/guide.md</code></div>`,
		`<div class="info-row"><span data-i18n="size">Size</span><span>1.5 KiB</span></div>`,
		`<code>0123456</code><button`,
		`id="commit-message" title="docs: update guide">docs: update guide</span>`,
		`href="../../docs/guide.md"`,
		`href="source/"`,
		`<span class="dl-name">guide.md</span>`,
		`<span data-i18n="download_raw">Raw file</span>`,
		`Search (/)`,
		`name="ui-language" value="en" checked`,
		`<span data-i18n="language_current">English</span>`,
		`<a href="../" title="docs" aria-label="docs">docs</a>`,
		`<span class="tb-file" title="docs/guide.md" aria-label="docs/guide.md" aria-current="page">guide.md</span>`,
		`<aside class="toc-panel" id="toc-panel" data-i18n-aria-label="toc_title" aria-label="Table of contents">`,
		`<a href="#intro" data-lv="2">Intro</a>`,
	} {
		if !strings.Contains(got, want) {
			t.Fatalf("output missing %q\n%s", want, got)
		}
	}
	if strings.Contains(got, `footer class="meta"`) {
		t.Fatalf("footer meta should not render\n%s", got)
	}
}

func TestTemplateOverrideIncludesDirlist(t *testing.T) {
	t.Parallel()

	dir := t.TempDir()
	writeTestFile(t, dir, "layout.html", `{{template "page" .}}`)
	writeTestFile(t, dir, "dirlist.html", `override-dirlist {{len .DirEntries}}`)
	renderer, err := New(dir, "", nil)
	if err != nil {
		t.Fatalf("New() error = %v", err)
	}

	var out bytes.Buffer
	err = renderer.Page(&out, PageData{
		Title:      "dir",
		SiteTitle:  "test",
		Kind:       "dir",
		DirEntries: []DirEntry{{Name: "a", Href: "a", Kind: "code"}},
	})
	if err != nil {
		t.Fatalf("Page() error = %v", err)
	}
	if got := strings.TrimSpace(out.String()); got != "override-dirlist 1" {
		t.Fatalf("override output = %q", got)
	}
}

func TestWriteAssets(t *testing.T) {
	t.Parallel()

	customCSS := filepath.Join(t.TempDir(), "theme.css")
	if err := os.WriteFile(customCSS, []byte(".custom{color:red}\n"), 0o644); err != nil {
		t.Fatalf("write custom css: %v", err)
	}
	renderer, err := New("", customCSS, nil)
	if err != nil {
		t.Fatalf("New() error = %v", err)
	}
	outDir := t.TempDir()
	if err := renderer.WriteAssets(outDir); err != nil {
		t.Fatalf("WriteAssets() error = %v", err)
	}

	for _, rel := range []string{
		"_assets/site.css",
		"_assets/site.js",
		"_assets/chroma.css",
		"_assets/custom.css",
		"_assets/mermaid.min.js",
	} {
		data, err := os.ReadFile(filepath.Join(outDir, filepath.FromSlash(rel)))
		if err != nil {
			t.Fatalf("read %s: %v", rel, err)
		}
		if len(data) == 0 {
			t.Fatalf("%s is empty", rel)
		}
		if hasExternalResourceReference(string(data)) {
			t.Fatalf("%s contains an external resource reference", rel)
		}
	}
	chroma := readTestOutput(t, outDir, "_assets/chroma.css")
	if !strings.Contains(chroma, "@media (prefers-color-scheme: dark)") {
		t.Fatalf("chroma.css missing dark media query\n%s", chroma)
	}
}

func TestGlossaryAppendixAndDrawer(t *testing.T) {
	t.Parallel()

	renderer, err := New("", "", nil)
	if err != nil {
		t.Fatalf("New() error = %v", err)
	}

	terms := []render.GlossaryTerm{
		{
			Key:     "mediation",
			Title:   render.ParseGlossaryText("Mediation"),
			Alias:   render.ParseGlossaryText("聚合"),
			Summary: render.ParseGlossaryText("A layer."),
			Page:    render.ParseGlossaryText("本文指主聚合。"),
			Source:  &render.GlossarySource{Label: render.ParseGlossaryText("Docs"), URL: "https://example.com/docs"},
		},
		{
			Key:   "organic",
			Title: render.ParseGlossaryText("Organic"),
		},
	}

	var zh bytes.Buffer
	err = renderer.Page(&zh, PageData{
		Title:     "Doc",
		SiteTitle: "test",
		Kind:      "markdown",
		Lang:      "zh-CN",
		Body:      html(`<p><a class="term" href="#glossary-mediation" data-glossary="mediation">广告聚合</a></p>`),
		Terms:     terms,
	})
	if err != nil {
		t.Fatalf("Page() error = %v", err)
	}
	got := zh.String()
	mediationAt := strings.Index(got, `id="glossary-mediation"`)
	organicAt := strings.Index(got, `id="glossary-organic"`)
	for _, want := range []string{
		`<section class="glossary-appendix" id="glossary"`,
		`<h2 data-i18n="glossary">术语</h2>`,
		`id="glossary-mediation"`,
		`id="glossary-organic"`,
		`data-glossary="mediation"`,
		`<h3 class="glossary-title">Mediation</h3>`,
		`<p class="glossary-alias">聚合</p>`,
		`通用含义`,
		`本文语境`,
		`href="https://example.com/docs" rel="noreferrer"`,
		`id="glossary-ui"`,
		`id="btn-glossary"`,
		`id="glossary-drawer" hidden role="dialog" aria-modal="true"`,
		`id="glossary-scrim"`,
	} {
		if !strings.Contains(got, want) {
			t.Fatalf("zh glossary page missing %q\n%s", want, got)
		}
	}
	if mediationAt < 0 || organicAt < 0 || mediationAt > organicAt {
		t.Fatalf("term order wrong: mediation=%d organic=%d", mediationAt, organicAt)
	}
	organicBlockStart := organicAt
	organicBlock := got[organicBlockStart:]
	if end := strings.Index(organicBlock, `id="glossary-ui"`); end > 0 {
		organicBlock = organicBlock[:end]
	}
	if strings.Contains(organicBlock, "通用含义") || strings.Contains(organicBlock, "glossary-warning") || strings.Contains(organicBlock, "glossary-source") {
		t.Fatalf("organic entry should omit empty fields\n%s", organicBlock)
	}

	var en bytes.Buffer
	err = renderer.Page(&en, PageData{
		Title:     "Doc",
		SiteTitle: "test",
		Kind:      "markdown",
		Lang:      "en",
		Body:      html("<p>Hi</p>"),
		Terms:     terms[:1],
	})
	if err != nil {
		t.Fatalf("Page() error = %v", err)
	}
	if !strings.Contains(en.String(), `<h2 data-i18n="glossary">Glossary</h2>`) {
		t.Fatalf("en glossary heading missing\n%s", en.String())
	}

	var empty bytes.Buffer
	err = renderer.Page(&empty, PageData{
		Title:     "Doc",
		SiteTitle: "test",
		Kind:      "markdown",
		Lang:      "zh-CN",
		Body:      html("<p>plain</p>"),
	})
	if err != nil {
		t.Fatalf("Page() error = %v", err)
	}
	blank := empty.String()
	for _, not := range []string{`class="glossary-appendix"`, `id="glossary-ui"`, `id="btn-glossary"`, `id="glossary-drawer"`, `id="icon-glossary"`, `id="icon-close"`} {
		if strings.Contains(blank, not) {
			t.Fatalf("page without terms unexpectedly contains %q\n%s", not, blank)
		}
	}
}

func TestNoTermsPageBytesMatchBaseline(t *testing.T) {
	t.Parallel()

	renderer, err := New("", "", nil)
	if err != nil {
		t.Fatalf("New() error = %v", err)
	}
	var out bytes.Buffer
	err = renderer.Page(&out, PageData{
		Title:     "Doc",
		SiteTitle: "test",
		Kind:      "markdown",
		Body:      html("<p>plain</p>"),
		RelRoot:   "../",
	})
	if err != nil {
		t.Fatalf("Page() error = %v", err)
	}
	got := out.String()
	for _, not := range []string{`id="icon-glossary"`, `id="icon-close"`, `glossary-appendix`, `id="glossary-ui"`} {
		if strings.Contains(got, not) {
			t.Fatalf("no-terms page contains %q", not)
		}
	}
	assertGoldenExact(t, "no_terms_page.golden.html", got)
}

func TestGlossaryAssets(t *testing.T) {
	t.Parallel()

	css, err := os.ReadFile(filepath.Join("assets", "site.css"))
	if err != nil {
		t.Fatalf("read site.css: %v", err)
	}
	js, err := os.ReadFile(filepath.Join("assets", "site.js"))
	if err != nil {
		t.Fatalf("read site.js: %v", err)
	}
	for _, want := range []string{"@media print", ".glossary-fab", ".glossary-drawer", ".glossary-scrim"} {
		if !strings.Contains(string(css), want) {
			t.Fatalf("site.css missing %q", want)
		}
	}
	for _, want := range []string{"closeGlossary", "openGlossaryTerm", `replaceOptional("#glossary-ui"`} {
		if !strings.Contains(string(js), want) {
			t.Fatalf("site.js missing %q", want)
		}
	}
	if got := UIStrings("zh-CN")["glossary"]; got != "术语" {
		t.Fatalf("zh glossary = %q", got)
	}
	if got := UIStrings("en")["glossary"]; got != "Glossary" {
		t.Fatalf("en glossary = %q", got)
	}
	if got := UIStrings("zh-CN")["glossary_term_label"]; got != "%s（术语，查看解释）" {
		t.Fatalf("zh glossary_term_label = %q", got)
	}
	if got := UIStrings("en")["glossary_term_label"]; got != "%s (term, view definition)" {
		t.Fatalf("en glossary_term_label = %q", got)
	}
}

func newRendererWithLayout(t *testing.T, layout string) *Renderer {
	t.Helper()
	dir := t.TempDir()
	writeTestFile(t, dir, "layout.html", layout)
	renderer, err := New(dir, "", nil)
	if err != nil {
		t.Fatalf("New() error = %v", err)
	}
	return renderer
}

func html(s string) template.HTML {
	return template.HTML(s)
}

func writeTestFile(t *testing.T, root, name, content string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(root, name), []byte(content), 0o644); err != nil {
		t.Fatalf("write %s: %v", name, err)
	}
}

func readTestOutput(t *testing.T, root, rel string) string {
	t.Helper()
	data, err := os.ReadFile(filepath.Join(root, filepath.FromSlash(rel)))
	if err != nil {
		t.Fatalf("read %s: %v", rel, err)
	}
	return string(data)
}

func assertGoldenExact(t *testing.T, name, got string) {
	t.Helper()
	path := filepath.Join("testdata", name)
	if os.Getenv("UPDATE_GOLDEN") == "1" {
		if err := os.WriteFile(path, []byte(got), 0o644); err != nil {
			t.Fatalf("update golden %s: %v", name, err)
		}
		return
	}
	want, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read golden %s: %v", name, err)
	}
	if got != string(want) {
		t.Fatalf("golden %s byte mismatch (len got=%d want=%d)\n--- got ---\n%s\n--- want ---\n%s", name, len(got), len(want), got, want)
	}
}

func assertGoldenCompact(t *testing.T, name, got string) {
	t.Helper()
	path := filepath.Join("testdata", name)
	if os.Getenv("UPDATE_GOLDEN") == "1" {
		if err := os.WriteFile(path, []byte(got), 0o644); err != nil {
			t.Fatalf("update golden %s: %v", name, err)
		}
		return
	}
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read golden %s: %v", name, err)
	}
	if compactHTML(got) != compactHTML(string(data)) {
		t.Fatalf("golden %s mismatch\n--- got ---\n%s\n--- want ---\n%s", name, got, string(data))
	}
}

func compactHTML(s string) string {
	return strings.Join(strings.Fields(s), " ")
}

func hasExternalResourceReference(s string) bool {
	for _, needle := range []string{`href="/`, `src="/`, `src="http://`, `src="https://`, `url(http://`, `url(https://`} {
		if strings.Contains(s, needle) {
			return true
		}
	}
	return false
}
