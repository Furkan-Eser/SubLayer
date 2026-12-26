// Single writer for words, translation proxy, per-tab session state and frame arbitration.
importScripts('../services/storage.js', '../services/translator.js');

const { storage, translator } = globalThis.SubLayer;
const frames = new Map(); // tabId -> { reports: Map<frameId, {score, at}>, winner }
const STALE_MS = 5000;
const sessionKey = (tabId) => `tab:${tabId}`;
const getTab = async (tabId) =>
  (await chrome.storage.session.get(sessionKey(tabId)))[sessionKey(tabId)] || null;
const setTab = (tabId, state) => chrome.storage.session.set({ [sessionKey(tabId)]: state });

const originOf = (url) => {
  try { return new URL(url).origin; } catch { return ''; }
};

let tabQueue = Promise.resolve();
const serial = (task) => {
  const run = tabQueue.then(task);
  tabQueue = run.catch(() => {});
  return run;
};

async function broadcast(tabId) {
  try {
    await chrome.tabs.sendMessage(tabId, { type: 'state', state: await getTab(tabId) });
    return true;
  } catch {
    return false;
  }
}

function arbitrate(tabId, frameId, score) {
  const tab = frames.get(tabId) || { reports: new Map(), winner: null };
  frames.set(tabId, tab);
  const now = Date.now();
  if (score > 0) tab.reports.set(frameId, { score, at: now });
  else tab.reports.delete(frameId);
  for (const [id, report] of tab.reports) if (now - report.at > STALE_MS) tab.reports.delete(id);

  const [bestId, best] = [...tab.reports].sort((a, b) => b[1].score - a[1].score)[0] || [null, null];
  const current = tab.reports.get(tab.winner);
  // Hysteresis: a challenger must be clearly better before the overlay moves.
  if (!current || (best && best.score > current.score * 1.2)) tab.winner = bestId;
  return tab.winner === frameId;
}

const handlers = {
  // From extension pages
  'subtitle:set': ({ tabId, url, slot, track }) => serial(async () => {
    const origin = originOf(url);
    const old = await getTab(tabId);
    const state = old && old.origin === origin ? old : { origin, offset: 0 };
    if (track) state[slot] = track;
    else delete state[slot];
    if (state.primary || state.secondary) await setTab(tabId, state);
    else await chrome.storage.session.remove(sessionKey(tabId));
    return { delivered: await broadcast(tabId) };
  }),
  'subtitle:status': async ({ tabId, url }) => {
    const state = await getTab(tabId);
    let reachable = true;
    try { await chrome.tabs.sendMessage(tabId, { type: 'ping' }, { frameId: 0 }); } catch { reachable = false; }
    return {
      state: state && state.origin === originOf(url) ? state : null,
      hasVideo: Boolean(frames.get(tabId)?.reports.size),
      reachable
    };
  },
  'words:delete': ({ word }) => storage.deleteWord(word),
  'words:clear': () => storage.clearWords(),
  'words:import': ({ data }) => storage.importBackup(data),

  // From content scripts
  'state:get': async (_message, sender) => {
    const state = await getTab(sender.tab.id);
    return state && state.origin === originOf(sender.tab.url) ? state : null;
  },
  'offset:set': ({ offset }, sender) => serial(async () => {
    const state = await getTab(sender.tab.id);
    if (state) await setTab(sender.tab.id, { ...state, offset });
  }),
  'frame:report': ({ score }, sender) => arbitrate(sender.tab.id, sender.frameId, score),
  'shortcut:relay': async ({ code, shiftKey }, sender) => {
    const winner = frames.get(sender.tab.id)?.winner;
    if (winner === null || winner === undefined || winner === sender.frameId) return;
    await chrome.tabs.sendMessage(sender.tab.id, { type: 'shortcut', code, shiftKey }, { frameId: winner });
  },
  'word:save': ({ entry }) => storage.saveWord(entry),
  'word:known': ({ word, known }) => storage.setKnown(word, known),
  translate: ({ word, sentence }) => translator.translateWord(word, sentence)
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const handler = handlers[message?.type];
  if (!handler || sender.id !== chrome.runtime.id) return false;
  Promise.resolve(handler(message, sender)).then(
    (data) => sendResponse({ ok: true, data }),
    (error) => sendResponse({ ok: false, error: typeof error.code === 'string' ? error.code : 'failed' })
  );
  return true;
});

chrome.tabs.onRemoved.addListener((tabId) => {
  frames.delete(tabId);
  chrome.storage.session.remove(sessionKey(tabId));
});

// A navigation replaces every frame, so forget old video reports.
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.status === 'loading') frames.delete(tabId);
});
