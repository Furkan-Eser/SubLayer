// The only module that touches chrome.storage.local.
// Each word has its own key, so saving stays fast with tens of thousands of entries.
// Word mutations must run in the service worker (single writer).
(() => {
  const SL = (globalThis.SubLayer = globalThis.SubLayer || {});
  const DEFAULT_SETTINGS = Object.freeze({
    fontSize: 24, bgOpacity: 75, bgColor: '#121212', textColor: '#ffffff',
    textShadow: true, maxWidth: 80, paddingX: 18, radius: 10,
    visible: true, hoverPause: true, shortcuts: true, secondaryAbove: false
  });
  const DEFAULT_POSITION = Object.freeze({ x: 0.5, y: 0.88 }); // viewport fractions: center, bottom
  const RECENT_LIMIT = 5;
  const area = () => chrome.storage.local;
  const read = async (key) => (await area().get(key))[key];
  const normalize = (word) => String(word).replace(/’/g, "'").toLocaleLowerCase('en-US').trim();

  let queue = Promise.resolve();
  const serial = (task) => {
    const run = queue.then(task);
    queue = run.catch(() => {});
    return run;
  };

  const newestFirst = (a, b) => b.savedAt.localeCompare(a.savedAt);

  async function getWords() {
    const all = await area().get(null);
    return Object.keys(all).filter((k) => k.startsWith('w:')).map((k) => all[k]).sort(newestFirst);
  }

  async function rebuildMeta() {
    const words = await getWords();
    await area().set({ meta: { count: words.length, recent: words.slice(0, RECENT_LIMIT) } });
  }

  const getMeta = async () => (await read('meta')) || { count: 0, recent: [] };

  SL.storage = {
    DEFAULT_SETTINGS,
    DEFAULT_POSITION,
    normalize,
    getWords,
    getMeta,
    getSettings: async () => ({ ...DEFAULT_SETTINGS, ...(await read('settings')) }),
    saveSettings: (patch) => serial(async () => {
      await area().set({ settings: { ...DEFAULT_SETTINGS, ...(await read('settings')), ...patch } });
    }),
    getPosition: async () => ({ ...DEFAULT_POSITION, ...(await read('position')) }),
    savePosition: (position) => area().set({ position }),
    getWordState: async (word) => {
      const key = normalize(word);
      const found = await area().get([`w:${key}`, `k:${key}`]);
      return { entry: found[`w:${key}`] || null, known: Boolean(found[`k:${key}`]) };
    },
    saveWord: (input) => serial(async () => {
      const key = normalize(input.word);
      if (!key) throw new Error('empty word');
      const old = await read(`w:${key}`);
      const now = new Date();
      const entry = {
        id: old?.id || crypto.randomUUID(),
        key,
        word: input.word,
        meaning: input.meaning || '',
        sentence: input.sentence || '',
        savedAt: old?.savedAt || now.toISOString(),
        savedAtReadable: old?.savedAtReadable || now.toLocaleString('tr-TR'),
        sourceTitle: input.sourceTitle || '',
        sourceHost: input.sourceHost || ''
      };
      const meta = await getMeta();
      const recent = [entry, ...meta.recent.filter((w) => w.key !== key)]
        .sort(newestFirst).slice(0, RECENT_LIMIT);
      await area().set({ [`w:${key}`]: entry, meta: { count: meta.count + (old ? 0 : 1), recent } });
      return entry;
    }),
    deleteWord: (word) => serial(async () => {
      await area().remove(`w:${normalize(word)}`);
      await rebuildMeta();
    }),
    setKnown: (word, known) => serial(async () => {
      const key = `k:${normalize(word)}`;
      if (known) await area().set({ [key]: true });
      else await area().remove(key);
    }),
    clearWords: () => serial(async () => {
      const all = await area().get(null);
      await area().remove(Object.keys(all).filter((k) => /^(w|k):/.test(k)));
      await area().set({ meta: { count: 0, recent: [] } });
    }),
    exportBackup: async () => {
      const all = await area().get(null);
      const known = Object.keys(all).filter((k) => k.startsWith('k:')).map((k) => k.slice(2));
      return { app: 'SubLayer', version: 1, words: await getWords(), known };
    },
    importBackup: (data) => serial(async () => {
      if (data?.app !== 'SubLayer' || !Array.isArray(data.words)) throw new Error('invalid backup');
      const items = {};
      let count = 0;
      const text = (v) => (typeof v === 'string' ? v : '');
      for (const raw of data.words) {
        const key = normalize(text(raw?.word));
        if (!key) continue;
        const date = new Date(text(raw.savedAt) || Date.now());
        const savedAt = (Number.isNaN(date.getTime()) ? new Date() : date).toISOString();
        items[`w:${key}`] = {
          id: text(raw.id) || crypto.randomUUID(), key, word: text(raw.word),
          meaning: text(raw.meaning), sentence: text(raw.sentence), savedAt,
          savedAtReadable: new Date(savedAt).toLocaleString('tr-TR'),
          sourceTitle: text(raw.sourceTitle), sourceHost: text(raw.sourceHost)
        };
        count++;
      }
      for (const word of Array.isArray(data.known) ? data.known : []) {
        if (typeof word === 'string') items[`k:${normalize(word)}`] = true;
      }
      await area().set(items);
      await rebuildMeta();
      return count;
    })
  };
})();
