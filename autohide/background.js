// Chrome has no API to hide its bars one by one. Full screen hides all of them,
// so "hidden" here means: this window is full screen and we put it there.

const isOn = async () => (await chrome.storage.local.get({ on: true })).on;

// windowId -> the state to go back to ("maximized" or "normal")
const getManaged = async () => (await chrome.storage.session.get({ managed: {} })).managed;
const setManaged = (managed) => chrome.storage.session.set({ managed });

// Window changes run one at a time so quick tab switches cannot overlap.
let queue = Promise.resolve();
const enqueue = (job) =>
  (queue = queue.then(job).catch((e) => console.debug("Autohide:", e.message)));

const send = (tabId, message) => chrome.tabs.sendMessage(tabId, message).catch(() => null);

// Can our tab bar run on this page? It can't on chrome:// pages, the new tab page,
// the Web Store or error pages. Those keep Chrome's own bars, so you're never stuck.
async function canHide(tab) {
  const url = tab.url || tab.pendingUrl || "";
  if (!/^(https?|file):/.test(url)) return false;
  if (/^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)/.test(url)) return false;
  if (tab.status !== "complete") return true; // checked again once it has loaded
  if (await send(tab.id, { type: "ping" })) return true;
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] });
    chrome.scripting
      .executeScript({ target: { tabId: tab.id, allFrames: true }, files: ["keys.js"] })
      .catch(() => {});
    return true;
  } catch {
    return false;
  }
}

async function syncWindow(windowId) {
  const win = await chrome.windows.get(windowId);
  if (win.type !== "normal" || win.state === "minimized") return;
  const [tab] = await chrome.tabs.query({ active: true, windowId });
  if (!tab) return;

  const managed = await getManaged();
  const hide = (await isOn()) && (await canHide(tab));

  if (hide) {
    if (!managed[windowId]) {
      managed[windowId] = win.state === "fullscreen" ? "maximized" : win.state;
      await setManaged(managed);
    }
    if (win.state !== "fullscreen") await chrome.windows.update(windowId, { state: "fullscreen" });
  } else if (managed[windowId]) {
    const state = managed[windowId];
    delete managed[windowId];
    await setManaged(managed);
    if (win.state === "fullscreen") await chrome.windows.update(windowId, { state });
  }
  await send(tab.id, { type: "state", on: hide });
}

const sync = (windowId) => enqueue(() => syncWindow(windowId));

async function setOn(on) {
  await chrome.storage.local.set({ on });
  await showStatus();
  if (!on) await forgetPictures();
  if (on) {
    const win = await chrome.windows.getLastFocused({ windowTypes: ["normal"] });
    return sync(win.id);
  }
  for (const win of await chrome.windows.getAll({ windowTypes: ["normal"] })) sync(win.id);
}

async function showStatus() {
  const on = await isOn();
  await chrome.action.setBadgeText({ text: on ? "" : "off" });
  await chrome.action.setTitle({ title: on ? "Autohide is on" : "Autohide is off. Click to turn on" });
}

async function start() {
  await showStatus();
  const win = await chrome.windows.getLastFocused({ windowTypes: ["normal"] });
  sync(win.id);
}

chrome.runtime.onInstalled.addListener(start);
chrome.runtime.onStartup.addListener(start);
chrome.action.onClicked.addListener(async () => setOn(!(await isOn())));
chrome.commands.onCommand.addListener(async (name) => {
  if (name === "on-off") return setOn(!(await isOn()));
  const win = await chrome.windows.getLastFocused({ windowTypes: ["normal"] });
  step(win.id, name === "next-tab" ? 1 : -1);
});

chrome.windows.onFocusChanged.addListener((id) => {
  if (id !== chrome.windows.WINDOW_ID_NONE) sync(id);
});
chrome.windows.onRemoved.addListener((id) =>
  enqueue(async () => {
    const managed = await getManaged();
    delete managed[id];
    await setManaged(managed);
  })
);

// If you leave full screen yourself (F11), take that as "turn it off".
// The wait lets Chrome finish its own full-screen change first.
chrome.windows.onBoundsChanged.addListener((win) => {
  if (win.state !== "normal" && win.state !== "maximized") return;
  setTimeout(
    () =>
      enqueue(async () => {
        if (!(await isOn()) || !(await getManaged())[win.id]) return;
        const now = await chrome.windows.get(win.id);
        if (now.state === "normal" || now.state === "maximized") setOn(false);
      }),
    500
  );
});

// Keep an open tab bar up to date.
async function refreshBar(windowId) {
  const [tab] = await chrome.tabs.query({ active: true, windowId });
  if (tab) send(tab.id, { type: "refresh" });
}

chrome.tabs.onActivated.addListener(({ windowId }) => sync(windowId));
chrome.tabs.onUpdated.addListener((id, change, tab) => {
  if (tab.active && (change.status || change.url)) sync(tab.windowId);
  if (change.title || change.favIconUrl || change.status || "audible" in change) refreshBar(tab.windowId);
});
chrome.tabs.onCreated.addListener((tab) => refreshBar(tab.windowId));
chrome.tabs.onMoved.addListener((id, info) => refreshBar(info.windowId));
chrome.tabs.onRemoved.addListener((id, info) => {
  if (!info.isWindowClosing) refreshBar(info.windowId);
});

async function listTabs(windowId) {
  return (await chrome.tabs.query({ windowId })).map((t) => ({
    id: t.id,
    title: t.title || "Loading",
    url: t.url || t.pendingUrl || "",
    active: t.active,
    audible: Boolean(t.audible && !t.mutedInfo?.muted),
  }));
}

// Go to the tab on the right (1) or left (-1), wrapping round at the ends.
const step = (windowId, direction) =>
  switchTab(windowId, (tabs, from) => ({
    id: tabs[(from + direction + tabs.length) % tabs.length].id,
    direction,
  }));

let switching = Promise.resolve();
const switchTab = (windowId, pick) =>
  (switching = switching
    .then(() => slideTo(windowId, pick))
    .catch((e) => console.debug("Autohide:", e.message)));

// Taking a picture of a tab can take half a second, far too long to wait after a key press.
// So the page asks for one whenever it has been still for a moment (see content.js), and it
// is ready when you switch. Pictures live in memory only and are gone when Chrome closes.
const KEEP = 8;
const pictureKey = (tabId) => `picture-${tabId}`;
const capture = (windowId) =>
  chrome.tabs.captureVisibleTab(windowId, { format: "jpeg", quality: 70 }).catch(() => null);
const wait = (ms) => new Promise((done) => setTimeout(done, ms, null));
const changedAt = new Map(); // tab id -> when its page last moved

async function takePicture(tab) {
  if (!(await isOn())) return;
  const started = Date.now();
  const active = async () => (await chrome.tabs.query({ active: true, windowId: tab.windowId }))[0];
  if ((await active())?.id !== tab.id) return;
  const data = await capture(tab.windowId);
  const now = await active();
  if (!data || now?.id !== tab.id) return; // switched meanwhile: this may show another tab
  if ((changedAt.get(tab.id) ?? 0) > started) return;

  const { pictured = [] } = await chrome.storage.session.get("pictured");
  const order = [tab.id, ...pictured.filter((id) => id !== tab.id)];
  await chrome.storage.session.remove(order.slice(KEEP).map(pictureKey));
  const picture = { data, url: now.url };
  await chrome.storage.session
    .set({ [pictureKey(tab.id)]: picture, [`fresh-${tab.id}`]: true, pictured: order.slice(0, KEEP) })
    .catch(forgetPictures); // out of room
}

async function forgetPictures() {
  const { pictured = [] } = await chrome.storage.session.get("pictured");
  await chrome.storage.session.remove(["pictured", ...pictured.map(pictureKey)]);
}

function markChanged(tab) {
  changedAt.set(tab.id, Date.now());
  return chrome.storage.session.set({ [`fresh-${tab.id}`]: false });
}

async function pictureOf(tab) {
  const key = pictureKey(tab.id);
  const freshKey = `fresh-${tab.id}`;
  const saved = await chrome.storage.session.get([key, freshKey]);
  const picture = saved[key]?.url === tab.url ? saved[key].data : null;
  if (picture && saved[freshKey]) return picture;
  // The page has just moved. Try for a new picture briefly, then settle for the last one.
  return (await Promise.race([capture(tab.windowId), wait(100)])) ?? picture;
}

chrome.tabs.onRemoved.addListener((id) => {
  changedAt.delete(id);
  chrome.storage.session.remove([pictureKey(id), `fresh-${id}`]);
});

// A page can't animate another tab away, so the next tab does the whole slide: while it
// is still hidden we give it a picture of this tab to cover itself with. When it appears
// it looks identical to the tab you left, then slides the picture out and itself in.
// It draws its tab bar in advance for the same reason.
async function slideTo(windowId, pick) {
  const tabs = await listTabs(windowId);
  const from = tabs.findIndex((t) => t.active);
  const { id, bar = false, scroll = 0, direction } = pick(tabs, from);
  if (id === tabs[from].id) return;

  const [current, next] = await Promise.all([chrome.tabs.get(tabs[from].id), chrome.tabs.get(id)]);
  // Only the shortcuts slide; clicking a tab in the bar switches instantly.
  const [nextReady, currentReady, picture] = await Promise.all([
    canHide(next),
    canHide(current),
    direction ? pictureOf(current) : null,
  ]);
  if (nextReady && currentReady && (bar || picture)) {
    const message = {
      type: "prepare",
      on: await isOn(),
      bar,
      scroll,
      picture,
      direction,
      tabs: bar ? tabs.map((t) => ({ ...t, active: t.id === id })) : null,
    };
    await Promise.race([
      send(id, message),
      wait(200), // never hold up a switch for a busy page
    ]);
  }
  await chrome.tabs.update(id, { active: true });
}

const handlers = {
  hello: (msg, tab) => {
    if (tab.active) sync(tab.windowId);
  },
  list: (msg, tab) => listTabs(tab.windowId),
  activate: (msg, tab) => switchTab(tab.windowId, () => ({ id: msg.id, bar: true, scroll: msg.scroll })),
  changed: (msg, tab) => markChanged(tab),
  still: (msg, tab) => takePicture(tab),
  step: (msg, tab) => step(tab.windowId, msg.direction),
  close: (msg) => chrome.tabs.remove(msg.id),
  create: (msg, tab) => chrome.tabs.create({ windowId: tab.windowId }),
  off: () => setOn(false),
};

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const handler = handlers[msg.type];
  if (!handler || !sender.tab) return;
  Promise.resolve(handler(msg, sender.tab)).then(
    (result) => reply(result ?? null),
    () => reply(null)
  );
  return true;
});
