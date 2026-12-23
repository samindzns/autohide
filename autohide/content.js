(() => {
  // After the extension is reloaded, open tabs still hold the old, disconnected copy.
  // Clear it away and take over.
  if (typeof globalThis.__autohide === "function") globalThis.__autohide();
  document.querySelectorAll("autohide-bar, autohide-picture").forEach((old) => old.remove());
  globalThis.__autohide = destroy;

  const EDGE = 2; // px from the top that counts as touching the edge
  const OPEN_DELAY = 120; // ms, so passing over the edge doesn't open it
  const CLOSE_DELAY = 350;
  const SLIDE = 240; // ms

  const css = `
    :host {
      all: initial;
      visibility: visible !important;
      opacity: 1 !important;
      transform: none !important;
      filter: none !important;
      display: block !important;
      position: fixed !important;
      inset: 0 0 auto 0 !important;
      width: 100% !important;
      height: 0 !important;
      margin: 0 !important;
      padding: 0 !important;
      border: 0 !important;
      overflow: visible !important;
      background: none !important;
      pointer-events: none !important;
      z-index: 2147483647 !important;
      color-scheme: light dark !important;
    }
    :host(:not([data-on])) { display: none !important; }
    * { box-sizing: border-box; }
    /* The veil and edge look invisible but must be painted on their own layer, or Chrome
       sometimes sends the mouse straight to a frame or PDF underneath. */
    .veil { position: absolute; inset: 0 0 auto 0; height: 100vh; pointer-events: none; }
    .veil.armed { pointer-events: auto; background: rgb(128 128 128 / .004); will-change: transform; }
    .edge { position: absolute; inset: 0 0 auto 0; height: ${EDGE + 1}px; pointer-events: auto; background: rgb(128 128 128 / .01); will-change: transform; }
    .bar {
      --bg: #f3f3f3; --fg: #1b1b1b; --dim: #5c5c5c; --line: #d6d6d6; --hover: #e4e4e4; --active: #ffffff;
      position: absolute; inset: 0 0 auto 0; height: 48px; padding: 6px 8px;
      display: flex; align-items: center; gap: 4px;
      font: 13px/1 "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif;
      color: var(--fg); background: var(--bg); border-bottom: 1px solid var(--line);
      box-shadow: 0 6px 20px rgb(0 0 0 / .18);
      pointer-events: auto; user-select: none;
      transform: translateY(-120%); visibility: hidden;
      transition: transform .18s cubic-bezier(.2, 0, 0, 1), visibility 0s .18s;
    }
    .bar.open { transform: none; visibility: visible; transition-delay: 0s; }
    .bar.instant { transition: none; }
    @media (prefers-color-scheme: dark) {
      .bar { --bg: #202020; --fg: #f2f2f2; --dim: #adadad; --line: #383838; --hover: #2e2e2e; --active: #3d3d3d; }
    }
    @media (prefers-reduced-motion: reduce) { .bar { transition: none; } }
    .tabs { display: flex; gap: 2px; flex: 0 1 auto; min-width: 0; overflow-x: auto; scrollbar-width: none; }
    button { font: inherit; color: inherit; background: none; border: 0; margin: 0; padding: 0; cursor: default; }
    button:focus-visible { outline: 2px solid currentColor; outline-offset: -2px; }
    .tab {
      display: flex; align-items: center; flex: 0 1 auto; width: 220px; min-width: 84px; height: 36px;
      border-radius: 6px; color: var(--dim);
    }
    .tab:hover { background: var(--hover); color: var(--fg); }
    .tab.active { background: var(--active); color: var(--fg); }
    .pick { flex: 1; min-width: 0; height: 100%; display: flex; align-items: center; gap: 8px; padding-left: 10px; text-align: left; }
    .pick img { width: 16px; height: 16px; flex: none; }
    .pick span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; line-height: 1.4; }
    .icon { flex: none; width: 36px; height: 36px; border-radius: 6px; display: grid; place-items: center; color: var(--dim); }
    .icon:hover { background: var(--hover); color: var(--fg); }
    .tab .icon { width: 24px; height: 24px; margin: 0 6px 0 4px; border-radius: 4px; opacity: 0; }
    .tab:hover .icon, .tab.active .icon, .tab .icon:focus-visible { opacity: 1; }
    .tab .icon:hover { background: rgb(128 128 128 / .28); }
    .off { margin-left: auto; flex: none; height: 36px; padding: 0 12px; border-radius: 6px; color: var(--dim); white-space: nowrap; }
    .off:hover { background: var(--hover); color: var(--fg); }
    svg { width: 12px; height: 12px; stroke: currentColor; stroke-width: 1.4; stroke-linecap: round; fill: none; }
  `;

  let on = false;
  let open = false;
  let host, veil, edge, bar, list;
  let openTimer, closeTimer;

  const alive = () => Boolean(chrome.runtime?.id);
  const ask = (type, extra) =>
    alive() ? chrome.runtime.sendMessage({ type, ...extra }).catch(() => null) : Promise.resolve(null);

  function el(tag, className, props = {}) {
    return Object.assign(document.createElement(tag), { className, ...props });
  }

  function icon(path) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 12 12");
    const p = document.createElementNS(ns, "path");
    p.setAttribute("d", path);
    svg.append(p);
    return svg;
  }

  function button(className, label, onclick) {
    const b = el("button", className, { type: "button", title: label, onclick });
    b.setAttribute("aria-label", label);
    return b;
  }

  function build() {
    host = document.createElement("autohide-bar");
    host.popover = "manual"; // the top layer keeps it above everything on the page
    // Closed, so the page can't read your tab titles.
    const root = host.attachShadow({ mode: "closed" });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    root.adoptedStyleSheets = [sheet];

    veil = el("div", "veil");
    edge = el("div", "edge");
    bar = el("div", "bar");
    list = el("div", "tabs");
    const add = button("icon", "New tab", () => ask("create"));
    add.append(icon("M6 1v10M1 6h10"));
    const off = button("off", "Turn Autohide off (Alt+Shift+F)", () => ask("off"));
    off.textContent = "Show Chrome bar";
    bar.append(list, add, off);
    root.append(veil, edge, bar);

    // Frames and the PDF viewer swallow mouse moves, so the page can't tell when the
    // pointer goes from the bar onto them. The invisible veil catches that first move
    // and then steps aside (see onMove), so the page stays usable.
    edge.addEventListener("mouseenter", arm);
    bar.addEventListener("mouseenter", () => {
      stopClosing();
      arm();
    });

    list.addEventListener("wheel", (e) => {
      list.scrollLeft += e.deltaY || e.deltaX;
      e.preventDefault();
    }, { passive: false });
    // Don't take focus from the page, and don't let the page see these clicks.
    root.addEventListener("mousedown", (e) => e.preventDefault());
    for (const type of ["mousedown", "mouseup", "click", "auxclick", "pointerdown", "pointerup", "wheel"]) {
      host.addEventListener(type, (e) => e.stopPropagation());
    }
  }

  const arm = () => veil.classList.add("armed");
  const disarm = () => veil?.classList.remove("armed");

  function raise() {
    if (!host) build();
    if (!host.isConnected) document.documentElement.append(host);
    host.toggleAttribute("data-on", on);
    try {
      if (host.matches(":popover-open")) host.hidePopover();
      if (on) host.showPopover();
    } catch {
      // Page is going away or not ready; the next hover tries again.
    }
  }

  function favicon(url) {
    const src = new URL(chrome.runtime.getURL("/_favicon/"));
    src.searchParams.set("pageUrl", url);
    src.searchParams.set("size", "32");
    return src.href;
  }

  const items = new Map(); // tab id -> its element, reused so icons don't blink

  function makeItem(id) {
    const node = el("div", "tab");
    const pick = button("pick", "", () => {
      if (node.classList.contains("active")) hide();
      else ask("activate", { id, scroll: list.scrollLeft });
    });
    const img = el("img", "", { alt: "" });
    img.onerror = () => (img.style.visibility = "hidden");
    img.onload = () => (img.style.visibility = "");
    const name = el("span", "");
    pick.append(img, name);
    const close = button("icon", "Close tab", () => ask("close", { id }));
    close.append(icon("M2.5 2.5l7 7M9.5 2.5l-7 7"));
    node.append(pick, close);
    node.addEventListener("auxclick", (e) => {
      if (e.button === 1) ask("close", { id });
    });
    return { node, pick, img, name };
  }

  function draw(tabs) {
    const ids = new Set(tabs.map((t) => t.id));
    for (const [id, item] of items) {
      if (ids.has(id)) continue;
      item.node.remove();
      items.delete(id);
    }
    tabs.forEach((t, i) => {
      if (!items.has(t.id)) items.set(t.id, makeItem(t.id));
      const { node, pick, img, name } = items.get(t.id);
      node.classList.toggle("active", t.active);
      const text = (t.audible ? "🔊 " : "") + t.title;
      if (name.textContent !== text) {
        name.textContent = text;
        pick.title = t.title;
        pick.setAttribute("aria-label", t.title);
      }
      const src = favicon(t.url);
      if (img.src !== src) img.src = src;
      if (list.children[i] !== node) list.insertBefore(node, list.children[i] ?? null);
    });
  }

  async function render() {
    const tabs = await ask("list");
    if (tabs) draw(tabs);
  }

  const showActive = () =>
    list.querySelector(".active")?.scrollIntoView({ block: "nearest", inline: "nearest" });

  async function show() {
    if (!on || open) return;
    open = true;
    raise();
    arm();
    await render();
    if (!open) return;
    showActive();
    bar.classList.remove("instant");
    bar.getBoundingClientRect(); // start the slide from the hidden position
    bar.classList.add("open");
    closeSoon(1000); // in case the pointer left before the bar arrived
  }

  // Called while this tab is still hidden, just before Chrome switches to it.
  async function prepare(msg) {
    if (!document.hidden) return; // arrived too late, the tab is already showing
    if (msg.bar && msg.on) {
      stopClosing();
      on = open = true;
      raise();
      arm();
      draw(msg.tabs);
      bar.classList.add("instant", "open");
      list.scrollLeft = msg.scroll;
      showActive();
    }
    const icons = [...items.values()].map(({ img }) => img.decode());
    await Promise.allSettled([cover(msg), ...(msg.bar ? icons : [])]);
  }

  let picture = null; // the tab being left, drawn over this page until the slide starts

  function uncover() {
    clearTimeout(picture?.timer);
    picture?.host.remove();
    picture = null;
  }

  async function cover({ picture: url, direction }) {
    uncover();
    if (!url || !document.startViewTransition) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const bytes = Uint8Array.from(atob(url.split(",")[1]), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/jpeg" }));
    if (!document.hidden) return;

    const cover = document.createElement("autohide-picture");
    cover.popover = "manual";
    // Closed, like the bar: this page must not see a picture of another tab.
    const root = cover.attachShadow({ mode: "closed" });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`
      :host { all: initial !important; display: block !important; position: fixed !important;
        inset: 0 !important; width: 100vw !important; height: 100vh !important; margin: 0 !important;
        overflow: hidden !important; z-index: 2147483647 !important; }
      canvas { display: block; width: 100vw; height: 100vh; }
    `);
    root.adoptedStyleSheets = [sheet];
    const canvas = el("canvas", "", { width: bitmap.width, height: bitmap.height });
    canvas.getContext("2d").drawImage(bitmap, 0, 0);
    root.append(canvas);
    document.documentElement.append(cover);
    cover.showPopover();
    // If the switch never happens, don't leave the picture behind.
    picture = { host: cover, direction, timer: setTimeout(uncover, 3000) };
  }

  function slide() {
    if (!picture) return;
    const out = picture.direction < 0 ? "calc(100% + 24px)" : "calc(-100% - 24px)";
    const from = picture.direction < 0 ? "calc(-100% - 24px)" : "calc(100% + 24px)";
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`
      :root { view-transition-name: root !important; }
      :not(:root) { view-transition-name: none !important; }
      @keyframes autohide-out { to { transform: translateX(${out}); } }
      @keyframes autohide-in { from { transform: translateX(${from}); } }
      ::view-transition { background: #111 !important; }
      ::view-transition-group(*) { animation: none !important; }
      ::view-transition-old(root), ::view-transition-new(root) {
        animation: autohide-out ${SLIDE}ms cubic-bezier(.32, .72, 0, 1) both !important;
        mix-blend-mode: normal !important; opacity: 1 !important;
      }
      ::view-transition-new(root) { animation-name: autohide-in !important; }
    `);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    const cleanUp = () => {
      uncover();
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== sheet);
    };
    try {
      const transition = document.startViewTransition(uncover);
      transition.ready.catch(() => {}); // skipped: the page simply appears
      transition.finished.then(cleanUp, cleanUp);
    } catch {
      cleanUp();
    }
  }

  // Tell the background when the page moves and when it is still again, so it always has
  // an up-to-date picture ready for the slide.
  const STILL = 400; // ms
  let stillTimer = null;

  function moved() {
    if (!on || document.hidden || !alive()) return;
    if (stillTimer === null) ask("changed");
    clearTimeout(stillTimer);
    stillTimer = setTimeout(() => {
      stillTimer = null;
      // Never with our own bar in the picture; hide() starts this again when it closes.
      if (on && !document.hidden && !open) ask("still");
    }, STILL);
  }

  const MOVES = ["scroll", "click", "input", "resize", "load"];

  function hide() {
    clearTimeout(openTimer);
    clearTimeout(closeTimer);
    openTimer = closeTimer = null;
    if (open) {
      open = false;
      setTimeout(moved, 200); // once it has slid away
    }
    disarm();
    bar?.classList.remove("open", "instant");
  }

  function closeSoon(delay = CLOSE_DELAY) {
    closeTimer ??= setTimeout(() => {
      closeTimer = null;
      if (!bar.matches(":hover") && !edge.matches(":hover")) hide();
    }, delay);
  }

  function cancelOpen() {
    clearTimeout(openTimer);
    openTimer = null;
  }

  function stopClosing() {
    clearTimeout(closeTimer);
    closeTimer = null;
  }

  function onMove(e) {
    if (!alive()) return destroy(); // the extension was reloaded or removed
    if (!on) return;
    if (open) {
      if (e.clientY > bar.offsetHeight) {
        disarm();
        closeSoon();
      }
    } else if (e.clientY <= EDGE) {
      openTimer ??= setTimeout(() => {
        openTimer = null;
        show();
      }, OPEN_DELAY);
    } else {
      disarm();
      cancelOpen();
    }
  }

  function onLeave(e) {
    // Chrome drops its own exit button over the top edge when you touch it, which
    // looks like the pointer leaving. Upward exits keep the bar open longer.
    if (e.clientY <= EDGE) {
      if (open) closeSoon(2500);
      return;
    }
    cancelOpen();
    if (open) closeSoon(e.clientY <= bar.offsetHeight ? 2500 : 900);
  }

  function destroy() {
    hide();
    uncover();
    window.removeEventListener("mousemove", onMove, true);
    clearTimeout(stillTimer);
    for (const type of MOVES) window.removeEventListener(type, moved, true);
    document.documentElement.removeEventListener("mouseleave", onLeave);
    host?.remove();
  }

  window.addEventListener("mousemove", onMove, true);
  for (const type of MOVES) window.addEventListener(type, moved, { capture: true, passive: true });
  document.documentElement.addEventListener("mouseleave", onLeave);

  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (msg.type === "ping") reply(true);
    if (msg.type === "state" && msg.on !== on) {
      on = msg.on;
      if (!on) hide();
      moved();
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", raise, { once: true });
      } else {
        raise();
      }
    }
    if (msg.type === "refresh" && open) render();
    if (msg.type === "prepare") {
      prepare(msg).then(() => reply(true), () => reply(false));
      return true;
    }
  });

  // A tab you leave shouldn't still have its bar open when you come back.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return hide();
    slide();
    moved();
    if (open) closeSoon(1500); // stays if the pointer is on the bar
  });

  ask("hello");
})();
