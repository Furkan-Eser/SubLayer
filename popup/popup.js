(() => {
  const { t, storage, srt, localize } = globalThis.SubLayer;
  const MAX_BYTES = 3 * 1024 * 1024;
  const SLOTS = { primary: 'dropPrimary', secondary: 'dropSecondary' };
  const $ = (id) => document.getElementById(id);
  let tab = null;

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

  function setStatus(text, isError) {
    $('status').textContent = text;
    $('status').classList.toggle('error', Boolean(isError));
  }

  async function setTrack(slot, track) {
    const { delivered } = await send({ type: 'subtitle:set', tabId: tab.id, url: tab.url, slot, track });
    await refreshTracks();
    if (!delivered) setStatus(t('reload'), true);
  }

  async function loadFile(slot, file) {
    if (!file || !tab) return;
    if (file.size > MAX_BYTES) return setStatus(t('tooLarge'), true);
    try {
      const fallback = slot === 'secondary' ? 'windows-1254' : 'windows-1252';
      const cues = srt.parse(srt.decode(await file.arrayBuffer(), fallback));
      if (!cues.length) return setStatus(t('parseError'), true);
      await setTrack(slot, { name: file.name, cues });
    } catch {
      setStatus(t('parseError'), true);
    }
  }

  function buildTracks() {
    for (const [slot, label] of Object.entries(SLOTS)) {
      const zone = el('label', 'drop', t(label));
      const input = el('input');
      input.type = 'file';
      input.accept = '.srt,.vtt';
      zone.append(input);
      const meta = el('div', 'meta');
      const info = el('span', '', t('noFile'));
      info.id = `info-${slot}`;
      const remove = el('button', '', t('remove'));
      remove.type = 'button';
      remove.id = `remove-${slot}`;
      remove.hidden = true;
      remove.addEventListener('click', () => setTrack(slot, null));
      meta.append(info, remove);

      input.addEventListener('change', () => { loadFile(slot, input.files[0]); input.value = ''; });
      zone.addEventListener('dragover', () => zone.classList.add('over'));
      zone.addEventListener('dragleave', () => zone.classList.remove('over'));
      zone.addEventListener('drop', (e) => {
        zone.classList.remove('over');
        loadFile(slot, e.dataTransfer.files[0]);
      });
      $('tracks').append(zone, meta);
    }
    // A drop must never navigate the popup to the file.
    ['dragover', 'drop'].forEach((name) => window.addEventListener(name, (e) => e.preventDefault()));
  }

  async function refreshTracks() {
    if (!tab) return;
    const { state, hasVideo, reachable } = await send({ type: 'subtitle:status', tabId: tab.id, url: tab.url });
    for (const slot of Object.keys(SLOTS)) {
      const track = state?.[slot];
      $(`info-${slot}`).textContent = track ? `${track.name} (${t('cues', track.cues.length)})` : t('noFile');
      $(`remove-${slot}`).hidden = !track;
    }
    if (!reachable) setStatus(t('reload'), true);
    else setStatus(state ? t(hasVideo ? 'videoFound' : 'videoMissing') : '');
  }

  async function buildControls() {
    const settings = await storage.getSettings();
    const controls = [
      ['fontSize', 'range', 14, 48, 'px'], ['bgOpacity', 'range', 0, 100, '%'],
      ['bgColor', 'color'], ['textColor', 'color'],
      ['maxWidth', 'range', 30, 96, '%'], ['paddingX', 'range', 4, 48, 'px'], ['radius', 'range', 0, 24, 'px'],
      ['textShadow', 'checkbox'], ['visible', 'checkbox'], ['hoverPause', 'checkbox'],
      ['shortcuts', 'checkbox'], ['secondaryAbove', 'checkbox']
    ];
    for (const [key, type, min, max, unit] of controls) {
      const row = el('label', type === 'checkbox' ? 'row toggle' : 'row');
      const input = el('input');
      input.type = type;
      if (type === 'range') { input.min = min; input.max = max; }
      if (type === 'checkbox') input.checked = settings[key];
      else input.value = settings[key];
      row.append(el('span', '', t(key)), input);
      const output = type === 'range' ? el('output', '', `${settings[key]}${unit}`) : null;
      if (output) row.append(output);
      input.addEventListener('input', () => {
        const value = type === 'checkbox' ? input.checked : type === 'range' ? Number(input.value) : input.value;
        if (output) output.textContent = `${value}${unit}`;
        storage.saveSettings({ [key]: value });
      });
      $('controls').append(row);
    }
  }

  async function refreshWords() {
    const { count, recent } = await storage.getMeta();
    $('count').textContent = count.toLocaleString('tr-TR');
    const items = recent.map((w) => el('li', '', `${w.word}: ${w.meaning}`));
    $('recent').replaceChildren(...(items.length ? items : [el('li', '', t('noWords'))]));
  }

  async function init() {
    localize(document);
    buildTracks();
    $('reset-position').addEventListener('click', () => storage.savePosition({ ...storage.DEFAULT_POSITION }));
    $('open-vocab').addEventListener('click', () =>
      chrome.tabs.create({ url: chrome.runtime.getURL('vocab/vocab.html') }));
    await Promise.all([buildControls(), refreshWords()]);
    [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    await refreshTracks();
  }

  init().catch(() => setStatus(t('reload'), true));
})();
