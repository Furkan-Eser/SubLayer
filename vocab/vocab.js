(() => {
  const { t, storage, exporter, localize } = globalThis.SubLayer;
  const PAGE = 40;
  const $ = (id) => document.getElementById(id);
  let words = [];
  let filtered = [];
  let shown = 0;
  let searchTimer = 0;
  let reloadTimer = 0;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  async function send(message) {
    const reply = await chrome.runtime.sendMessage(message);
    if (!reply?.ok) throw new Error(reply?.error);
    return reply.data;
  }

  // Folds Turkish dotted/dotless i so search matches regardless of casing.
  const fold = (text) => text.toLocaleLowerCase('tr-TR').replace(/ı/g, 'i');

  function row(entry) {
    const item = el('li');
    const head = el('div');
    head.append(el('strong', '', entry.word), el('span', 'meaning', entry.meaning));
    const remove = el('button', 'danger', t('delete'));
    remove.type = 'button';
    remove.addEventListener('click', () => send({ type: 'words:delete', word: entry.word }));
    const source = [entry.savedAtReadable, entry.sourceTitle || entry.sourceHost].filter(Boolean).join(', ');
    item.append(head, remove, el('p', 'detail', entry.sentence), el('p', 'date', source));
    return item;
  }

  function showMore() {
    const batch = filtered.slice(shown, shown + PAGE);
    $('list').append(...batch.map(row));
    shown += batch.length;
    $('more').hidden = shown >= filtered.length;
  }

  function applyFilter(keep = PAGE) {
    const query = fold($('search').value.trim());
    filtered = query ? words.filter((w) => w.haystack.includes(query)) : words;
    shown = 0;
    $('list').replaceChildren();
    do showMore(); while (shown < keep && shown < filtered.length);
    if (!filtered.length) $('list').append(el('li', '', t(words.length ? 'noResults' : 'noWords')));
  }

  async function reload() {
    words = (await storage.getWords()).map((w) => ({
      ...w, haystack: fold(`${w.word}\n${w.meaning}\n${w.sentence}`)
    }));
    $('total').textContent = t('total', words.length.toLocaleString('tr-TR'));
    applyFilter(Math.max(shown, PAGE));
  }

  function download(name, content, type) {
    const link = el('a');
    link.href = URL.createObjectURL(new Blob([content], { type }));
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  const stamp = () => new Date().toISOString().slice(0, 10);

  localize(document);
  $('search').placeholder = t('search');
  document.title = `SubLayer: ${t('vocabTitle')}`;

  $('search').addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => applyFilter(), 200);
  });
  $('more').addEventListener('click', showMore);
  $('csv').addEventListener('click', () =>
    download(`sublayer-${stamp()}.csv`, exporter.toCsv(words), 'text/csv;charset=utf-8'));
  $('anki').addEventListener('click', () =>
    download(`sublayer-anki-${stamp()}.txt`, exporter.toAnki(words), 'text/plain;charset=utf-8'));
  $('json').addEventListener('click', async () => download(`sublayer-backup-${stamp()}.json`,
    JSON.stringify(await storage.exportBackup()), 'application/json'));
  $('import').addEventListener('click', () => $('file').click());
  $('file').addEventListener('change', async () => {
    const file = $('file').files[0];
    if (!file) return;
    try {
      const data = JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
      $('notice').textContent = t('imported', await send({ type: 'words:import', data }));
    } catch {
      $('notice').textContent = t('importError');
    }
    $('file').value = '';
  });
  $('clear').addEventListener('click', () => {
    $('confirm').returnValue = '';
    $('confirm').showModal();
  });
  $('confirm').addEventListener('close', () => {
    if ($('confirm').returnValue === 'ok') send({ type: 'words:clear' });
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !Object.keys(changes).some((k) => k === 'meta' || k.startsWith('w:'))) return;
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(reload, 150);
  });
  reload();
})();
