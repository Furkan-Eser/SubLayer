// Swappable translation adapter. Runs in the service worker to avoid page CORS rules.
// To change provider, replace `googleProvider` with another (word, context, signal) => Promise<string>.
(() => {
  const SL = (globalThis.SubLayer = globalThis.SubLayer || {});
  const TIMEOUT_MS = 6000;
  const CACHE_LIMIT = 500;
  const cache = new Map();

  const fail = (code) => Object.assign(new Error(code), { code });

  async function googleProvider(word, _contextSentence, signal) {
    const url = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=tr&dt=t&q=' +
      encodeURIComponent(word);
    const response = await fetch(url, { signal, credentials: 'omit' });
    if (response.status === 429) throw fail('rate');
    if (!response.ok) throw fail('failed');
    const data = await response.json();
    return (data?.[0] || []).map((part) => part?.[0] || '').join('').trim();
  }

  async function translateWord(word, contextSentence = '') {
    const key = word.toLocaleLowerCase('en-US');
    if (cache.has(key)) return cache.get(key);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const meaning = await googleProvider(word, contextSentence, controller.signal);
      if (!meaning) throw fail('failed');
      cache.set(key, meaning);
      if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
      return meaning;
    } catch (error) {
      // DOMException has a numeric `code`, so test for our string codes only.
      if (typeof error.code === 'string') throw error;
      if (error.name === 'AbortError') throw fail('timeout');
      throw fail(navigator.onLine ? 'failed' : 'offline');
    } finally {
      clearTimeout(timer);
    }
  }

  SL.translator = { translateWord };
})();
