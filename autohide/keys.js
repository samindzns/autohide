// Ctrl+Right and Ctrl+Left slide between tabs, except where they move the text cursor.
// This runs in every frame, because a key press only reaches the frame you clicked in.
(() => {
  if (globalThis.__autohideKeys) window.removeEventListener("keydown", globalThis.__autohideKeys, true);

  const onKey = (e) => {
    if (!chrome.runtime?.id) return window.removeEventListener("keydown", onKey, true);
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    if (!e.ctrlKey || e.shiftKey || e.altKey || e.metaKey) return;
    const target = e.composedPath()[0];
    if (document.designMode === "on" || target.isContentEditable) return;
    if (target.matches?.("input, textarea, select, [role=textbox]")) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    chrome.runtime.sendMessage({ type: "step", direction: e.key === "ArrowRight" ? 1 : -1 }).catch(() => {});
  };

  globalThis.__autohideKeys = onKey;
  window.addEventListener("keydown", onKey, true);
})();
