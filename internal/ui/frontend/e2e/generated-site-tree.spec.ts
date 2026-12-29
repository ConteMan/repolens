import { execFileSync } from "node:child_process";
import { createReadStream, mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { expect, test } from "@playwright/test";

const currentPath = "docs/deeply/nested/a-very-long-file-name-that-needs-a-tooltip.md";
let fixtureRoot = "";
let siteURL = "";
let server: Server;
let leftOutput = "";
let rightOutput = "";

test.beforeAll(async () => {
  fixtureRoot = mkdtempSync(join(tmpdir(), "repolens-tree-e2e-"));
  const repository = join(fixtureRoot, "repository");
  leftOutput = join(fixtureRoot, "dist-left");
  rightOutput = join(fixtureRoot, "dist-right");
  mkdirSync(join(repository, "docs", "deeply", "nested"), { recursive: true });
  writeFileSync(join(repository, "README.md"), "# Home\n\n![Mark](mark.png)\n\n[![Linked](mark.png)](docs/other.md)\n");
  writeFileSync(join(repository, "mark.png"), readFileSync("../../../brand/assets/moss/desktop-1024.png"));
  writeFileSync(join(repository, currentPath), "# Current file\n\nCurrent `content`.\n\n```js {linenos=inline}\n  const message = '<hello>';\n\n  console.log(message);\n```\n");
  writeFileSync(join(repository, "docs", "other.md"), "# Other file\n\n[Diagrams](diagrams.md)\n");
  const diagrams = [
    '%%{init: {"flowchart": {"curve": "basis"}}}%%\nflowchart TD\nA & B & C & D & E --> Result\nstyle Result fill:#fff2c7',
    "sequenceDiagram\nAlice->>Bob: Hello",
    "classDiagram\nAnimal <|-- Dog",
    "stateDiagram-v2\n[*] --> Ready",
    "gantt\ndateFormat YYYY-MM-DD\nBuild :2026-01-01, 2d",
  ];
  writeFileSync(join(repository, "docs", "diagrams.md"), diagrams.map(source => "```mermaid\n" + source + "\n```").join("\n\n"));
  for (let index = 0; index < 64; index += 1) {
    const section = join(repository, "docs", "generated", `section-${String(index).padStart(2, "0")}`);
    mkdirSync(section, { recursive: true });
    writeFileSync(join(section, "README.md"), `# Generated section ${index}\n`);
  }
  writeFileSync(join(repository, ".repolens.yml"), "site:\n  language: en\n");
  execFileSync("git", ["init", "--quiet", repository]);
  execFileSync("git", ["-C", repository, "config", "user.email", "tree-test@example.invalid"]);
  execFileSync("git", ["-C", repository, "config", "user.name", "repolens tree test"]);
  execFileSync("git", ["-C", repository, "add", "."]);
  execFileSync("git", ["-C", repository, "commit", "--quiet", "-m", "test: add tree fixture", "-m", "A second paragraph with details about the tree fixture."]);
  execFileSync("go", ["run", "../../../cmd/repolens", "build", repository, "-o", leftOutput]);
  writeFileSync(join(repository, ".repolens.yml"), [
    "site:", "  language: en", "view:", "  tree_position: right",
    "  content-width: narrow", "  content-align: center", "",
  ].join("\n"));
  execFileSync("git", ["-C", repository, "add", ".repolens.yml"]);
  execFileSync("git", ["-C", repository, "commit", "--quiet", "-m", "test: move tree to the right"]);
  execFileSync("go", ["run", "../../../cmd/repolens", "build", repository, "-o", rightOutput]);

  server = createServer((request, response) => {
    const pathname = decodeURIComponent(new URL(request.url ?? "/", "http://127.0.0.1").pathname);
    const right = pathname === "/right" || pathname.startsWith("/right/");
    const docs = pathname === "/docs" || pathname.startsWith("/docs/");
    const relativePath = (right
      ? pathname.slice("/right".length)
      : docs
        ? pathname.slice("/docs".length)
        : pathname).replace(/^\/+/, "");
    let filePath = join(right ? rightOutput : leftOutput, relativePath);
    try {
      if (statSync(filePath).isDirectory()) filePath = join(filePath, "index.html");
      const contentTypes: Record<string, string> = {
        ".png": "image/png",
        ".css": "text/css",
        ".html": "text/html",
        ".js": "text/javascript",
        ".json": "application/json",
      };
      response.writeHead(200, { "Content-Type": contentTypes[extname(filePath)] ?? "application/octet-stream" });
      createReadStream(filePath).pipe(response);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("static server did not bind to a TCP port");
  siteURL = `http://127.0.0.1:${address.port}`;
});

test.afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  rmSync(fixtureRoot, { recursive: true, force: true });
});

test("migrates the old width to a single deployment and restores that site's defaults", async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("seeded-layout-test")) {
      localStorage.setItem("repolens:width", "default");
      sessionStorage.setItem("seeded-layout-test", "true");
    }
  });
  await page.goto(`${siteURL}/right/view/`);
  const body = page.locator("body");
  const layout = page.getByRole("button", { name: "Layout" });
  const menu = page.locator("#layout-menu");
  await expect(body).toHaveAttribute("data-width", "standard");
  await expect(body).toHaveAttribute("data-align", "center");
  expect(await page.evaluate(() => localStorage.getItem("repolens:width"))).toBeNull();

  await layout.click();
  await expect(menu.getByRole("radio", { name: "Standard" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(layout).toBeFocused();

  await layout.click();
  await menu.getByRole("button", { name: "Reset to defaults" }).click();
  await expect(page.locator("#action-feedback")).toHaveText("Default layout restored");
  await expect(layout).toBeFocused();
  await expect(body).toHaveAttribute("data-width", "narrow");
  await expect(body).toHaveAttribute("data-align", "center");
  await page.reload();
  await expect(body).toHaveAttribute("data-width", "narrow");
});

test("highlights the open download control and downloads the original file", async ({ page }) => {
  await page.goto(`${siteURL}/view/${currentPath}/`);
  const trigger = page.locator("#btn-dl");
  const item = page.locator("#download-options a");
  const closedColor = await trigger.evaluate(el => getComputedStyle(el).backgroundColor);
  await trigger.click();
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await expect(trigger).not.toHaveCSS("background-color", closedColor);
  await expect(item.locator(".dl-name")).toHaveText(currentPath.split("/").pop()!);
  const title = await item.locator(".dl-name").boundingBox();
  const metadata = await item.locator("small").boundingBox();
  expect(metadata!.y).toBeGreaterThanOrEqual(title!.y + title!.height);
  await page.keyboard.press("Tab");
  await expect(item).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await trigger.click();
  const download = page.waitForEvent("download");
  await item.click();
  expect((await download).suggestedFilename()).toBe(currentPath.split("/").pop());
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
});

test("reveals the marked language and copies only the fenced code", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: siteURL });
  await page.goto(`${siteURL}/view/${currentPath}/`);
  const block = page.locator(".markdown-fence");
  const tools = block.locator(".code-tools");
  const copy = block.getByRole("button", { name: "Copy code" });
  const codeArea = block.locator("pre");
  const before = await codeArea.boundingBox();
  expect(before!.y).toBe((await block.boundingBox())!.y);
  await expect(tools).toHaveCSS("opacity", "0");
  await block.hover();
  await expect(tools).toHaveCSS("opacity", "1");
  await expect(tools.locator(".code-language")).toHaveText("js");
  expect(await codeArea.boundingBox()).toEqual(before);
  expect((await tools.boundingBox())!.x).toBeGreaterThanOrEqual(before!.x + before!.width - 1);
  await page.mouse.move(0, 0);
  await copy.focus();
  await expect(tools).toHaveCSS("opacity", "1");
  await copy.press("Enter");
  await expect(page.locator("#action-feedback")).toHaveText("Code copied");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("  const message = '<hello>';\n\n  console.log(message);\n");
});

test("keeps touch code tools visible and inline code distinct in both themes", async ({ browser }) => {
  const page = await browser.newPage({ hasTouch: true, viewport: { width: 390, height: 844 } });
  try {
    await page.goto(`${siteURL}/view/${currentPath}/`);
    const tools = page.locator(".code-tools");
    const inline = page.locator(".page-markdown p code");
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await expect(tools).toHaveCSS("opacity", "1");
      await expect(inline).toHaveCSS("border-top-style", "solid");
      const background = await page.locator(".markdown-fence").evaluate(el => getComputedStyle(el).backgroundColor);
      await expect(inline).not.toHaveCSS("background-color", background);
    }
  } finally {
    await page.close();
  }
});

test("aligns file information and exposes the full Git message and hash", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: siteURL });
  await page.goto(`${siteURL}/view/README.md/`);
  const trigger = page.locator("#btn-info");
  await trigger.click();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await expect.poll(() => trigger.evaluate(el => {
      const panel = document.querySelector(".info-panel")!.getBoundingClientRect();
      return panel.left >= 0 && Math.abs(panel.right - el.getBoundingClientRect().right) < 1;
    })).toBe(true);
  }
  const message = page.locator("#commit-message");
  await expect(message).toHaveAttribute("title", /second paragraph/);
  await page.getByRole("button", { name: "Expand commit message" }).click();
  await expect(message).toHaveCSS("white-space", "pre-wrap");
  await page.getByRole("button", { name: "Collapse commit message" }).click();
  await expect(message).toHaveCSS("white-space", "nowrap");
  const copy = page.getByRole("button", { name: "Copy full hash" });
  await copy.click();
  const fullHash = await page.evaluate(() => navigator.clipboard.readText());
  expect(fullHash).toMatch(/^[0-9a-f]{40,64}$/);
  await expect(page.locator(".commit-id code")).toHaveText(fullHash.slice(0, 7));
  await expect(page.locator("#action-feedback")).toHaveText("Commit hash copied");
});

test("reports clipboard success and failure without moving focus", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: siteURL });
  await page.goto(`${siteURL}/view/README.md/`);
  await page.locator("#btn-info").click();
  const copy = page.getByRole("button", { name: "Copy path" });
  const feedback = page.locator("#action-feedback");
  await copy.click();
  await expect(feedback).toHaveText("Path copied");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("README.md");
  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => { throw new Error("Permission denied"); };
    document.execCommand = () => false;
  });
  await copy.click();
  await expect(feedback).toHaveText("Copy failed. Copy the path manually.");
  await expect(copy).toBeFocused();
});

test("remembers alignment through full width, PJAX, and reload within one deployment", async ({ page }) => {
  await page.goto(`${siteURL}/docs/view/`);
  const body = page.locator("body");
  const layout = page.getByRole("button", { name: "Layout" });
  const menu = page.locator("#layout-menu");
  await layout.click();
  await menu.getByText("Right", { exact: true }).click();
  await menu.getByText("Full", { exact: true }).click();
  await expect(body).toHaveAttribute("data-width", "full");
  await expect(body).toHaveAttribute("data-align", "right");
  await expect(menu.getByRole("radio", { name: "Right" })).toBeChecked();
  await expect(menu.getByRole("radio", { name: "Right" })).toBeDisabled();
  await menu.getByText("Narrow", { exact: true }).click();
  await expect(menu.getByRole("radio", { name: "Right" })).toBeEnabled();
  await expect(menu.getByRole("radio", { name: "Right" })).toBeChecked();
  await page.keyboard.press("Escape");

  await page.locator("#tree-src").getByRole("link", { name: "docs", exact: true }).click();
  await expect(page).toHaveURL(`${siteURL}/docs/view/docs/`);
  await expect(body).toHaveAttribute("data-width", "narrow");
  await expect(body).toHaveAttribute("data-align", "right");
  await page.goBack();
  await expect(body).toHaveAttribute("data-align", "right");
  await page.reload();
  await expect(body).toHaveAttribute("data-align", "right");

  await page.goto(`${siteURL}/view/`);
  await expect(body).toHaveAttribute("data-width", "standard");
  await expect(body).toHaveAttribute("data-align", "left");
});

test("uses the authored reading layout with JavaScript disabled", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await page.goto(`${siteURL}/right/view/`);
    await expect(page.locator("body")).toHaveAttribute("data-width", "narrow");
    await expect(page.locator("#content")).toHaveCSS("justify-self", "center");
    await expect(page.locator("#btn-layout")).toBeHidden();
  } finally {
    await context.close();
  }
});

test("highlights and locates the default home file", async ({ page }) => {
  await page.goto(`${siteURL}/view/`);

  const fixedTree = page.locator("#tree-src");
  const current = fixedTree.locator("li.current");
  await expect(current).toHaveCount(1);
  await expect(current.getByRole("link", { name: "README.md", exact: true })).toHaveAttribute("title", "README.md");

  await fixedTree.getByRole("button", { name: "Collapse all" }).click();
  await fixedTree.getByRole("button", { name: "Locate current file" }).click();
  await expect.poll(() => current.evaluate((item) => {
    const itemRect = item.getBoundingClientRect();
    const containerRect = item.closest("[data-tree-scroll]")?.getBoundingClientRect();
    return !!containerRect && itemRect.top >= containerRect.top && itemRect.bottom <= containerRect.bottom;
  })).toBe(true);
});

test("keeps directory disclosure and navigation as separate keyboard controls", async ({ page }) => {
  await page.goto(`${siteURL}/view/${currentPath}/`);

  const fixedTree = page.locator("#tree-src");
  const docsDetail = fixedTree.locator('details[data-tree-path="docs"]');
  const docsToggle = docsDetail.locator(":scope > summary");
  const docsLink = fixedTree.getByRole("link", { name: "docs", exact: true });

  await expect(page.locator("summary a, summary button")).toHaveCount(0);
  await expect(docsToggle).toHaveAttribute("title", "docs");
  await expect(docsToggle).toHaveAttribute("aria-label", "docs");
  await expect(docsLink).toHaveAttribute("title", "docs");
  await expect(docsLink).toHaveAttribute("aria-label", "docs");

  await docsToggle.focus();
  await expect(docsToggle).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(docsDetail).not.toHaveAttribute("open", "");
  await page.keyboard.press("Enter");
  await expect(docsDetail).toHaveAttribute("open", "");

  await docsLink.focus();
  await expect(docsLink).toBeFocused();
  await page.evaluate(() => {
    (window as typeof window & { __directoryPjaxMarker?: boolean }).__directoryPjaxMarker = true;
  });
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(`${siteURL}/view/docs/`);
  expect(await page.evaluate(() => (
    window as typeof window & { __directoryPjaxMarker?: boolean }
  ).__directoryPjaxMarker)).toBe(true);

  await page.goto(`${siteURL}/view/docs/`);
  await expect(page.locator("#content > h1")).toHaveText("docs");
});

test("detects a replaced snapshot from a subpath without stealing focus", async ({ page }) => {
  await page.goto(`${siteURL}/docs/view/${currentPath}/`);
  const notice = page.locator("#snapshot-notice");
  await expect(notice).toBeHidden();

  const currentSnapshot = await page.locator("body").getAttribute("data-snapshot-id");
  if (!currentSnapshot) throw new Error("generated page is missing its snapshot id");

  let responseMode: "fail" | "same" | "new" = "fail";
  await page.route(/\/_assets\/snapshot\.json\?/, async (route) => {
    if (responseMode === "fail") {
      await route.abort("failed");
      return;
    }
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        snapshot: responseMode === "same" ? currentSnapshot : "ffffffffffffffffffffffffffffffff",
      }),
    });
  });

  const treeButton = page.locator("#btn-tree");
  await treeButton.focus();
  const failedRequest = page.waitForRequest((request) => request.url().includes("/docs/_assets/snapshot.json?"));
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  const failed = await failedRequest;
  expect(new URL(failed.url()).searchParams.has("repolens-check")).toBe(true);
  await page.waitForTimeout(25);
  await expect(notice).toBeHidden();

  responseMode = "same";
  const sameResponse = page.waitForResponse((response) => response.url().includes("/docs/_assets/snapshot.json?"));
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await sameResponse;
  await expect(notice).toBeHidden();

  responseMode = "new";
  const newResponse = page.waitForResponse((response) => response.url().includes("/docs/_assets/snapshot.json?"));
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await newResponse;
  await expect(notice).toBeVisible();
  await expect(page.getByRole("button", { name: "Reload" })).toBeVisible();
  await expect(treeButton).toBeFocused();
  await expect(page.locator("#snapshot-notice")).toHaveCount(1);

  const navigation = page.waitForNavigation();
  await page.getByRole("button", { name: "Reload" }).click();
  await navigation;
  await expect(page).toHaveURL(`${siteURL}/docs/view/${currentPath}/`);
  await expect(notice).toBeHidden();
});

test("warns immediately when pjax crosses deployment snapshots", async ({ page }) => {
  await page.goto(`${siteURL}/view/${currentPath}/`);
  const replacement = readFileSync(join(rightOutput, "view", "docs", "other.md", "index.html"), "utf8");
  await page.route("**/view/docs/other.md/", async (route) => {
    await route.fulfill({ contentType: "text/html", body: replacement });
  });

  await page.locator("#tree-src").getByRole("link", { name: "docs/other.md", exact: true }).click();
  await expect(page).toHaveURL(`${siteURL}/view/docs/other.md/`);
  await expect(page.locator("#snapshot-notice")).toBeVisible();
  await expect(page.getByRole("button", { name: "Reload" })).toBeVisible();
});

test("keeps bulk tree actions synchronized and locates the current file", async ({ page }) => {
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem;
    (window as typeof window & { __treeWrites: Record<string, number> }).__treeWrites = {};
    Storage.prototype.setItem = function (key: string, value: string): void {
      if (this === window.sessionStorage && key.startsWith("repolens:tree:") && key !== "repolens:tree:scroll") {
        const writes = (window as typeof window & { __treeWrites: Record<string, number> }).__treeWrites;
        writes[key] = (writes[key] ?? 0) + 1;
      }
      original.call(this, key, value);
    };
  });
  await page.goto(`${siteURL}/view/${currentPath}/`);

  const fixedTree = page.locator("#tree-src");
  const overlayTree = page.locator("#overlay-tree");
  await expect(fixedTree.getByRole("group", { name: "Repository tree actions" })).toBeVisible();
  await expect(fixedTree.getByRole("button", { name: "Expand all" })).toBeVisible();
  await expect(fixedTree.getByRole("button", { name: "Collapse all" })).toBeVisible();
  await expect(fixedTree.getByRole("button", { name: "Locate current file" })).toBeVisible();
  await expect(fixedTree.getByRole("link", { name: currentPath, exact: true })).toHaveAttribute("title", currentPath);
  await expect(page.locator(".tb-file")).toHaveAttribute("title", currentPath);

  const fixedScroll = fixedTree.locator(":scope > .tree");
  const fixedActions = fixedTree.getByRole("group", { name: "Repository tree actions" });
  const fixedSearch = fixedTree.locator(".tree-filter");
  const fixedActionsTop = (await fixedActions.boundingBox())?.y;
  const fixedSearchTop = (await fixedSearch.boundingBox())?.y;
  await fixedScroll.evaluate((tree) => {
    tree.scrollTop = tree.scrollHeight;
  });
  await expect.poll(() => fixedScroll.evaluate((tree) => tree.scrollTop)).toBeGreaterThan(0);
  await expect.poll(async () => (await fixedActions.boundingBox())?.y).toBe(fixedActionsTop);
  await expect.poll(async () => (await fixedSearch.boundingBox())?.y).toBe(fixedSearchTop);
  await expect(fixedScroll).toHaveAttribute("data-tree-scroll", "");
  await expect(page.locator(".sidebar")).not.toHaveAttribute("data-tree-scroll", "");

  const uniquePathCount = await page.locator("details[data-tree-path]").evaluateAll((details) => (
    new Set(details.map((detail) => detail.getAttribute("data-tree-path"))).size
  ));
  await page.evaluate(() => {
    (window as typeof window & { __treeWrites: Record<string, number> }).__treeWrites = {};
  });
  await fixedTree.getByRole("button", { name: "Collapse all" }).click();
  await expect.poll(() => page.locator("details[open]").count()).toBe(0);
  await expect.poll(() => page.evaluate(() => Object.values(
    (window as typeof window & { __treeWrites: Record<string, number> }).__treeWrites,
  ).reduce((total, count) => total + count, 0))).toBe(uniquePathCount);

  await page.locator("#btn-tree").click();
  await page.locator("#btn-tree").click();
  await expect(page.locator("body")).toHaveAttribute("data-overlay", "open");
  await page.evaluate(() => {
    (window as typeof window & { __treeWrites: Record<string, number> }).__treeWrites = {};
  });
  await overlayTree.getByRole("button", { name: "Expand all" }).click();
  const detailCount = await page.locator("details[data-tree-path]").count();
  await expect.poll(() => page.locator("details[open]").count()).toBe(detailCount);
  await expect.poll(() => page.evaluate(() => Object.values(
    (window as typeof window & { __treeWrites: Record<string, number> }).__treeWrites,
  ).reduce((total, count) => total + count, 0))).toBe(uniquePathCount);

  const overlayScroll = overlayTree.locator(":scope > .tree");
  const overlayActions = overlayTree.getByRole("group", { name: "Repository tree actions" });
  const overlaySearch = overlayTree.locator(".tree-filter");
  const overlayActionsTop = (await overlayActions.boundingBox())?.y;
  const overlaySearchTop = (await overlaySearch.boundingBox())?.y;
  await overlayScroll.evaluate((tree) => {
    tree.scrollTop = tree.scrollHeight;
  });
  await expect.poll(() => overlayScroll.evaluate((tree) => tree.scrollTop)).toBeGreaterThan(0);
  await expect.poll(async () => (await overlayActions.boundingBox())?.y).toBe(overlayActionsTop);
  await expect.poll(async () => (await overlaySearch.boundingBox())?.y).toBe(overlaySearchTop);
  await expect(overlayScroll).toHaveAttribute("data-tree-scroll", "");
  await expect(overlayTree).not.toHaveAttribute("data-tree-scroll", "");

  await overlayTree.getByRole("button", { name: "Collapse all" }).click();
  const ancestorPaths = await overlayTree.locator("li.current").evaluate((current) => {
    const paths: string[] = [];
    let node = current.parentElement;
    while (node) {
      if (node.tagName === "DETAILS" && node.hasAttribute("data-tree-path")) {
        paths.push(node.getAttribute("data-tree-path") ?? "");
      }
      node = node.parentElement;
    }
    return paths;
  });
  await overlayTree.getByRole("button", { name: "Locate current file" }).click();
  for (const path of ancestorPaths) {
    await expect(page.locator(`details[data-tree-path="${path}"][open]`)).toHaveCount(2);
  }
  await expect.poll(() => overlayTree.locator("li.current").evaluate((current) => {
    const item = current.getBoundingClientRect();
    const container = current.closest("[data-tree-scroll]")?.getBoundingClientRect();
    return !!container && item.top >= container.top && item.bottom <= container.bottom;
  })).toBe(true);

  await overlayTree.getByRole("link", { name: "README.md", exact: true }).click();
  await expect(page).toHaveURL(`${siteURL}/view/README.md/`);
  await expect(page.locator('#tree-src [data-tree-action="locate"]')).toHaveCount(1);
  await page.locator("#btn-tree").click();
  await expect(page.locator("body")).toHaveAttribute("data-overlay", "open");
  await expect(page.locator("#overlay-tree").getByRole("button", { name: "Locate current file" })).toBeVisible();
});

test("filters both tree layouts by filename without changing directory state", async ({ page }) => {
  await page.goto(`${siteURL}/view/README.md/`);
  const fixed = page.locator("#tree-src");
  const overlay = page.locator("#overlay-tree");
  const fixedFilter = fixed.getByRole("textbox", { name: "Filter by filename" });
  const overlayFilter = overlay.getByRole("textbox", { name: "Filter by filename" });
  let searchRequests = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/search.json")) searchRequests += 1;
  });

  const scroll = fixed.locator("[data-tree-scroll]");
  await fixed.getByRole("button", { name: "Expand all" }).click();
  await scroll.evaluate((tree) => { tree.scrollTop = 300; });
  const scrollTop = await scroll.evaluate((tree) => tree.scrollTop);
  expect(scrollTop).toBeGreaterThan(0);
  await fixedFilter.fill("OTHER.MD");
  await expect(fixed.getByRole("link", { name: "docs/other.md" })).toBeVisible();
  await expect(fixed.getByRole("link", { name: currentPath })).toBeHidden();
  await expect(fixed.getByRole("button", { name: "Clear file filter" })).toBeVisible();
  await fixed.getByRole("button", { name: "Clear file filter" }).click();
  await expect(fixedFilter).toBeFocused();
  await expect.poll(() => scroll.evaluate((tree) => tree.scrollTop)).toBe(scrollTop);
  await fixed.getByRole("button", { name: "Collapse all" }).click();

  await fixedFilter.fill("deeply");
  await expect(fixed.getByRole("status")).toHaveText("No matching files");
  await fixedFilter.fill("OTHER.MD");
  await expect(fixed.getByRole("link", { name: "docs/other.md" })).toBeVisible();
  await expect(page.locator("details[data-tree-path][open]")).toHaveCount(0);
  expect(searchRequests).toBe(0);

  await page.locator("#btn-tree").click();
  await page.locator("#btn-tree").click();
  await expect(overlayFilter).toHaveValue("OTHER.MD");
  await expect(overlay.getByRole("link", { name: "docs/other.md" })).toBeVisible();
  await overlayFilter.press("Escape");
  await expect(overlayFilter).toHaveValue("");
  await expect(overlay.getByRole("link", { name: "docs/other.md" })).toBeHidden();
  await expect(page.locator("details[data-tree-path][open]")).toHaveCount(0);
  await overlayFilter.fill("OTHER.MD");
  await overlayFilter.press("Enter");
  await expect(page).toHaveURL(`${siteURL}/view/docs/other.md/`);
  await page.locator("#btn-tree").click();
  await expect(overlayFilter).toHaveValue("");
  await overlayFilter.fill("README");
  await expect(overlay.getByRole("link", { name: "README.md", exact: true })).toBeVisible();
  expect(searchRequests).toBe(0);

  await overlay.getByRole("link", { name: "README.md", exact: true }).press("/");
  await expect(page.getByRole("dialog", { name: "Site search" })).toBeVisible();
  await expect.poll(() => searchRequests).toBe(1);
});

test("keeps the generated tree navigable without JavaScript", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(`${siteURL}/view/${currentPath}/`);
  const fixedTree = page.locator("#tree-src");
  await expect(fixedTree.getByRole("link", { name: currentPath, exact: true })).toBeVisible();
  await expect(page.locator(".tree-actions")).toBeHidden();
  await expect(page.getByRole("separator", { name: "Resize repository tree" })).toBeHidden();
  await expect.poll(async () => Math.round((await page.locator(".sidebar").boundingBox())?.width ?? 0)).toBe(300);

  const docsDetail = fixedTree.locator('details[data-tree-path="docs"]');
  const docsToggle = docsDetail.locator(":scope > summary");
  const docsLink = fixedTree.getByRole("link", { name: "docs", exact: true });
  await docsToggle.focus();
  await expect(docsToggle).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(docsDetail).not.toHaveAttribute("open", "");
  await expect(docsLink).toBeVisible();
  await docsLink.focus();
  await expect(docsLink).toBeFocused();
  await Promise.all([
    page.waitForNavigation(),
    page.keyboard.press("Enter"),
  ]);
  await expect(page).toHaveURL(`${siteURL}/view/docs/`);
  await expect(page.locator("#content > h1")).toHaveText("docs");
  await context.close();
});

test("mirrors fixed and floating trees for left and right layouts", async ({ page }) => {
  for (const fixture of [
    { prefix: "", position: "left", fixedAtStart: true },
    { prefix: "/right", position: "right", fixedAtStart: false },
  ]) {
    await page.goto(`${siteURL}${fixture.prefix}/view/${currentPath}/`);
    await page.evaluate(() => window.localStorage.setItem("repolens:tree:preference", "expanded"));
    await page.reload();
    await expect(page.locator("body")).toHaveAttribute("data-tree-position", fixture.position);

    const sidebar = page.locator(".sidebar");
    const content = page.locator("#content");
    const sidebarBox = await sidebar.boundingBox();
    const contentBox = await content.boundingBox();
    if (!sidebarBox || !contentBox) throw new Error("fixed layout boxes are unavailable");
    expect(sidebarBox.x < contentBox.x).toBe(fixture.fixedAtStart);

    const border = await sidebar.evaluate((element, position) => {
      const style = getComputedStyle(element);
      return position === "left" ? style.borderRightWidth : style.borderLeftWidth;
    }, fixture.position);
    expect(border).toBe("1px");

    await page.locator("#btn-tree").click();
    await page.locator("#btn-tree").click();
    await expect(page.locator("body")).toHaveAttribute("data-overlay", "open");
    if (fixture.position === "left") {
      await expect.poll(async () => Math.round((await page.locator("#tree-overlay").boundingBox())?.x ?? -1)).toBe(0);
    } else {
      await expect.poll(async () => {
        const box = await page.locator("#tree-overlay").boundingBox();
        return box ? Math.round(box.x + box.width) : -1;
      }).toBe(await page.evaluate(() => window.innerWidth));
    }

    await page.locator("#overlay-tree").getByRole("link", { name: "README.md", exact: true }).click();
    await expect(page).toHaveURL(`${siteURL}${fixture.prefix}/view/README.md/`);
    await expect(page.locator("body")).toHaveAttribute("data-tree-position", fixture.position);
  }
});

test("keeps the right-side static tree readable without JavaScript", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(`${siteURL}/right/view/${currentPath}/`);
  await expect(page.locator("body")).toHaveAttribute("data-tree-position", "right");
  await expect(page.locator("#tree-src").getByRole("link", { name: currentPath, exact: true })).toBeVisible();
  await context.close();
});

test("resizes the left fixed tree with pointer and keyboard controls", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${siteURL}/view/${currentPath}/`);
  await page.evaluate(() => {
    window.localStorage.removeItem("repolens:sidebar-width:v1:/");
    window.localStorage.setItem("repolens:tree:preference", "expanded");
  });
  await page.reload();

  const resizer = page.getByRole("separator", { name: "Resize repository tree" });
  const sidebar = page.locator(".sidebar");
  const width = async (): Promise<number> => Math.round((await sidebar.boundingBox())?.width ?? 0);
  await expect(resizer).toBeVisible();
  await expect(resizer).toHaveAttribute("aria-valuemin", "220");
  await expect(resizer).toHaveAttribute("aria-valuemax", "520");
  await expect(resizer).toHaveAttribute("aria-valuenow", "300");
  await expect.poll(width).toBe(300);

  const lineWidth = () => resizer.evaluate(el => getComputedStyle(el, "::after").width);
  await resizer.hover();
  expect(await lineWidth()).toBe("1px");
  await page.mouse.move(800, 200);
  await resizer.hover();
  expect(await lineWidth()).toBe("1px");
  await expect.poll(lineWidth).toBe("2px");
  await page.mouse.move(800, 200);
  expect(await lineWidth()).toBe("1px");

  await resizer.focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(width).toBe(308);
  await expect(resizer).toHaveCSS("outline-style", "none");
  expect(await lineWidth()).toBe("2px");
  await page.keyboard.press("Shift+ArrowRight");
  await expect.poll(width).toBe(340);
  await page.keyboard.press("Home");
  await expect.poll(width).toBe(220);
  await page.keyboard.press("End");
  await expect.poll(width).toBe(520);
  await page.keyboard.press("Enter");
  await expect.poll(width).toBe(300);
  expect(await page.evaluate(() => window.localStorage.getItem("repolens:sidebar-width:v1:/"))).toBeNull();

  const box = await resizer.boundingBox();
  if (!box) throw new Error("resizer box is unavailable");
  await page.mouse.move(box.x + box.width / 2, box.y + 80);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 68, box.y + 80);
  await expect.poll(width).toBe(368);
  expect(await page.evaluate(() => window.localStorage.getItem("repolens:sidebar-width:v1:/"))).toBeNull();
  await page.mouse.up();
  expect(await page.evaluate(() => window.localStorage.getItem("repolens:sidebar-width:v1:/"))).toBe("368");

  await page.locator("#tree-src").getByRole("link", { name: "README.md", exact: true }).click();
  await expect(page).toHaveURL(`${siteURL}/view/README.md/`);
  await expect.poll(width).toBe(368);
  await resizer.focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(width).toBe(376);

  await page.locator("#btn-tree").click();
  await expect(resizer).toBeHidden();
  await page.locator("#btn-tree").click();
  const overlay = page.locator("#tree-overlay");
  await expect(overlay).toHaveCSS("width", "376px");
  const pin = overlay.getByRole("button", { name: "Pin as sidebar" });
  await expect(pin).toHaveText("");
  const handle = overlay.getByRole("separator");
  await expect(handle).toBeVisible();
  // Hover waits for the opening slide to finish before measuring the handle.
  await handle.hover();
  const edge = await handle.boundingBox();
  if (!edge) throw new Error("floating resizer box is unavailable");
  await page.mouse.move(edge.x + edge.width / 2, edge.y + 80);
  await page.mouse.down();
  await page.mouse.move(edge.x + edge.width / 2 + 48, edge.y + 80);
  await page.mouse.up();
  await expect(overlay).toHaveCSS("width", "424px");
  await pin.click();
  await expect(resizer).toBeVisible();
  await expect.poll(width).toBe(424);
  await resizer.dblclick();
  await expect.poll(width).toBe(300);
});

test("cancels pointer drags without committing intermediate widths", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${siteURL}/view/${currentPath}/`);
  await page.evaluate(() => {
    window.localStorage.setItem("repolens:tree:preference", "expanded");
    window.localStorage.setItem("repolens:sidebar-width:v1:/", "360");
  });
  await page.reload();

  const resizer = page.getByRole("separator", { name: "Resize repository tree" });
  const sidebar = page.locator(".sidebar");
  const width = async (): Promise<number> => Math.round((await sidebar.boundingBox())?.width ?? 0);
  const box = await resizer.boundingBox();
  if (!box) throw new Error("resizer box is unavailable");
  const startX = box.x + box.width / 2;

  await resizer.dispatchEvent("pointerdown", {
    pointerId: 31, pointerType: "pen", isPrimary: true, button: 0, clientX: startX, clientY: box.y + 80,
  });
  await resizer.dispatchEvent("pointermove", {
    pointerId: 31, pointerType: "pen", isPrimary: true, buttons: 1, clientX: startX + 40, clientY: box.y + 80,
  });
  await expect.poll(width).toBe(400);
  await resizer.dispatchEvent("pointercancel", {
    pointerId: 31, pointerType: "pen", isPrimary: true, clientX: startX + 40, clientY: box.y + 80,
  });
  await expect.poll(width).toBe(360);
  expect(await page.evaluate(() => window.localStorage.getItem("repolens:sidebar-width:v1:/"))).toBe("360");

  await resizer.dispatchEvent("pointerdown", {
    pointerId: 32, pointerType: "touch", isPrimary: true, button: 0, clientX: startX, clientY: box.y + 120,
  });
  await resizer.dispatchEvent("pointermove", {
    pointerId: 32, pointerType: "touch", isPrimary: true, buttons: 1, clientX: startX + 32, clientY: box.y + 120,
  });
  await page.keyboard.press("Escape");
  await expect.poll(width).toBe(360);
  expect(await page.evaluate(() => window.localStorage.getItem("repolens:sidebar-width:v1:/"))).toBe("360");

  await resizer.dispatchEvent("pointerdown", {
    pointerId: 33, pointerType: "pen", isPrimary: true, button: 0, clientX: startX, clientY: box.y + 160,
  });
  await resizer.dispatchEvent("pointermove", {
    pointerId: 33, pointerType: "pen", isPrimary: true, buttons: 1, clientX: startX + 16, clientY: box.y + 160,
  });
  await resizer.dispatchEvent("pointerup", {
    pointerId: 33, pointerType: "pen", isPrimary: true, button: 0, clientX: startX + 16, clientY: box.y + 160,
  });
  await expect.poll(width).toBe(376);
  expect(await page.evaluate(() => window.localStorage.getItem("repolens:sidebar-width:v1:/"))).toBe("376");

  await resizer.dispatchEvent("pointerdown", {
    pointerId: 34, pointerType: "touch", isPrimary: true, button: 0, clientX: startX, clientY: box.y + 200,
  });
  await resizer.dispatchEvent("pointermove", {
    pointerId: 34, pointerType: "touch", isPrimary: true, buttons: 1, clientX: startX + 24, clientY: box.y + 200,
  });
  await resizer.dispatchEvent("pointerup", {
    pointerId: 34, pointerType: "touch", isPrimary: true, button: 0, clientX: startX + 24, clientY: box.y + 200,
  });
  await expect.poll(width).toBe(400);
  expect(await page.evaluate(() => window.localStorage.getItem("repolens:sidebar-width:v1:/"))).toBe("400");
});

test("isolates widths by base path and safely handles invalid storage and defaults", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${siteURL}/view/${currentPath}/`);
  await page.evaluate(() => {
    window.localStorage.setItem("repolens:tree:preference", "expanded");
    window.localStorage.setItem("repolens:sidebar-width:v1:/", "360");
    window.localStorage.setItem("repolens:sidebar-width:v1:/docs/", "420");
  });
  await page.reload();
  await expect.poll(async () => Math.round((await page.locator(".sidebar").boundingBox())?.width ?? 0)).toBe(360);

  await page.goto(`${siteURL}/docs/view/${currentPath}/`);
  await expect.poll(async () => Math.round((await page.locator(".sidebar").boundingBox())?.width ?? 0)).toBe(420);

  await page.goto(`${siteURL}/view/${currentPath}/`);
  await page.evaluate(() => window.localStorage.setItem("repolens:sidebar-width:v1:/", "invalid"));
  await page.reload();
  await expect.poll(async () => Math.round((await page.locator(".sidebar").boundingBox())?.width ?? 0)).toBe(300);

  await page.evaluate(() => {
    document.documentElement.style.setProperty("--sidebar-width", "invalid");
    window.dispatchEvent(new Event("resize"));
  });
  await expect.poll(async () => Math.round((await page.locator(".sidebar").boundingBox())?.width ?? 0)).toBe(300);

  await page.evaluate(() => {
    document.documentElement.style.removeProperty("--sidebar-width");
    window.localStorage.setItem("repolens:sidebar-width:v1:/", "999");
  });
  await page.reload();
  await expect.poll(async () => Math.round((await page.locator(".sidebar").boundingBox())?.width ?? 0)).toBe(520);
  await page.setViewportSize({ width: 1024, height: 900 });
  await expect.poll(async () => Math.round((await page.locator(".sidebar").boundingBox())?.width ?? 0)).toBe(460);
  expect(await page.evaluate(() => window.localStorage.getItem("repolens:sidebar-width:v1:/"))).toBe("999");
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(async () => Math.round((await page.locator(".sidebar").boundingBox())?.width ?? 0)).toBe(520);
});

test("mirrors keyboard direction and preserves width across responsive modes", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`${siteURL}/right/view/${currentPath}/`);
  await page.evaluate(() => {
    window.localStorage.setItem("repolens:tree:preference", "expanded");
    window.localStorage.removeItem("repolens:sidebar-width:v1:/right/");
  });
  await page.reload();

  const resizer = page.getByRole("separator", { name: "Resize repository tree" });
  const sidebar = page.locator(".sidebar");
  const width = async (): Promise<number> => Math.round((await sidebar.boundingBox())?.width ?? 0);
  await resizer.focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(width).toBe(292);
  await page.keyboard.press("ArrowLeft");
  await expect.poll(width).toBe(300);
  await page.keyboard.press("Shift+ArrowLeft");
  await expect.poll(width).toBe(332);
  expect(await page.locator(".shell").evaluate((element) => getComputedStyle(element).transitionDuration)).toBe("0s");

  const rightBox = await resizer.boundingBox();
  if (!rightBox) throw new Error("right resizer box is unavailable");
  await page.mouse.move(rightBox.x + rightBox.width / 2, rightBox.y + 80);
  await page.mouse.down();
  await page.mouse.move(rightBox.x + rightBox.width / 2 - 32, rightBox.y + 80);
  await page.mouse.up();
  await expect.poll(width).toBe(364);

  await page.setViewportSize({ width: 720, height: 900 });
  await expect(resizer).toBeHidden();
  await expect(page.locator("#btn-tree")).toBeFocused();
  await expect(page.locator("body")).toHaveAttribute("data-tree-mode", "floating");
  await page.locator("#btn-tree").click();
  await expect(page.locator("#tree-overlay")).toBeVisible();
  await expect(resizer).toBeVisible();
  await expect(page.locator("#tree-overlay")).toHaveCSS("width", "364px");
  await resizer.press("ArrowLeft");
  await expect(page.locator("#tree-overlay")).toHaveCSS("width", "372px");
  const zoomOverflow = await page.evaluate(() => ({
    innerWidth: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    offenders: Array.from(document.querySelectorAll<HTMLElement>("body *"))
      .filter((element) => {
        const rect = element.getBoundingClientRect();
        return rect.right > window.innerWidth + 1 || rect.left < -1;
      })
      .slice(0, 12)
      .map((element) => ({
        className: element.className,
        id: element.id,
        left: element.getBoundingClientRect().left,
        right: element.getBoundingClientRect().right,
      })),
  }));
  expect(zoomOverflow.scrollWidth, JSON.stringify(zoomOverflow.offenders)).toBeLessThanOrEqual(zoomOverflow.innerWidth);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(async () => Math.round((await page.locator("#tree-overlay").boundingBox())?.width ?? 0)).toBe(343);
  await expect.poll(async () => Math.round((await page.locator("#content").boundingBox())?.width ?? 0)).toBeGreaterThanOrEqual(380);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.locator("#scrim").click({ position: { x: 10, y: 400 } });

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(resizer).toBeVisible();
  await expect.poll(width).toBe(372);
});

test("falls back when localStorage is unavailable", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript(() => {
    const getItem = Storage.prototype.getItem;
    const setItem = Storage.prototype.setItem;
    const removeItem = Storage.prototype.removeItem;
    Storage.prototype.getItem = function (key: string): string | null {
      if (key.startsWith("repolens:sidebar-width:")) throw new Error("storage unavailable");
      return getItem.call(this, key);
    };
    Storage.prototype.setItem = function (key: string, value: string): void {
      if (key.startsWith("repolens:sidebar-width:")) throw new Error("storage unavailable");
      setItem.call(this, key, value);
    };
    Storage.prototype.removeItem = function (key: string): void {
      if (key.startsWith("repolens:sidebar-width:")) throw new Error("storage unavailable");
      removeItem.call(this, key);
    };
  });
  const page = await context.newPage();
  await page.goto(`${siteURL}/view/${currentPath}/`);
  await expect.poll(async () => Math.round((await page.locator(".sidebar").boundingBox())?.width ?? 0)).toBe(300);
  const resizer = page.getByRole("separator", { name: "Resize repository tree" });
  await resizer.focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => Math.round((await page.locator(".sidebar").boundingBox())?.width ?? 0)).toBe(308);
  await context.close();
});

test("filters filenames when the preview denies browser storage access", async ({ page }) => {
  await page.addInitScript(() => {
    for (const name of ["localStorage", "sessionStorage"]) {
      Object.defineProperty(window, name, { get() { throw new DOMException("Unavailable", "SecurityError"); } });
    }
  });
  await page.goto(`${siteURL}/view/${currentPath}/`);
  const script = new URL(await page.locator("script[data-site-script]").evaluate(node => (node as HTMLScriptElement).src));
  expect(script.searchParams.get("v")).toMatch(/^[0-9a-f]{16}$/);
  await page.locator("#tree-src input").fill("other.md");
  await expect(page.locator("#tree-src [data-tree-matches] li.file")).toHaveCount(1);
  await expect(page.locator("#tree-src [data-tree-scroll]")).toBeHidden();
});


test("renders local Mermaid diagrams on navigation and reload with distinct flowchart inputs", async ({ page }) => {
  await page.goto(`${siteURL}/view/docs/other.md/`);
  await expect(page.locator('script[src$="mermaid.min.js"]')).toHaveCount(0);
  await page.locator('#content a[href*="diagrams.md"]').click();
  const charts = page.locator("pre.mermaid > svg");
  await expect(charts).toHaveCount(5);
  await expect(page.locator("pre.mermaid").first()).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  const edges = charts.first().locator("path.flowchart-link");
  await expect(edges).toHaveCount(5);
  const inputs = await edges.evaluateAll(paths => paths.map(path => {
    const edge = path as SVGPathElement;
    return Math.round(edge.getPointAtLength(edge.getTotalLength()).x);
  }));
  expect(new Set(inputs).size).toBe(5);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.reload();
  await expect(charts).toHaveCount(5);
  await expect(page.locator("pre.mermaid .error-icon")).toHaveCount(0);
  await expect.poll(() => charts.first().evaluate(svg =>
    svg.getBoundingClientRect().width / (svg as SVGSVGElement).viewBox.baseVal.width
  )).toBeGreaterThanOrEqual(0.749);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("previews README images, restores focus and preserves linked image navigation", async ({ page }) => {
  await page.goto(`${siteURL}/view/`);
  const mark = page.locator('#content img[alt="Mark"]');
  await mark.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Image and diagram viewer" });
  await expect(dialog).toBeVisible();
  const preview = dialog.locator("img");
  const initial = await preview.boundingBox();
  await dialog.getByRole("button", { name: "Zoom in" }).click();
  expect((await preview.boundingBox())!.width).toBeGreaterThan(initial!.width);
  await dialog.getByRole("button", { name: "Fit to window" }).click();
  expect((await preview.boundingBox())!.width).toBeCloseTo(initial!.width);
  const [download] = await Promise.all([
    page.waitForEvent("download"), dialog.getByRole("button", { name: "Download original" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("mark.png");
  expect(readFileSync(await download.path())).toEqual(readFileSync("../../../brand/assets/moss/desktop-1024.png"));
  await page.keyboard.press("Escape");
  await expect(mark).toBeFocused();
  await mark.click();
  await dialog.locator(".viewer-stage").click({ position: { x: 4, y: 4 } });
  await expect(dialog).toBeHidden();
  const linked = page.locator('#content img[alt="Linked"]');
  await expect(linked).not.toHaveAttribute("data-preview", "");
  await linked.click();
  await expect(page).toHaveURL(/docs\/other.md\/$/);
  await expect(dialog).toBeHidden();
});

test("previews Mermaid after PJAX and exports the entire diagram at any zoom", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.setViewportSize({ width: 360, height: 720 });
  await page.goto(`${siteURL}/view/docs/other.md/`);
  await page.locator('#content a[href*="diagrams.md"]').click();
  const chart = page.locator("pre.mermaid[data-preview]").first();
  const bounds = await chart.locator("svg").first().evaluate(svg => {
    const { width, height } = (svg as SVGSVGElement).viewBox.baseVal;
    return { width, height };
  });
  await chart.click();
  const dialog = page.locator("#media-viewer");
  await expect(dialog).toBeVisible();
  const preview = dialog.locator("img");
  await preview.hover();
  const before = await preview.boundingBox();
  await page.mouse.wheel(0, -400);
  await expect.poll(async () => (await preview.boundingBox())!.width).toBeGreaterThan(before!.width);
  const zoomed = await preview.boundingBox();
  await page.mouse.down();
  await page.mouse.move(100, 350);
  await page.mouse.up();
  expect((await preview.boundingBox())!.x).not.toBe(zoomed!.x);
  for (const format of ["SVG", "PNG"]) {
    const [download] = await Promise.all([
      page.waitForEvent("download"), dialog.getByRole("button", { name: `Download ${format}` }).click(),
    ]);
    const data = readFileSync(await download.path());
    if (format === "SVG") {
      expect(data.toString()).toContain("Result");
      expect(data.toString()).toContain(`width="${bounds.width}"`);
    } else {
      expect(data.readUInt32BE(16)).toBe(Math.round(bounds.width * 2));
      expect(data.readUInt32BE(20)).toBe(Math.round(bounds.height * 2));
    }
  }
  await dialog.getByRole("button", { name: "Close preview" }).click();
  await expect(chart).toBeFocused();
});
