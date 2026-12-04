(() => {
  const script = document.currentScript;
  const config = /* widget-config */ null;
  if (!script || !config || location.origin !== config.origin || document.querySelector("portfolio-ai-preview")) return;
  const approved = new Set(config.paths);
  const url = new URL("/", script.src);
  const host = document.createElement("portfolio-ai-preview");
  const shadow = host.attachShadow({ mode: "open" });
  const mobile = window.matchMedia("(max-width: 1023px)");
  // Keep keyboard selection available when the browser reports no pointer.
  const selectionInput = window.matchMedia("(any-pointer: fine), (any-pointer: none)");
  const viewport = window.visualViewport;
  let ready = false;
  let selected = null;
  let queuedQuote = null;
  let previousOverflow;
  let openTimeout;

  const stylesheet = document.createElement("link");
  stylesheet.rel = "stylesheet";
  stylesheet.referrerPolicy = "strict-origin";
  stylesheet.href = new URL("embed.css", url).href;

  function icon(name) {
    const image = document.createElement("img");
    image.src = new URL(`widget/${name}.svg`, url).href;
    image.alt = "";
    image.referrerPolicy = "strict-origin";
    return image;
  }

  const launcher = document.createElement("button");
  launcher.className = "launcher";
  launcher.type = "button";
  launcher.setAttribute("aria-label", "Ask about this portfolio");
  launcher.setAttribute("aria-expanded", "false");
  launcher.setAttribute("aria-controls", "portfolio-ai-panel");
  launcher.title = "Ask about this portfolio";
  launcher.append(icon("sparkles"));

  const selectionAction = document.createElement("button");
  selectionAction.className = "selection-action";
  selectionAction.type = "button";
  selectionAction.hidden = true;
  selectionAction.append(icon("select"), "Ask AI Kit");

  const frame = document.createElement("iframe");
  frame.id = "portfolio-ai-panel";
  frame.title = "Portfolio AI";
  frame.referrerPolicy = "strict-origin";
  frame.hidden = true;

  const frameStatus = document.createElement("div");
  frameStatus.className = "frame-status";
  frameStatus.hidden = true;
  const statusText = document.createElement("span");
  statusText.setAttribute("role", "status");
  const dismiss = document.createElement("button");
  dismiss.type = "button";
  dismiss.textContent = "Close chat";
  frameStatus.append(statusText, dismiss);

  function post(message) { frame.contentWindow?.postMessage(message, url.origin); }

  function resize() {
    const lock = mobile.matches && !frame.hidden;
    if (lock && previousOverflow === undefined) {
      previousOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    } else if (!lock && previousOverflow !== undefined) {
      document.body.style.overflow = previousOverflow;
      previousOverflow = undefined;
    }
    frame.style.height = lock && viewport ? `${viewport.height}px` : "";
    frame.style.top = lock && viewport ? `${viewport.offsetTop}px` : "";
  }

  function sendLayout(focus) {
    if (!frame.hidden && ready) post({ type: "portfolio-ai:layout", mobile: mobile.matches, focus, language: pageLanguage() });
  }

  function showPanel() {
    launcher.hidden = true;
    launcher.setAttribute("aria-expanded", "true");
    if (!ready) {
      if (!frame.isConnected) {
        statusText.textContent = "Opening portfolio chat…";
        frame.src = url.href;
        shadow.append(frame);
        openTimeout = window.setTimeout(() => {
          frame.remove();
          queuedQuote = null;
          statusText.textContent = "Portfolio chat could not load. Close it and try again.";
        }, 8_000);
      }
      frameStatus.hidden = false;
      dismiss.focus({ preventScroll: true });
      return;
    }
    clearTimeout(openTimeout);
    frameStatus.hidden = true;
    frame.hidden = false;
    resize();
    sendLayout(true);
    if (queuedQuote) {
      post({ type: "portfolio-ai:quote", selection: queuedQuote });
      queuedQuote = null;
    }
  }

  function hidePanel() {
    clearTimeout(openTimeout);
    if (!ready) frame.remove();
    queuedQuote = null;
    frameStatus.hidden = true;
    frame.hidden = true;
    launcher.hidden = false;
    launcher.setAttribute("aria-expanded", "false");
    resize();
    launcher.focus({ preventScroll: true });
  }

  function hideSelection() {
    selected = null;
    selectionAction.hidden = true;
  }

  function pageLanguage() {
    const raw = new URLSearchParams(location.search).get("lang") ?? document.documentElement.lang;
    const language = raw.trim().toLowerCase().split("-")[0];
    return language === "zh" || language === "ja" ? language : "en";
  }

  function currentPage() {
    const pathname = location.pathname.replace(/\/$/u, "") || "/";
    const requested = new URLSearchParams(location.search).get("lang");
    const lang = pageLanguage();
    // Some sites switch back to English with ?lang=en but publish the bare URL.
    const queries = requested === null ? [""] : lang === "en" && requested === "en" ? ["?lang=en", ""] : [`?lang=${requested}`];
    if (!queries.some(query => approved.has(location.pathname + query) || approved.has(pathname + query)) ||
        document.querySelector('[data-portfolio-access="protected"], input[type="password"]')) return;
    const robots = document.querySelectorAll('meta[name="robots" i], meta[name="googlebot" i], meta[name="portfolioai" i]');
    if (Array.from(robots).some(meta => /\b(?:noindex|none)\b/iu.test(meta.getAttribute("content") ?? ""))) return;
    return { pathname, ...(requested || lang !== "en" ? { lang } : {}) };
  }

  function positionSelectionAction(rect) {
    const { offsetWidth: width, offsetHeight: height } = selectionAction;
    const left = rect.left + (rect.width - width) / 2;
    const above = rect.top - height - 8;
    const top = above >= 8 ? above : rect.bottom + 8;
    selectionAction.style.left = `${Math.max(8, Math.min(left, innerWidth - width - 8))}px`;
    selectionAction.style.top = `${Math.max(8, Math.min(top, innerHeight - height - 8))}px`;
  }

  function showSelection() {
    if (!selectionInput.matches) return hideSelection();
    if (shadow.activeElement === selectionAction) return;
    const page = currentPage();
    const selection = window.getSelection();
    const excluded = "nav, [role='navigation'], footer, [role='contentinfo'], button, input, textarea, select, form, [contenteditable], [hidden], [inert], [aria-hidden='true' i]";
    const main = Array.from(document.querySelectorAll('main,[role="main"]')).find(element =>
      !element.closest(excluded) && element.getClientRects().length &&
      element.checkVisibility?.({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true }) !== false);
    if (!page || !main || !selection || selection.isCollapsed || selection.rangeCount !== 1) return hideSelection();

    const range = selection.getRangeAt(0);
    const text = selection.toString().trim();
    const element = node => node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    const start = element(range.startContainer);
    const end = element(range.endContainer);
    if (text.length < 3 || text.length > 1200 || !start || !end || !main.contains(start) || !main.contains(end) ||
        start.closest(excluded) || end.closest(excluded) || Array.from(main.querySelectorAll(excluded)).some(node => range.intersectsNode(node))) return hideSelection();
    const rect = range.getBoundingClientRect();
    if (!rect.width || !rect.height || rect.bottom <= 0 || rect.top >= innerHeight) return hideSelection();

    const regions = "section[id], article[id], [role='region'][id], [role='article'][id]";
    const section = start.closest(regions);
    const { pathname, ...language } = page;
    selected = { pagePath: pathname, text, sectionId: section && section === end.closest(regions) ? section.id : null, ...language };
    selectionAction.hidden = false;
    positionSelectionAction(rect);
  }

  launcher.addEventListener("click", showPanel);
  dismiss.addEventListener("click", hidePanel);
  selectionAction.addEventListener("pointerdown", event => event.preventDefault());
  selectionAction.addEventListener("click", () => {
    if (!selected) return;
    queuedQuote = selected;
    hideSelection();
    window.getSelection()?.removeAllRanges();
    showPanel();
  });
  document.addEventListener("selectionchange", showSelection);
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    hideSelection();
    if (!frameStatus.hidden) hidePanel();
  });
  window.addEventListener("scroll", hideSelection, true);
  window.addEventListener("resize", hideSelection);
  selectionInput.addEventListener("change", hideSelection);
  mobile.addEventListener("change", () => { hideSelection(); resize(); sendLayout(false); });
  new MutationObserver(() => { hideSelection(); sendLayout(false); })
    .observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
  window.addEventListener("popstate", () => { hideSelection(); sendLayout(false); });
  viewport?.addEventListener("resize", resize);
  viewport?.addEventListener("scroll", resize);

  window.addEventListener("message", event => {
    if (event.origin !== url.origin || event.source !== frame.contentWindow) return;
    if (event.data?.type === "portfolio-ai:page-context") event.ports[0]?.postMessage(currentPage());
    if (event.data?.type === "portfolio-ai:ready") { ready = true; if (launcher.hidden) showPanel(); }
    if (event.data?.type === "portfolio-ai:close") hidePanel();
  });

  shadow.append(stylesheet, launcher, selectionAction, frameStatus);
  document.body.append(host);
})();
