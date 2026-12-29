(function () {
  "use strict";

  var body = document.body;
  var siteScriptURL = new URL(document.currentScript.src);
  var siteBasePath = siteScriptURL.pathname.replace(/_assets\/site\.js$/, "");
  var uiStrings = /* REPOLENS_UI_STRINGS */ {};
  var languagePreference = localGet(sitePreferenceKey("language"));
  var statePrefix = "repolens:tree:";
  var scrollKey = "repolens:tree:scroll";
  var treePreferenceKey = "repolens:tree:preference";
  var tocKey = "repolens:toc";
  var zoomKey = "repolens:zoom";
  var zooms = [0.9, 1, 1.1, 1.25];
  var layoutWidths = ["narrow", "standard", "full"];
  var layoutAlignments = ["left", "center", "right"];
  var layoutDefaults = {
    width: body.getAttribute("data-width") || "standard",
    align: body.getAttribute("data-align") || "left"
  };
  var layoutPreference;
  var sidebarMinWidth = 220;
  var sidebarMaxWidth = 520;
  var sidebarStoragePrefix = "repolens:sidebar-width:v1:";
  var floatingQuery = window.matchMedia ? window.matchMedia("(max-width: 1023px)") : null;
  var boundScrollContainers = typeof WeakSet === "function" ? new WeakSet() : null;
  var searchIndex = null, searchLoading = null, searchUnavailable = false, searchTrigger = null;
  var searchResults = [], searchSelected = 0;
  var sidebarPreferenceLoaded = false, sidebarPreferredWidth = null, sidebarDrag = null;
  var sidebarResizerFocused = false;
  var snapshotCheckInterval = 60000;
  var snapshotChecking = false;
  var snapshotStale = false;
  var glossaryTrigger = null;

  function $(id) {
    return document.getElementById(id);
  }

  function storageGet(store, key) {
    try {
      return window[store].getItem(key);
    } catch (_) {
      return null;
    }
  }

  function storageSet(store, key, value) {
    try {
      window[store].setItem(key, value);
    } catch (_) {
      return;
    }
  }

  function storageRemove(store, key) {
    try {
      window[store].removeItem(key);
    } catch (_) {
      return;
    }
  }

  function sessionGet(key) {
    return storageGet("sessionStorage", key);
  }

  function sessionSet(key, value) {
    storageSet("sessionStorage", key, value);
  }

  function localGet(key) {
    return storageGet("localStorage", key);
  }

  function localSet(key, value) {
    storageSet("localStorage", key, value);
  }

  function localRemove(key) {
    storageRemove("localStorage", key);
  }

  function sitePreferenceKey(name) {
    return "repolens:" + name + ":v1:" + siteBasePath;
  }

  function uiText(key) {
    var language = /^zh/i.test(document.documentElement.lang) ? "zh-CN" : "en";
    return uiStrings[language][key] || "";
  }

  function applyLanguage() {
    if (languagePreference !== "zh-CN" && languagePreference !== "en") {
      return;
    }
    document.documentElement.lang = languagePreference;
    var attributes = ["", "title", "aria-label", "placeholder", "data-glossary-index",
      "data-glossary-back", "data-glossary-close", "data-search-label", "data-search-placeholder",
      "data-search-intro", "data-search-empty", "data-search-unavailable", "data-search-files",
      "data-search-headings", "data-search-select", "data-search-open", "data-search-escape"];
    attributes.forEach(function (attribute) {
      var marker = attribute ? "data-i18n-" + attribute : "data-i18n";
      document.querySelectorAll("[" + marker + "]").forEach(function (element) {
        var text = uiText(element.getAttribute(marker));
        var param = element.getAttribute("data-i18n-param");
        if (!text) {
          return;
        }
        if (param !== null) {
          text = text.replace("%s", function () { return param; });
        }
        if (attribute) {
          element.setAttribute(attribute, text);
        } else {
          element.textContent = text;
        }
      });
    });
    document.querySelectorAll('#language-menu input').forEach(function (option) {
      option.checked = option.value === languagePreference;
    });
    if (body.getAttribute("data-search") === "open") {
      renderSearchResults($("search-input").value);
    }
  }

  function setLanguageMenu(open, focus) {
    var menu = $("language-menu");
    var button = $("btn-language");
    if (!menu || menu.hidden === !open) {
      return false;
    }
    menu.hidden = !open;
    button.setAttribute("aria-expanded", String(open));
    if (focus) {
      (open ? menu.querySelector("input:checked") : button).focus();
    }
    return true;
  }

  function showSnapshotNotice() {
    if (snapshotStale) {
      return;
    }
    snapshotStale = true;
    var notice = $("snapshot-notice");
    if (notice) {
      notice.hidden = false;
    }
  }

  function checkSnapshot() {
    var current = body.getAttribute("data-snapshot-id");
    var source = body.getAttribute("data-snapshot-src");
    if (!current || !source || snapshotChecking || snapshotStale || document.hidden || navigator.onLine === false) {
      return Promise.resolve();
    }
    var url;
    try {
      url = new URL(source, window.location.href);
      url.searchParams.set("repolens-check", String(Date.now()));
    } catch (_) {
      return Promise.resolve();
    }
    snapshotChecking = true;
    return window.fetch(url.href, {
      credentials: "same-origin",
      cache: "no-store"
    }).then(function (response) {
      if (!response.ok) {
        throw new Error("HTTP " + response.status);
      }
      return response.json();
    }).then(function (metadata) {
      if (metadata && typeof metadata.snapshot === "string" && metadata.snapshot && metadata.snapshot !== current) {
        showSnapshotNotice();
      }
    }).catch(function () {
      return;
    }).then(function () {
      snapshotChecking = false;
    });
  }

  function initSnapshotFreshness() {
    if (!body.hasAttribute("data-snapshot-id") || !body.hasAttribute("data-snapshot-src")) {
      return;
    }
    var reload = $("snapshot-reload");
    if (reload) {
      reload.addEventListener("click", function () {
        window.location.reload();
      });
    }
    window.setInterval(checkSnapshot, snapshotCheckInterval);
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) {
        checkSnapshot();
      }
    });
    window.addEventListener("online", checkSnapshot);
  }

  function sidebarStorageKey() {
    return sidebarStoragePrefix + siteBasePath;
  }

  function parseSidebarWidth(value) {
    if (!/^\d+$/.test(value || "")) {
      return null;
    }
    var width = Number(value);
    return Number.isSafeInteger(width) ? width : null;
  }

  function sidebarMaximumWidth() {
    var viewportLimit = isFloatingViewport() ? 0.88 : 0.45;
    return Math.max(sidebarMinWidth, Math.floor(Math.min(sidebarMaxWidth, window.innerWidth * viewportLimit)));
  }

  function clampSidebarWidth(value) {
    return Math.max(sidebarMinWidth, Math.min(sidebarMaximumWidth(), Math.round(value)));
  }

  function authorSidebarWidth() {
    var probe = document.createElement("div");
    probe.style.cssText = "position:absolute;visibility:hidden;width:var(--sidebar-width);";
    document.body.appendChild(probe);
    var width = probe.getBoundingClientRect().width;
    probe.remove();
    return Number.isFinite(width) && width > 0 ? width : null;
  }

  function updateSidebarARIA(width) {
    var resizer = $("sidebar-resizer");
    if (!resizer) {
      return;
    }
    resizer.setAttribute("aria-valuemin", String(sidebarMinWidth));
    resizer.setAttribute("aria-valuemax", String(sidebarMaximumWidth()));
    resizer.setAttribute("aria-valuenow", String(clampSidebarWidth(width)));
  }

  function applySidebarWidth() {
    var root = document.documentElement;
    var authorWidth = authorSidebarWidth();
    var width;
    if (sidebarPreferredWidth !== null) {
      width = clampSidebarWidth(sidebarPreferredWidth);
      root.style.setProperty("--sidebar-width-user", width + "px");
    } else if (authorWidth === null) {
      width = clampSidebarWidth(300);
      root.style.setProperty("--sidebar-width-user", width + "px");
    } else {
      width = clampSidebarWidth(authorWidth);
      root.style.removeProperty("--sidebar-width-user");
    }
    updateSidebarARIA(width);
    return width;
  }

  function applyTemporarySidebarWidth(width) {
    width = clampSidebarWidth(width);
    document.documentElement.style.setProperty("--sidebar-width-user", width + "px");
    updateSidebarARIA(width);
    return width;
  }

  function commitSidebarWidth(width) {
    sidebarPreferredWidth = clampSidebarWidth(width);
    applyTemporarySidebarWidth(sidebarPreferredWidth);
    localSet(sidebarStorageKey(), String(sidebarPreferredWidth));
  }

  function resetSidebarWidth() {
    sidebarPreferredWidth = null;
    localRemove(sidebarStorageKey());
    applySidebarWidth();
  }

  function finishSidebarDrag() {
    if (!sidebarDrag) {
      return;
    }
    var resizer = $("sidebar-resizer");
    if (resizer && resizer.hasPointerCapture && resizer.hasPointerCapture(sidebarDrag.pointerId)) {
      resizer.releasePointerCapture(sidebarDrag.pointerId);
    }
    sidebarDrag = null;
    body.removeAttribute("data-sidebar-resizing");
  }

  function cancelSidebarDrag() {
    if (!sidebarDrag) {
      return false;
    }
    sidebarPreferredWidth = sidebarDrag.originalPreference;
    applySidebarWidth();
    finishSidebarDrag();
    return true;
  }

  function updateSidebarResizerAvailability(preference) {
    var resizer = $("sidebar-resizer");
    var treeButton = $("btn-tree");
    if (!resizer) {
      return;
    }
    var hidden = !body.hasAttribute("data-overlay") && (isFloatingViewport() || preference !== "expanded");
    if (hidden) cancelSidebarDrag();
    resizer.tabIndex = hidden ? -1 : 0;
    resizer.setAttribute("aria-hidden", String(hidden));
    if (hidden && (document.activeElement === resizer || sidebarResizerFocused) && treeButton && treeButton.focus) {
      sidebarResizerFocused = false;
      treeButton.focus();
    }
  }

  function setupSidebarResizer() {
    var resizer = $("sidebar-resizer");
    if (!resizer) {
      return;
    }
    if (!sidebarPreferenceLoaded) {
      sidebarPreferredWidth = parseSidebarWidth(localGet(sidebarStorageKey()));
      sidebarPreferenceLoaded = true;
    }
    applySidebarWidth();
    updateSidebarResizerAvailability(savedTreePreference());
    if (resizer.getAttribute("data-bound") === "true") {
      return;
    }
    resizer.setAttribute("data-bound", "true");
    document.addEventListener("focusin", function (event) {
    if (!event.target.closest("#language-wrap")) {
      setLanguageMenu(false, false);
    }
      sidebarResizerFocused = event.target === resizer;
    });
    resizer.addEventListener("pointerdown", function (event) {
      if (!event.isPrimary || event.button !== 0 || resizer.tabIndex < 0) {
        return;
      }
      event.preventDefault();
      resizer.focus();
      var startWidth = applySidebarWidth();
      sidebarDrag = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startWidth: startWidth,
        currentWidth: startWidth,
        originalPreference: sidebarPreferredWidth
      };
      body.setAttribute("data-sidebar-resizing", "true");
      if (resizer.setPointerCapture) {
        try {
          resizer.setPointerCapture(event.pointerId);
        } catch (_) {
          resizer.removeAttribute("data-pointer-capture");
        }
      }
    });
    resizer.addEventListener("pointermove", function (event) {
      if (!sidebarDrag || event.pointerId !== sidebarDrag.pointerId) {
        return;
      }
      var delta = event.clientX - sidebarDrag.startX;
      if (body.getAttribute("data-tree-position") === "right") {
        delta = -delta;
      }
      sidebarDrag.currentWidth = applyTemporarySidebarWidth(sidebarDrag.startWidth + delta);
    });
    resizer.addEventListener("pointerup", function (event) {
      if (!sidebarDrag || event.pointerId !== sidebarDrag.pointerId) {
        return;
      }
      commitSidebarWidth(sidebarDrag.currentWidth);
      finishSidebarDrag();
    });
    resizer.addEventListener("pointercancel", function (event) {
      if (sidebarDrag && event.pointerId === sidebarDrag.pointerId) {
        cancelSidebarDrag();
      }
    });
    resizer.addEventListener("dblclick", function () {
      resetSidebarWidth();
    });
    resizer.addEventListener("keydown", function (event) {
      var width = applySidebarWidth();
      var step = event.shiftKey ? 32 : 8;
      if (event.key === "Enter") {
        event.preventDefault();
        resetSidebarWidth();
      } else if (event.key === "Home") {
        event.preventDefault();
        commitSidebarWidth(sidebarMinWidth);
      } else if (event.key === "End") {
        event.preventDefault();
        commitSidebarWidth(sidebarMaximumWidth());
      } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        var delta = event.key === "ArrowRight" ? step : -step;
        if (body.getAttribute("data-tree-position") === "right") {
          delta = -delta;
        }
        commitSidebarWidth(width + delta);
      }
    });
    window.addEventListener("resize", applySidebarWidth, { passive: true });
  }

  function keyFor(detail) {
    return statePrefix + (detail.getAttribute("data-tree-path") || "");
  }

  function applySavedDetailState(detail) {
    var saved = sessionGet(keyFor(detail));
    if (saved === "open") {
      detail.open = true;
    } else if (saved === "closed") {
      detail.open = false;
    }
  }

  function syncDetailPath(path, open, origin) {
    if (!path) {
      return;
    }
    Array.prototype.forEach.call(document.querySelectorAll("details[data-tree-path]"), function (detail) {
      if (detail !== origin && detail.getAttribute("data-tree-path") === path) {
        detail.open = open;
      }
    });
  }

  function bindDetails(root) {
    Array.prototype.forEach.call(root.querySelectorAll("details[data-tree-path]"), function (detail) {
      applySavedDetailState(detail);
      detail.addEventListener("toggle", function () {
        var path = detail.getAttribute("data-tree-path") || "";
        var state = detail.open ? "open" : "closed";
        if (detail.getAttribute("data-tree-bulk-state") === state) {
          detail.removeAttribute("data-tree-bulk-state");
          return;
        }
        detail.removeAttribute("data-tree-bulk-state");
        sessionSet(keyFor(detail), detail.open ? "open" : "closed");
        syncDetailPath(path, detail.open, detail);
      });
    });
  }

  function updateTreeDetails(open, paths) {
    var selected = null;
    if (paths) {
      selected = Object.create(null);
      paths.forEach(function (path) { selected[path] = true; });
    }
    var persisted = Object.create(null);
    var state = open ? "open" : "closed";
    Array.prototype.forEach.call(document.querySelectorAll("details[data-tree-path]"), function (detail) {
      var path = detail.getAttribute("data-tree-path") || "";
      if (!path || (selected && !selected[path])) {
        return;
      }
      if (!persisted[path]) {
        sessionSet(statePrefix + path, state);
        persisted[path] = true;
      }
      if (detail.open !== open) {
        detail.setAttribute("data-tree-bulk-state", state);
        detail.open = open;
      }
    });
  }

  function locateCurrentTreeItem(button) {
    var root = button.closest && button.closest("nav");
    var current = root && root.querySelector(".tree li.current");
    if (!current) {
      return;
    }
    var paths = [];
    var node = current.parentElement;
    while (node && node !== root) {
      if (node.tagName === "DETAILS" && node.hasAttribute("data-tree-path")) {
        paths.push(node.getAttribute("data-tree-path"));
      }
      node = node.parentElement;
    }
    updateTreeDetails(true, paths);
    var first = current.firstElementChild;
    var target = first && first.tagName === "DETAILS" ? first.querySelector("summary") : first;
    if (target && target.scrollIntoView) {
      window.requestAnimationFrame(function () {
        target.scrollIntoView({ block: "nearest" });
      });
    }
  }

  function runTreeAction(button) {
    var action = button.getAttribute("data-tree-action");
    if (action === "expand") {
      updateTreeDetails(true);
    } else if (action === "collapse") {
      updateTreeDetails(false);
    } else if (action === "locate") {
      locateCurrentTreeItem(button);
    }
  }

  function bindScroll(container) {
    if (!container || (boundScrollContainers && boundScrollContainers.has(container))) {
      return;
    }
    if (boundScrollContainers) {
      boundScrollContainers.add(container);
    }
    var savedScroll = parseInt(sessionGet(scrollKey) || "0", 10);
    if (!Number.isNaN(savedScroll)) {
      container.scrollTop = savedScroll;
    }
    var pending = false;
    container.addEventListener("scroll", function () {
      if (pending) {
        return;
      }
      pending = true;
      window.requestAnimationFrame(function () {
        pending = false;
        sessionSet(scrollKey, String(container.scrollTop));
      });
    }, { passive: true });
  }

  function isFloatingViewport() {
    return floatingQuery ? floatingQuery.matches : false;
  }

  function savedTreePreference() {
    return localGet(treePreferenceKey) === "collapsed" ? "collapsed" : "expanded";
  }

  function setOverlay(open) {
    var treeButton = $("btn-tree");
    var overlayTree = $("overlay-tree");
    var resizer = $("sidebar-resizer");
    var wasOpen = body.hasAttribute("data-overlay");
    if (resizer && open !== wasOpen) {
      cancelSidebarDrag();
      if (open) {
        $("tree-overlay").appendChild(resizer);
      } else {
        $("content").before(resizer);
      }
    }
    if (open) {
      body.setAttribute("data-overlay", "open");
      var first = overlayTree && overlayTree.querySelector("a, button, summary");
      if (first && first.focus) {
        first.focus();
      }
    } else {
      body.removeAttribute("data-overlay");
      if (wasOpen && treeButton && treeButton.focus) {
        treeButton.focus();
      }
    }
    updateSidebarResizerAvailability(savedTreePreference());
  }

  function applyTreeMode(preference) {
    var floating = isFloatingViewport();
    var treeButton = $("btn-tree");
    body.setAttribute("data-tree", preference);
    if (floating) {
      body.setAttribute("data-tree-mode", "floating");
    } else {
      body.removeAttribute("data-tree-mode");
    }
    if (treeButton) {
      treeButton.setAttribute("aria-pressed", String(preference === "expanded" && !floating));
    }
    updateSidebarResizerAvailability(preference);
  }

  function setTreePreference(preference) {
    localSet(treePreferenceKey, preference);
    applyTreeMode(preference);
  }

  function setupTreeDOM() {
    var treeSource = $("tree-src");
    var overlayTree = $("overlay-tree");
    if (treeSource && overlayTree) {
      overlayTree.innerHTML = treeSource.innerHTML;
      bindDetails(treeSource);
      bindDetails(overlayTree);
    } else {
      bindDetails(document);
    }
    Array.prototype.forEach.call(document.querySelectorAll("[data-tree-scroll]"), bindScroll);
    applyTreeMode(savedTreePreference());
    setupSidebarResizer();
  }

  function appendTreeMatches(source, result, query) {
    Array.prototype.forEach.call(source.children, function (item) {
      var link = item.firstElementChild;
      if (item.classList.contains("file")) {
        if (link.querySelector("span").textContent.toLowerCase().includes(query)) {
          result.appendChild(item.cloneNode(true));
        }
        return;
      }

      var details = link.nextElementSibling;
      var children = details.lastElementChild;
      var matches = children.cloneNode(false);
      appendTreeMatches(children, matches, query);
      if (!matches.childElementCount) {
        return;
      }

      var branch = item.cloneNode(false);
      var open = document.createElement("details");
      var summary = details.firstElementChild.cloneNode(true);
      summary.setAttribute("inert", "");
      open.open = true;
      open.append(summary, matches);
      branch.append(link.cloneNode(true), open);
      result.appendChild(branch);
    });
  }

  function updateTreeFilter(value) {
    var query = value.trim().toLowerCase();
    document.querySelectorAll("[data-tree-filter-input]").forEach(function (input) {
      if (input.value !== value) {
        input.value = value;
      }
      var nav = input.closest("nav");
      var original = nav.querySelector("[data-tree-scroll]");
      var previous = nav.querySelector("[data-tree-matches]");
      var empty = nav.querySelector("[data-tree-filter-empty]");
      if (previous) {
        previous.remove();
      }
      nav.querySelector("[data-tree-filter-clear]").hidden = !value;
      original.hidden = !!query;
      empty.hidden = true;
      nav.querySelectorAll("[data-tree-action]").forEach(function (button) {
        button.disabled = !!query;
      });
      if (!query) {
        return;
      }

      // Keep the original tree and its persisted expansion state untouched.
      var result = original.cloneNode(false);
      result.hidden = false;
      result.removeAttribute("data-tree-scroll");
      result.setAttribute("data-tree-matches", "");
      appendTreeMatches(original, result, query);
      if (result.childElementCount) {
        original.after(result);
      } else {
        empty.hidden = false;
      }
    });
  }

  function getZoomIndex() {
    var saved = parseInt(localGet(zoomKey) || "1", 10);
    if (Number.isNaN(saved)) {
      return 1;
    }
    return Math.max(0, Math.min(zooms.length - 1, saved));
  }

  function setZoomIndex(index) {
    localSet(zoomKey, String(index));
    applyZoom();
  }

  function applyZoom() {
    var index = getZoomIndex();
    var content = $("content");
    var readout = $("zoom-readout");
    if (content) {
      content.style.setProperty("--zoom", zooms[index]);
    }
    if (readout) {
      readout.textContent = Math.round(zooms[index] * 100) + "%";
    }
  }

  function loadLayoutPreference() {
    var key = sitePreferenceKey("layout");
    try {
      var saved = localGet(key);
      if (saved !== null) {
        var stored = JSON.parse(saved) || {};
        return {
          width: layoutWidths.indexOf(stored.width) >= 0 ? stored.width : undefined,
          align: layoutAlignments.indexOf(stored.align) >= 0 ? stored.align : undefined
        };
      }
      // The old origin-wide key has no path. Claim it once for the first site
      // that reads it rather than applying the same override to every site.
      var legacyKey = "repolens:width";
      var legacy = localGet(legacyKey);
      var width = legacy === "default" ? "standard" : legacy;
      if (layoutWidths.indexOf(width) >= 0) {
        var preference = { width: width };
        var migrated = JSON.stringify(preference);
        localSet(key, migrated);
        if (localGet(key) === migrated) {
          localRemove(legacyKey);
        }
        return preference;
      }
    } catch (_) {
      // A malformed value or unavailable storage still allows in-page changes.
    }
    return {};
  }

  function applyLayout() {
    if (!layoutPreference) {
      layoutPreference = loadLayoutPreference();
    }
    var width = layoutPreference.width || layoutDefaults.width;
    var align = layoutPreference.align || layoutDefaults.align;
    body.setAttribute("data-width", width);
    body.setAttribute("data-align", align);
    var menu = $("layout-menu");
    if (!menu) {
      return;
    }
    menu.querySelectorAll('input[type="radio"]').forEach(function (radio) {
      radio.checked = radio.value === (radio.name === "layout-width" ? width : align);
    });
    $("layout-align-options").disabled = width === "full";
  }

  function changeLayout(event) {
    var radio = event.target;
    var dimension = radio.name === "layout-width" ? "width" : "align";
    layoutPreference[dimension] = radio.value;
    localSet(sitePreferenceKey("layout"), JSON.stringify(layoutPreference));
    applyLayout();
  }

  function setLayoutMenu(open, restoreFocus) {
    var trigger = $("btn-layout");
    var menu = $("layout-menu");
    if (!trigger || !menu || menu.hidden === !open) {
      return false;
    }
    menu.hidden = !open;
    trigger.setAttribute("aria-expanded", String(open));
    if (open) {
      closeInfo();
      closeDownload();
      menu.querySelector('input[name="layout-width"]:checked').focus();
    } else if (restoreFocus) {
      trigger.focus();
    }
    return true;
  }

  function applyTOC() {
    var panel = $("toc-panel");
    var button = $("btn-toc");
    if (!panel || !button) {
      body.removeAttribute("data-toc");
      return;
    }
    var open = localGet(tocKey) === "open";
    if (open) {
      body.setAttribute("data-toc", "open");
    } else {
      body.removeAttribute("data-toc");
    }
    button.setAttribute("aria-pressed", String(open));
    updateTOCActive();
  }

  function setTOC(open) {
    localSet(tocKey, open ? "open" : "closed");
    applyTOC();
  }

  function updateTOCActive() {
    var panel = $("toc-panel");
    if (!panel) {
      return;
    }
    var current = null;
    Array.prototype.forEach.call(document.querySelectorAll("#content h1[id], #content h2[id], #content h3[id], #content h4[id], #content h5[id], #content h6[id]"), function (heading) {
      if (heading.getBoundingClientRect().top < 90) {
        current = heading.id;
      }
    });
    Array.prototype.forEach.call(panel.querySelectorAll("a"), function (link) {
      link.classList.toggle("active", link.getAttribute("href") === "#" + current);
    });
  }

  function sizeInfoPanel() {
    if (body.getAttribute("data-info") !== "open") return;
    var panel = document.querySelector(".info-panel");
    var anchor = $("btn-info").getBoundingClientRect();
    panel.style.setProperty("--info-available", (anchor.right - 8) + "px");
    panel.style.setProperty("--info-height", (window.innerHeight - anchor.bottom - 14) + "px");
    var toggle = $("toggle-commit");
    if (!toggle || toggle.getAttribute("aria-expanded") === "true") return;
    var message = $("commit-message");
    toggle.hidden = true;
    toggle.hidden = message.scrollWidth <= message.clientWidth && !message.textContent.includes("\n");
  }

  window.addEventListener("resize", sizeInfoPanel);

  function closeInfo() {
    var button = $("btn-info");
    body.removeAttribute("data-info");
    if (button) {
      button.setAttribute("aria-pressed", "false");
    }
  }

  function closeDownload() {
    var wrap = $("dl-wrap");
    if (wrap) {
      wrap.setAttribute("data-open", "false");
    }
    var dlButton = $("btn-dl");
    if (dlButton) {
      dlButton.setAttribute("aria-expanded", "false");
    }
  }

  var feedbackTimer;
  function showFeedback(key) {
    var notice = $("action-feedback");
    if (!notice) return;
    window.clearTimeout(feedbackTimer);
    notice.setAttribute("data-i18n", key);
    notice.textContent = uiText(key);
    feedbackTimer = window.setTimeout(function () {
      notice.removeAttribute("data-i18n");
      notice.textContent = "";
    }, key.endsWith("failed") ? 7000 : 3000);
  }

  function setupCodeTools() {
    var template = $("code-tools-template");
    if (!template) return;
    document.querySelectorAll("#content .markdown-fence").forEach(function (block) {
      var tools = template.content.firstElementChild.cloneNode(true);
      var button = tools.querySelector("button");
      button.title = uiText("copy_code");
      button.setAttribute("aria-label", button.title);
      tools.querySelector(".code-language").textContent = block.dataset.codeLanguage;
      block.prepend(tools);
    });
  }

  function copyCode(button) {
    var block = button.closest(".markdown-fence");
    // Chroma can put line numbers in a separate table cell or inline with code.
    var codes = block.querySelectorAll("pre > code");
    if (!codes.length) return;
    var code = codes[codes.length - 1].cloneNode(true);
    code.querySelectorAll(".ln, .lnt").forEach(function (number) { number.remove(); });
    copyText(code.textContent, "code_copied", "code_copy_failed");
  }

  function copyPath() {
    var node = document.querySelector("[data-page-path]");
    if (node && node.textContent) copyText(node.textContent, "path_copied", "copy_failed");
  }

  async function copyText(text, successKey, failureKey) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        showFeedback(successKey);
        return;
      } catch (_) {
        // Try the selection-based clipboard API when permission is denied.
      }
    }
    showFeedback(fallbackCopy(text) ? successKey : failureKey);
  }

  function fallbackCopy(text) {
    var input = document.createElement("textarea");
    input.value = text;
    input.setAttribute("readonly", "");
    input.style.position = "fixed";
    input.style.opacity = "0";
    document.body.appendChild(input);
    var previousFocus = document.activeElement;
    input.select();
    try {
      return document.execCommand("copy");
    } catch (_) {
      return false;
    } finally {
      document.body.removeChild(input);
      if (previousFocus && previousFocus.focus) previousFocus.focus({ preventScroll: true });
    }
  }

  function searchModal() { return $("search-modal"); }
  function searchText(key) {
    var modal = searchModal();
    return modal ? modal.getAttribute("data-search-" + key) || "" : "";
  }
  function emptySearch(text) {
    var box = $("search-results");
    if (!box) { return; }
    box.textContent = "";
    var empty = document.createElement("div");
    empty.className = "search-empty";
    empty.append(icon("icon-search"), document.createTextNode(text));
    box.appendChild(empty);
  }
  function icon(name) {
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    var use = document.createElementNS("http://www.w3.org/2000/svg", "use");
    svg.setAttribute("class", "icon"); svg.setAttribute("aria-hidden", "true");
    use.setAttribute("href", "#" + name); svg.appendChild(use);
    return svg;
  }
  function markText(parent, text, query) {
    var start = text.toLowerCase().indexOf(query.toLowerCase());
    if (!query || start < 0) { parent.appendChild(document.createTextNode(text)); return; }
    parent.appendChild(document.createTextNode(text.slice(0, start)));
    var mark = document.createElement("mark");
    mark.textContent = text.slice(start, start + query.length); parent.appendChild(mark);
    parent.appendChild(document.createTextNode(text.slice(start + query.length)));
  }
  function basename(repoPath) {
    var parts = String(repoPath || "").split("/");
    return parts[parts.length - 1] || repoPath;
  }
  function loadSearchIndex() {
    var modal = searchModal();
    if (!modal) { return Promise.reject(new Error("search disabled")); }
    if (searchIndex) { return Promise.resolve(searchIndex); }
    if (searchLoading) { return searchLoading; }
    searchLoading = window.fetch(modal.getAttribute("data-search-src"), { credentials: "same-origin" }).then(function (response) {
      if (!response.ok) { throw new Error("HTTP " + response.status); }
      return response.json();
    }).then(function (data) {
      searchIndex = data && Array.isArray(data.docs) ? data : { docs: [] };
      searchIndex.docs.sort(function (a, b) { return String(a.path).localeCompare(String(b.path)); });
      // 上次失败后的重试成功要解除"不可用"标记，否则搜索永久失效。
      searchUnavailable = false;
      return searchIndex;
    }).catch(function (error) {
      searchUnavailable = true;
      searchLoading = null;
      throw error;
    });
    return searchLoading;
  }
  function buildSearchResults(query) {
    var lower = query.toLowerCase(), files = [], headings = [];
    (searchIndex ? searchIndex.docs : []).forEach(function (doc) {
      var base = basename(doc.path);
      var label = doc.title && doc.title !== base ? base + " · " + doc.title : base;
      if ((label + " " + doc.path).toLowerCase().indexOf(lower) >= 0) { files.push({ type: "file", label: label, hint: doc.path, view: doc.view }); }
      (doc.headings || []).forEach(function (heading) {
        if (String(heading.text || "").toLowerCase().indexOf(lower) >= 0) { headings.push({ type: "heading", label: heading.text, hint: doc.path, view: doc.view, anchor: heading.anchor }); }
      });
    });
    return files.concat(headings);
  }
  function renderSearchResults(query) {
    var box = $("search-results");
    query = query.trim();
    if (!box) { return; }
    if (searchUnavailable || !query) {
      searchResults = []; searchSelected = 0;
      emptySearch(searchText(searchUnavailable ? "unavailable" : "intro"));
      return;
    }
    searchResults = buildSearchResults(query);
    searchSelected = 0; box.textContent = "";
    if (!searchResults.length) { emptySearch(searchText("empty")); return; }
    var lastType = "";
    searchResults.forEach(function (item, index) {
      if (item.type !== lastType) {
        var group = document.createElement("div");
        group.className = "search-group"; group.textContent = item.type === "file" ? searchText("files") : searchText("headings"); box.appendChild(group);
        lastType = item.type;
      }
      var row = document.createElement("div");
      var label = document.createElement("span"), hint = document.createElement("small");
      row.className = "search-item" + (index === searchSelected ? " selected" : ""); row.setAttribute("data-search-index", String(index));
      row.appendChild(icon(item.type === "file" ? "icon-file" : "icon-toc"));
      markText(label, item.label, query); hint.textContent = item.hint;
      row.appendChild(label); row.appendChild(hint); box.appendChild(row);
    });
  }
  function selectSearch(delta) {
    if (!searchResults.length) { return; }
    searchSelected = (searchSelected + delta + searchResults.length) % searchResults.length;
    Array.prototype.forEach.call(document.querySelectorAll(".search-item"), function (item, index) {
      item.classList.toggle("selected", index === searchSelected);
      if (index === searchSelected) { item.scrollIntoView({ block: "nearest" }); }
    });
  }
  function closeSearch() {
    var input = $("search-input");
    body.removeAttribute("data-search");
    searchResults = []; searchSelected = 0;
    if (input) { input.value = ""; }
    emptySearch(searchText("intro"));
    if (searchTrigger && document.body.contains(searchTrigger) && searchTrigger.focus) { searchTrigger.focus(); }
    searchTrigger = null;
  }
  function openSearch(trigger) {
    var input = $("search-input");
    if (!input) { return; }
    searchTrigger = trigger || document.activeElement;
    body.setAttribute("data-search", "open");
    setOverlay(false); closeInfo(); closeDownload();
    input.disabled = false;
    input.placeholder = searchText("placeholder");
    input.focus();
    loadSearchIndex().then(function () { renderSearchResults(input.value); }).catch(function () {
      input.value = ""; input.disabled = true;
      emptySearch(searchText("unavailable"));
    });
  }
  function goSearchResult(item) {
    if (!item) { return; }
    var modal = searchModal();
    var target = (modal ? modal.getAttribute("data-search-root") || "" : "") + item.view + (item.anchor ? "#" + item.anchor : "");
    var url = sameOriginURL(target);
    closeSearch();
    if (!url) {
      window.location.href = target;
      return;
    }
    fetchPage(url, true).catch(function () { window.location.href = url.href; });
  }
  function applyToolbarState() {
    applyZoom();
    applyLayout();
    applyTOC();
    closeInfo();
    closeDownload();
  }

  function sameOriginURL(href) {
    try {
      return new URL(href, window.location.href);
    } catch (_) {
      return null;
    }
  }

  function isPjaxLink(link) {
    var raw = link ? link.getAttribute("href") : "";
    if (!link || link.target || link.hasAttribute("download") || !raw || raw.charAt(0) === "#") {
      return false;
    }
    var url = sameOriginURL(raw);
    return !!url && url.origin === window.location.origin && url.pathname.indexOf(siteBasePath + "view/") === 0;
  }

  function glossaryAppendix() {
    return $("glossary");
  }

  function glossaryDrawer() {
    return $("glossary-drawer");
  }

  function glossaryIsOpen() {
    return body.getAttribute("data-glossary") === "open";
  }

  function glossaryFocusables() {
    var drawer = glossaryDrawer();
    if (!drawer) {
      return [];
    }
    return Array.prototype.filter.call(drawer.querySelectorAll("a[href], button, [tabindex]:not([tabindex='-1'])"), function (el) {
      return !el.hidden && !el.disabled && el.getAttribute("aria-hidden") !== "true";
    });
  }

  function closeGlossary(restoreFocus) {
    if (!glossaryIsOpen()) {
      return;
    }
    body.removeAttribute("data-glossary");
    var drawer = glossaryDrawer();
    var scrim = $("glossary-scrim");
    if (drawer) {
      drawer.hidden = true;
      drawer.setAttribute("aria-hidden", "true");
    }
    if (scrim) {
      scrim.hidden = true;
    }
    var trigger = glossaryTrigger;
    glossaryTrigger = null;
    if (restoreFocus && trigger && trigger.focus) {
      trigger.focus();
    }
  }

  function openGlossaryDrawer(trigger) {
    var drawer = glossaryDrawer();
    if (!drawer) {
      return;
    }
    glossaryTrigger = trigger || document.activeElement;
    body.setAttribute("data-glossary", "open");
    drawer.hidden = false;
    drawer.setAttribute("aria-hidden", "false");
    var scrim = $("glossary-scrim");
    if (scrim) {
      scrim.hidden = false;
    }
    var items = glossaryFocusables();
    if (items.length && items[0].focus) {
      items[0].focus();
    }
  }

  function showGlossaryIndex() {
    var appendix = glossaryAppendix();
    var bodyEl = $("glossary-drawer-body");
    var titleEl = $("glossary-drawer-title");
    var back = $("glossary-drawer-back");
    if (!appendix || !bodyEl) {
      return;
    }
    if (titleEl) {
      titleEl.textContent = appendix.getAttribute("data-glossary-index") || "";
    }
    if (back) {
      back.hidden = true;
    }
    bodyEl.textContent = "";
    var list = document.createElement("ul");
    list.className = "glossary-index";
    Array.prototype.forEach.call(appendix.querySelectorAll(".glossary-entry"), function (entry) {
      var key = entry.getAttribute("data-glossary");
      var title = entry.querySelector(".glossary-title");
      var alias = entry.querySelector(".glossary-alias");
      var item = document.createElement("li");
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "glossary-index-item";
      btn.setAttribute("data-glossary", key || "");
      if (title) {
        var titleSpan = document.createElement("span");
        titleSpan.className = "glossary-index-title";
        titleSpan.innerHTML = title.innerHTML;
        btn.appendChild(titleSpan);
      }
      if (alias && alias.innerHTML) {
        var aliasEl = document.createElement("span");
        aliasEl.className = "glossary-index-alias";
        aliasEl.innerHTML = alias.innerHTML;
        btn.appendChild(aliasEl);
      }
      item.appendChild(btn);
      list.appendChild(item);
    });
    bodyEl.appendChild(list);
  }

  function showGlossaryDetail(key) {
    var appendix = glossaryAppendix();
    var entry = appendix && key ? appendix.querySelector('.glossary-entry[data-glossary="' + key + '"]') : null;
    var bodyEl = $("glossary-drawer-body");
    var titleEl = $("glossary-drawer-title");
    var back = $("glossary-drawer-back");
    if (!entry || !bodyEl) {
      return;
    }
    if (titleEl) {
      var sourceTitle = entry.querySelector(".glossary-title");
      titleEl.textContent = "";
      if (sourceTitle) {
        Array.prototype.forEach.call(sourceTitle.childNodes, function (node) {
          titleEl.appendChild(node.cloneNode(true));
        });
      }
    }
    if (back) {
      back.hidden = false;
    }
    bodyEl.textContent = "";
    var clone = entry.cloneNode(true);
    clone.removeAttribute("id");
    var clonedTitle = clone.querySelector(".glossary-title");
    if (clonedTitle) {
      clonedTitle.remove();
    }
    bodyEl.appendChild(clone);
  }

  function openGlossaryTerm(key, trigger) {
    showGlossaryDetail(key);
    openGlossaryDrawer(trigger);
  }

  function fetchPage(url, push) {
    closeGlossary(false);
    return window.fetch(url.href, { credentials: "same-origin" }).then(function (response) {
      if (!response.ok) {
        throw new Error("HTTP " + response.status);
      }
      return response.text();
    }).then(function (html) {
      var doc = new DOMParser().parseFromString(html, "text/html");
      var nextTopbar = doc.querySelector(".topbar");
      var nextContent = doc.querySelector("#content");
      var nextTree = doc.querySelector("#tree-src");
      if (!nextTopbar || !nextContent || !nextTree) {
        throw new Error("missing pjax targets");
      }
      var nextSiteScript = doc.querySelector('script[data-site-script], script[src$="_assets/site.js"]');
      if (!nextSiteScript || new URL(nextSiteScript.getAttribute("src"), url).href !== siteScriptURL.href) {
        throw new Error("different pjax deployment");
      }
      if (push) {
        window.history.pushState({ pjax: true }, "", url.href);
      }
      document.title = doc.title;
      document.documentElement.lang = doc.documentElement.lang;
      var nextIcons = doc.querySelector(".icon-sprite");
      var currentIcons = document.querySelector(".icon-sprite");
      if (nextIcons && currentIcons) {
        currentIcons.replaceWith(nextIcons);
      }
      var nextKind = doc.body && doc.body.getAttribute("data-page-kind");
      if (nextKind) {
        body.setAttribute("data-page-kind", nextKind);
      }
      var nextSnapshot = doc.body && doc.body.getAttribute("data-snapshot-id");
      if (nextSnapshot && nextSnapshot !== body.getAttribute("data-snapshot-id")) {
        showSnapshotNotice();
      }
      document.querySelector(".topbar").outerHTML = nextTopbar.outerHTML;
      $("content").outerHTML = nextContent.outerHTML;
      $("tree-src").innerHTML = nextTree.innerHTML;
      replaceOptional("#toc-panel", doc);
      replaceOptional("#search-modal", doc);
      replaceOptional("#glossary-ui", doc);
      loadMermaidIfNeeded(doc);
      setupTreeDOM();
      setupCodeTools();
      if (viewer) viewer.setup();
      applyLanguage();
      applyToolbarState();
      initMermaid();
      scrollAfterPjax(url);
    });
  }

  // pjax 换页后手动定位：带 fragment 滚到锚点（含搜索章节跳转），否则回页顶。
  function scrollAfterPjax(url) {
    var hash = url.hash ? decodeURIComponent(url.hash.slice(1)) : "";
    var target = hash ? document.getElementById(hash) : null;
    if (target && target.scrollIntoView) {
      target.scrollIntoView();
    } else {
      window.scrollTo(0, 0);
    }
  }

  function replaceOptional(selector, doc) {
    var current = document.querySelector(selector);
    var next = doc.querySelector(selector);
    if (current && next) {
      current.outerHTML = next.outerHTML;
    } else if (current) {
      current.remove();
    } else if (next) {
      document.querySelector(".overlay").insertAdjacentHTML("afterend", next.outerHTML);
    }
  }

  // Share a single modal and gesture state across document navigations.
  function createMediaViewer() {
    var dialog = $("media-viewer");
    if (!dialog || !dialog.showModal) return null;
    var stage = dialog.querySelector(".viewer-stage");
    var image = stage.querySelector("img");
    var tools = dialog.querySelector(".viewer-tools");
    var notice = dialog.querySelector(".viewer-notice");
    var pointers = new Map();
    var triggers = new WeakSet();
    var source, diagram, width, height, scale, fitScale, x, y, readout;
    var backdropPress = null;

    function enable(element) {
      if (element.closest("a, button, [contenteditable]") ||
          !element.closest("#content .page-markdown, #content .readme")) return;
      triggers.add(element);
      element.setAttribute("data-preview", "");
      element.setAttribute("role", "button");
      element.setAttribute("aria-haspopup", "dialog");
      element.tabIndex = 0;
      if (!element.title) {
        element.dataset.i18nTitle = "viewer_open";
        element.title = uiText("viewer_open");
      }
      if (!element.getAttribute("alt") && !element.hasAttribute("aria-label")) {
        element.dataset.i18nAriaLabel = "viewer_open";
        element.setAttribute("aria-label", uiText("viewer_open"));
      }
    }

    function setup() {
      if (dialog.open) dialog.close();
      document.querySelectorAll("#content :is(.page-markdown, .readme) img:not(.mermaid img)").forEach(enable);
    }

    function draw() {
      var limitX = Math.max(0, (width * scale - stage.clientWidth) / 2 + 16);
      var limitY = Math.max(0, (height * scale - stage.clientHeight) / 2 + 16);
      x = Math.max(-limitX, Math.min(limitX, x));
      y = Math.max(-limitY, Math.min(limitY, y));
      image.style.transform = "translate(-50%, -50%) translate(" + x + "px," + y + "px) scale(" + scale + ")";
      readout.textContent = Math.round(scale * 100) + "%";
    }

    function fit() {
      fitScale = Math.min(1, Math.max(1, stage.clientWidth - 32) / width, Math.max(1, stage.clientHeight - 32) / height);
      scale = fitScale;
      x = y = 0;
      draw();
    }

    function zoom(factor, from, to) {
      var rect = stage.getBoundingClientRect();
      var center = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      from = from || center;
      to = to || from;
      var next = Math.max(fitScale, Math.min(12, scale * factor));
      x = to.x - center.x - (from.x - center.x - x) * next / scale;
      y = to.y - center.y - (from.y - center.y - y) * next / scale;
      scale = next;
      draw();
    }

    function save(blob, name) {
      var link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = name;
      link.click();
      setTimeout(function () { URL.revokeObjectURL(link.href); }, 30000);
    }

    function exportSVG(svg) {
      var copy = svg.cloneNode(true);
      copy.removeAttribute("style");
      copy.setAttribute("width", width);
      copy.setAttribute("height", height);
      // A downloaded SVG can be opened as an active document.
      copy.querySelectorAll("script, iframe, object, embed, animate, set, animateTransform, animateMotion").forEach(function (node) { node.remove(); });
      copy.querySelectorAll("*").forEach(function (node) {
        Array.from(node.attributes).forEach(function (attr) {
          if (/^on/i.test(attr.name) || (/^(href|src)$/i.test(attr.localName) && !/^(#|data:image\/)/i.test(attr.value))) {
            node.removeAttributeNode(attr);
          }
        });
      });
      return new XMLSerializer().serializeToString(copy);
    }

    async function download(format) {
      var trigger = source;
      notice.textContent = "";
      try {
        if (format === "original") {
          var url = new URL(image.src);
          var name = decodeURIComponent(url.pathname.split("/").pop()) || "image";
          if (url.protocol === "data:") name = "image";
          if (url.origin === location.origin || url.protocol === "data:") {
            var link = document.createElement("a");
            link.href = url.href;
            link.download = name;
            link.click();
          } else {
            var response = await fetch(url, { credentials: "omit" });
            if (!response.ok) throw new Error("Image unavailable");
            save(await response.blob(), name);
          }
        } else if (format === "svg") {
          save(new Blob([diagram], { type: "image/svg+xml;charset=utf-8" }), "diagram.svg");
        } else {
          var ratio = Math.min(2, 8192 / width, 8192 / height, Math.sqrt(16000000 / (width * height)));
          var canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(width * ratio));
          canvas.height = Math.max(1, Math.round(height * ratio));
          var ctx = canvas.getContext("2d");
          ctx.fillStyle = getComputedStyle(body).backgroundColor;
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await image.decode();
          if (source !== trigger) return;
          ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
          var png = await new Promise(function (resolve) { canvas.toBlob(resolve, "image/png"); });
          if (!png) throw new Error("Canvas encoding failed");
          save(png, "diagram.png");
        }
      } catch (_) {
        if (source === trigger) notice.textContent = uiText(format === "png" ? "viewer_png_error" : "viewer_error");
      }
    }

    function button(key, icon, action, text) {
      var btn = document.createElement("button");
      btn.className = "tb-btn";
      btn.type = "button";
      btn.title = uiText(key);
      btn.setAttribute("aria-label", btn.title);
      if (icon) btn.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#icon-' + icon + '"></use></svg>';
      if (text) btn.append(text);
      btn.addEventListener("click", action);
      tools.append(btn);
      return btn;
    }

    function open(target) {
      var svg = target.matches("pre") && target.querySelector("svg");
      if (dialog.open || (!svg && !target.naturalWidth)) return;
      width = svg ? svg.viewBox.baseVal.width : target.naturalWidth;
      height = svg ? svg.viewBox.baseVal.height : target.naturalHeight;
      if (!(width > 0 && height > 0)) return;
      source = target;
      diagram = svg ? exportSVG(svg) : null;
      image.alt = target.alt || (svg && svg.getAttribute("aria-roledescription")) || uiText("viewer_title");
      image.src = svg ? "data:image/svg+xml;charset=utf-8," + encodeURIComponent(diagram) : target.currentSrc || target.src;
      image.style.width = width + "px";
      image.style.height = height + "px";
      image.classList.toggle("viewer-diagram", !!svg);
      tools.replaceChildren();
      button("zoom_out", "minus", function () { zoom(0.8); });
      readout = document.createElement("span");
      tools.append(readout);
      button("zoom_in", "plus", function () { zoom(1.25); });
      button("viewer_fit", "fit", fit);
      tools.append(document.createElement("i"));
      if (svg) {
        button("viewer_svg", null, function () { download("svg"); }, "SVG");
        button("viewer_png", null, function () { download("png"); }, "PNG");
      } else {
        button("viewer_original", "download", function () { download("original"); });
      }
      tools.append(document.createElement("i"));
      var close = button("viewer_close", "close", function () { dialog.close(); });
      dialog.showModal();
      fit();
      close.focus({ preventScroll: true });
    }

    function gesture() {
      var points = Array.from(pointers.values());
      var a = points[0], b = points[1] || a;
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(b.x - a.x, b.y - a.y) };
    }
    stage.addEventListener("pointerdown", function (e) {
      if (e.button !== 0) return;
      backdropPress = !pointers.size && e.target === stage ? e : null;
      stage.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, e);
    });
    stage.addEventListener("pointermove", function (e) {
      if (!pointers.has(e.pointerId)) return;
      if (backdropPress && Math.hypot(e.x - backdropPress.x, e.y - backdropPress.y) > 5) backdropPress = null;
      var before = gesture();
      pointers.set(e.pointerId, e);
      var after = gesture();
      zoom(before.distance ? after.distance / before.distance : 1, before, after);
    });
    stage.addEventListener("lostpointercapture", function (e) { pointers.delete(e.pointerId); });
    stage.addEventListener("pointerup", function (e) {
      if (backdropPress && e.pointerId === backdropPress.pointerId) dialog.close();
      backdropPress = null;
    });
    stage.addEventListener("wheel", function (e) {
      e.preventDefault();
      zoom(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.003)), e);
    }, { passive: false });
    dialog.addEventListener("click", function (e) {
      if (e.target === dialog) dialog.close();
    });
    dialog.addEventListener("keydown", function (e) {
      e.stopPropagation();
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "+" || e.key === "=") zoom(1.25);
      else if (e.key === "-") zoom(0.8);
      else if (e.key === "0") fit();
      else if (/^Arrow/.test(e.key)) {
        x += e.key === "ArrowLeft" ? 40 : e.key === "ArrowRight" ? -40 : 0;
        y += e.key === "ArrowUp" ? 40 : e.key === "ArrowDown" ? -40 : 0;
        draw();
      } else return;
      e.preventDefault();
    });
    dialog.addEventListener("close", function () {
      if (dialog.open) return;
      pointers.clear();
      backdropPress = null;
      image.removeAttribute("src");
      notice.textContent = "";
      if (source && source.isConnected) source.focus({ preventScroll: true });
      source = diagram = null;
    });
    window.addEventListener("resize", function () { if (dialog.open) fit(); });
    document.addEventListener("click", function (e) {
      var target = e.target.closest("[data-preview]");
      if (triggers.has(target) && !e.defaultPrevented && !e.target.closest("a,button") && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) open(target);
    });
    document.addEventListener("keydown", function (e) {
      if (triggers.has(e.target) && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        open(e.target);
      }
    });
    return { setup: setup, enable: enable };
  }

  function loadMermaidIfNeeded(doc) {
    if (window.mermaid || !doc.querySelector('script[src$="mermaid.min.js"]')) {
      return;
    }
    var script = document.createElement("script");
    script.defer = true;
    script.src = new URL("mermaid.min.js", siteScriptURL).href;
    script.onload = initMermaid;
    document.body.appendChild(script);
  }

  function initMermaid() {
    if (!window.mermaid || !document.querySelector(".mermaid")) {
      return;
    }
    window.mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      fontFamily: getComputedStyle(document.documentElement).getPropertyValue("--font-body").trim(),
      theme: window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "default"
    });
    if (typeof window.mermaid.run === "function") {
      window.mermaid.run({
        querySelector: ".mermaid",
        postRenderCallback: function (id) {
          var svg = document.getElementById(id);
          if (viewer && svg && svg.parentElement.matches("pre.mermaid") && !svg.querySelector(".error-icon")) viewer.enable(svg.parentElement);
          if (svg && svg.matches("svg.flowchart") && svg.viewBox.baseVal.width > 0) {
            // Keep the default 16px labels at 12px or larger on narrow screens.
            svg.style.minWidth = svg.viewBox.baseVal.width * 0.75 + "px";
          }
        }
      });
    } else if (typeof window.mermaid.init === "function") {
      window.mermaid.init(undefined, document.querySelectorAll(".mermaid"));
    }
  }

  document.addEventListener("click", function (event) {
    var target = event.target;
    if (!target.closest("#language-wrap")) {
      setLanguageMenu(false, false);
    }
    if (!target.closest("#layout-wrap")) {
      setLayoutMenu(false, false);
    }
    var link = target.closest && target.closest("a");
    if (link && link.classList.contains("term") && !link.closest(".glossary-appendix") && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      openGlossaryTerm(link.getAttribute("data-glossary"), link);
      return;
    }
    if (link && isPjaxLink(link) && !event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      setOverlay(false);
      closeSearch();
      fetchPage(sameOriginURL(link.href), true).catch(function () {
        window.location.href = link.href;
      });
      return;
    }

    var button = target.closest && target.closest("button");
    if (button && button.hasAttribute("data-tree-action")) {
      runTreeAction(button);
    } else if (button && button.id === "btn-tree") {
      if (!isFloatingViewport() && savedTreePreference() === "expanded") {
        setTreePreference("collapsed");
      } else {
        setOverlay(true);
      }
    } else if (button && button.id === "btn-pin-tree") {
      setOverlay(false);
      setTreePreference("expanded");
    } else if (button && button.id === "btn-back") {
      window.history.back();
    } else if (button && button.id === "btn-fwd") {
      window.history.forward();
    } else if (button && button.id === "btn-toc") {
      setTOC(body.getAttribute("data-toc") !== "open");
    } else if (button && button.id === "btn-zoom-out") {
      setZoomIndex(Math.max(0, getZoomIndex() - 1));
    } else if (button && button.id === "btn-zoom-in") {
      setZoomIndex(Math.min(zooms.length - 1, getZoomIndex() + 1));
    } else if (button && button.id === "btn-layout") {
      setLayoutMenu($("layout-menu").hidden, true);
    } else if (button && button.id === "layout-reset") {
      layoutPreference = {};
      localRemove(sitePreferenceKey("layout"));
      applyLayout();
      setLayoutMenu(false, true);
      showFeedback("layout_restored");
    } else if (button && button.id === "btn-language") {
      setLanguageMenu($("language-menu").hidden, true);
    } else if (button && button.id === "btn-info") {
      if (body.getAttribute("data-info") === "open") {
        closeInfo();
      } else {
        body.setAttribute("data-info", "open");
        button.setAttribute("aria-pressed", "true");
        sizeInfoPanel();
        var infoPanel = document.querySelector(".info-panel");
        var infoFirst = infoPanel && infoPanel.querySelector("a, button");
        if (infoFirst && infoFirst.focus) {
          infoFirst.focus();
        }
      }
    } else if (button && button.id === "btn-dl") {
      var wrap = $("dl-wrap");
      if (wrap) {
        var dlOpen = wrap.getAttribute("data-open") === "true";
        wrap.setAttribute("data-open", dlOpen ? "false" : "true");
        button.setAttribute("aria-expanded", String(!dlOpen));
      }
    } else if (button && button.id === "btn-glossary") {
      showGlossaryIndex();
      openGlossaryDrawer(button);
      return;
    } else if (button && button.id === "glossary-drawer-close") {
      closeGlossary(true);
      return;
    } else if (button && button.id === "glossary-drawer-back") {
      showGlossaryIndex();
      if (button.focus) {
        button.focus();
      }
      return;
    } else if (button && button.classList.contains("glossary-index-item")) {
      showGlossaryDetail(button.getAttribute("data-glossary"));
      var back = $("glossary-drawer-back");
      if (back && !back.hidden && back.focus) {
        back.focus();
      }
      return;
    } else if (button && button.id === "btn-search") {
      openSearch(button);
      return;
    } else if (button && button.hasAttribute("data-tree-filter-clear")) {
      button.closest("nav").querySelector("[data-tree-filter-input]").focus();
      updateTreeFilter("");
      return;
    } else if (target.closest && target.closest(".search-item")) {
      goSearchResult(searchResults[Number(target.closest(".search-item").getAttribute("data-search-index"))]);
      return;
    } else if (button && button.hasAttribute("data-copy-code")) {
      copyCode(button);
    } else if (button && button.id === "copy-commit") {
      copyText(button.dataset.hash, "hash_copied", "hash_copy_failed");
    } else if (button && button.id === "toggle-commit") {
      var expanded = button.getAttribute("aria-expanded") !== "true";
      button.setAttribute("aria-expanded", String(expanded));
      var key = expanded ? "collapse_commit" : "expand_commit";
      button.dataset.i18nTitle = button.dataset.i18nAriaLabel = key;
      button.title = uiText(key);
      button.setAttribute("aria-label", button.title);
    } else if (button && button.id === "info-copy") {
      copyPath();
    } else if (!target.closest("#info-wrap")) {
      closeInfo();
    }

    if (link && link.closest("#dl-wrap") && link.hasAttribute("download")) {
      closeDownload();
      $("btn-dl").focus();
    } else if (!target.closest("#dl-wrap")) {
      closeDownload();
    }
    if (target === $("scrim")) {
      setOverlay(false);
      closeSearch();
    }
    if (target === $("glossary-scrim")) {
      closeGlossary(true);
    }
  });

  document.addEventListener("change", function (event) {
    if (event.target.matches("#layout-menu input[type=radio]") && event.target.checked) {
      changeLayout(event);
    } else if (event.target.matches("#language-menu input[type=radio]") && event.target.checked) {
      languagePreference = event.target.value;
      localSet(sitePreferenceKey("language"), languagePreference);
      applyLanguage();
      setLanguageMenu(false, true);
    }
  });

  document.addEventListener("focusin", function (event) {
    if (!event.target.closest("#layout-wrap")) {
      setLayoutMenu(false, false);
    }
  });

  document.addEventListener("input", function (event) {
    if (event.target && event.target.id === "search-input") {
      renderSearchResults(event.target.value);
    } else if (event.target.hasAttribute("data-tree-filter-input")) {
      updateTreeFilter(event.target.value);
    }
  });

  document.addEventListener("keydown", function (event) {
    if (event.defaultPrevented) {
      return;
    }
    if (event.key === "Escape" && $("btn-dl") && $("btn-dl").getAttribute("aria-expanded") === "true") {
      closeDownload();
      $("btn-dl").focus();
      event.preventDefault();
      return;
    }
    if (event.key === "Escape" && (setLanguageMenu(false, true) || setLayoutMenu(false, true))) {
      event.preventDefault();
      return;
    }
    var tag = event.target && event.target.tagName;
    var editable = /^(INPUT|TEXTAREA|SELECT)$/.test(tag) || event.target.isContentEditable;
    if (event.key === "Escape" && cancelSidebarDrag()) {
      event.preventDefault();
      return;
    }
    if (glossaryIsOpen() && event.key === "Tab") {
      var trap = glossaryFocusables();
      if (trap.length) {
        var first = trap[0];
        var last = trap[trap.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
      return;
    }
    if (glossaryIsOpen() && event.key === "Escape") {
      event.preventDefault();
      closeGlossary(true);
      return;
    }
    var filterInput = event.target.hasAttribute("data-tree-filter-input");
    if (filterInput && event.isComposing) {
      return;
    }
    if (filterInput && event.key === "Escape" && event.target.value) {
      event.preventDefault();
      updateTreeFilter("");
      return;
    }
    if (filterInput && event.key === "Enter" && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      var firstMatch = event.target.closest("nav").querySelector("[data-tree-matches] .tree-file");
      if (firstMatch) {
        event.preventDefault();
        firstMatch.click();
      }
      return;
    }
    if (event.key === "/" && searchModal() && body.getAttribute("data-search") !== "open" && !editable) {
      event.preventDefault();
      openSearch(document.activeElement);
    } else if (body.getAttribute("data-search") === "open" && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      selectSearch(event.key === "ArrowDown" ? 1 : -1);
    } else if (body.getAttribute("data-search") === "open" && event.key === "Enter") {
      event.preventDefault();
      goSearchResult(searchResults[searchSelected]);
    } else if (body.getAttribute("data-search") === "open" && event.key === "Escape") {
      event.preventDefault();
      closeSearch();
    } else if (event.key === "Escape") {
      var infoWasOpen = body.getAttribute("data-info") === "open";
      setOverlay(false);
      setTOC(false);
      closeInfo();
      closeDownload();
      // Esc 关闭 ⓘ 面板时把焦点还给触发按钮（外点关闭不抢焦点）。
      var infoButton = $("btn-info");
      if (infoWasOpen && infoButton && infoButton.focus) {
        infoButton.focus();
      }
    }
  });

  window.addEventListener("scroll", updateTOCActive, { passive: true });
  window.addEventListener("popstate", function () {
    fetchPage(new URL(window.location.href), false).catch(function () {
      window.location.reload();
    });
  });

  if (floatingQuery) {
    var onViewportChange = function () {
      applyTreeMode(savedTreePreference());
      setOverlay(false);
    };
    if (typeof floatingQuery.addEventListener === "function") {
      floatingQuery.addEventListener("change", onViewportChange);
    } else if (typeof floatingQuery.addListener === "function") {
      floatingQuery.addListener(onViewportChange);
    }
  }

  var viewer = createMediaViewer();
  if (viewer) viewer.setup();
  setupTreeDOM();
  setupCodeTools();
  applyLanguage();
  applyToolbarState();
  initSnapshotFreshness();
  if (!window.history.state) {
    window.history.replaceState({ pjax: true }, "", window.location.href);
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initMermaid);
  } else {
    initMermaid();
  }
}());
