// Runs in every frame. Stays idle until the tab has a subtitle, and only the frame
// that owns the main video (decided by the service worker) shows the overlay.
(() => {
  const SL = globalThis.SubLayer;
  if (!SL || SL.contentStarted) return;
  SL.contentStarted = true;
  const { t, storage } = SL;

  let state = null; // { primary, secondary, offset }
  let settings = { ...storage.DEFAULT_SETTINGS };
  let position = { ...storage.DEFAULT_POSITION };
  let tracks = {};
  let video = null;
  let ui = null;
  let observer = null;
  let poll = 0;
  let scanTimer = 0;
  let frameRequest = 0;
  let renderKey = null;
  let hovering = false;
  let pausedByUs = false;
  let popover = null;
  let leaveTimer = 0;
  let toastTimer = 0;
  let drag = null;
  let suppressClick = false;
  const meanings = new Map();

  async function send(message) {
    const reply = await chrome.runtime.sendMessage(message);
    if (!reply?.ok) throw Object.assign(new Error('request failed'), { code: reply?.error });
    return reply.data;
  }
  // Fails only when the extension was reloaded and this script is orphaned.
  const quietly = (message) => send(message).catch(() => {});

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function button(label, onClick, className) {
    const node = el('button', className, label);
    node.type = 'button';
    node.addEventListener('click', onClick);
    return node;
  }

  // ---------- Video detection ----------
  function findVideos() {
    const list = [...document.querySelectorAll('video')];
    if (list.length) return list;
    const walk = (root) => {
      for (const node of root.querySelectorAll('*')) {
        if (!node.shadowRoot || node === ui?.host) continue;
        list.push(...node.shadowRoot.querySelectorAll('video'));
        walk(node.shadowRoot);
      }
    };
    walk(document);
    return list;
  }

  function score(candidate) {
    const rect = candidate.getBoundingClientRect();
    const style = getComputedStyle(candidate);
    if (rect.width < 160 || rect.height < 90 || style.visibility === 'hidden' ||
        style.display === 'none' || style.opacity === '0') return 0;
    let value = rect.width * rect.height;
    if (!candidate.paused && !candidate.ended) value *= 2;
    if (candidate.muted) value *= 0.5;
    if (candidate.duration < 60) value *= 0.3; // short clips are usually ads or previews
    return value;
  }

  async function scan() {
    if (!state) return;
    let best = null;
    let bestScore = 0;
    for (const candidate of findVideos()) {
      const value = score(candidate);
      if (value > bestScore) { best = candidate; bestScore = value; }
    }
    if (best !== video) setVideo(best);
    let winner = false;
    try {
      winner = await send({ type: 'frame:report', score: bestScore });
    } catch {
      return;
    }
    if (winner && state && video) { mount(); attach(false); render(); } else unmount();
  }

  const onPlay = () => { pausedByUs = false; loop(); };
  const VIDEO_EVENTS = ['timeupdate', 'seeked', 'pause'];

  function setVideo(next) {
    if (video) {
      VIDEO_EVENTS.forEach((name) => video.removeEventListener(name, render));
      video.removeEventListener('play', onPlay);
    }
    video = next;
    pausedByUs = false;
    if (video) {
      VIDEO_EVENTS.forEach((name) => video.addEventListener(name, render));
      video.addEventListener('play', onPlay);
      loop();
    }
  }

  function loop() {
    cancelAnimationFrame(frameRequest);
    const tick = () => {
      render();
      if (video && !video.paused && ui) frameRequest = requestAnimationFrame(tick);
    };
    frameRequest = requestAnimationFrame(tick);
  }

  // ---------- Overlay ----------
  async function loadStyles(shadow) {
    const css = await (await fetch(chrome.runtime.getURL('content/overlay.css'))).text();
    // Constructed stylesheets are not blocked by the page's style CSP.
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    shadow.adoptedStyleSheets = [sheet];
  }

  function mount() {
    if (ui) return;
    const host = el('div');
    host.setAttribute('data-sublayer', '');
    host.setAttribute('popover', 'manual'); // lets the overlay enter the top layer
    const hostStyle = {
      all: 'initial', display: 'block', position: 'fixed', inset: '0', width: '100%', height: '100%',
      margin: '0', padding: '0', border: '0', background: 'transparent', overflow: 'visible',
      'pointer-events': 'none', 'z-index': '2147483647', visibility: 'hidden'
    };
    Object.entries(hostStyle).forEach(([k, v]) => host.style.setProperty(k, v, 'important'));
    const shadow = host.attachShadow({ mode: 'open' });

    const zone = el('div', 'zone');
    const box = el('div', 'box');
    const bar = el('div', 'bar');
    const pill = el('div', 'pill');
    const readout = el('output');
    const step = (delta) => button(`${delta > 0 ? '+' : ''}${delta}s`, () => changeOffset(delta));
    pill.append(step(-0.5), step(-0.1), readout, step(0.1), step(0.5),
      button(`${t('reset')} (0.0s)`, () => changeOffset(null)));
    bar.append(pill);
    zone.append(box, bar);
    zone.hidden = true;
    const backdrop = el('div', 'backdrop');
    const card = el('div', 'popover');
    card.setAttribute('role', 'dialog');
    const toast = el('div', 'toast');
    toast.setAttribute('role', 'status');
    backdrop.hidden = card.hidden = toast.hidden = true;
    shadow.append(backdrop, zone, card, toast);
    ui = { host, shadow, zone, box, bar, readout, backdrop, card, toast };

    // Keep our clicks from toggling the site's player.
    ['click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'keydown']
      .forEach((name) => host.addEventListener(name, (e) => e.stopPropagation()));
    zone.addEventListener('mouseenter', onEnter);
    zone.addEventListener('mouseleave', onLeave);
    zone.addEventListener('pointerdown', startDrag);
    backdrop.addEventListener('click', closePopover);

    renderKey = null;
    attach(true);
    loadStyles(shadow).then(() => {
      if (ui?.host !== host) return;
      host.style.setProperty('visibility', 'visible', 'important');
      renderKey = null;
      render();
    }).catch(() => unmount());
    loop();
  }

  function unmount() {
    if (!ui) return;
    closePopover();
    clearTimeout(leaveTimer);
    hovering = false;
    drag = null;
    resume();
    cancelAnimationFrame(frameRequest);
    ui.host.remove();
    ui = null;
  }

  // Re-parents the overlay for fullscreen and lifts it into the top layer.
  // `force` re-opens the popover so it stacks above a newly fullscreened element.
  function attach(force) {
    if (!ui) return;
    let full = document.fullscreenElement;
    while (full?.shadowRoot?.fullscreenElement) full = full.shadowRoot.fullscreenElement;
    let parent = document.body || document.documentElement;
    // A <video> cannot show children; the top layer alone covers that case.
    if (full && !/^(VIDEO|IFRAME|CANVAS|IMG|OBJECT|EMBED)$/.test(full.tagName)) {
      parent = full.shadowRoot || full;
    }
    const moved = ui.host.parentNode !== parent;
    if (!force && !moved) return;
    if (moved) parent.append(ui.host);
    try {
      if (ui.host.matches(':popover-open')) ui.host.hidePopover();
      if (full) ui.host.showPopover();
    } catch { /* z-index still applies */ }
    place();
  }

  const clamp = (value, min, max) => Math.min(Math.max(value, min), Math.max(min, max));
  const viewportWidth = () => document.documentElement.clientWidth || innerWidth;

  function place() {
    if (!ui || ui.zone.hidden) return;
    const { zone, box, bar } = ui;
    const vw = viewportWidth();
    zone.style.left = '0px'; // measure without right-edge shrinking
    zone.style.maxWidth = `${(vw * settings.maxWidth) / 100}px`;
    const width = zone.offsetWidth;
    const height = box.offsetHeight;
    const left = clamp(position.x * vw - width / 2, 4, vw - width - 4);
    const top = clamp(position.y * innerHeight - height, 4, innerHeight - height - 4);
    zone.style.left = `${left}px`;
    zone.style.top = `${top}px`;
    zone.classList.toggle('below', top < 50);
    const barLeft = left + width / 2 - bar.offsetWidth / 2;
    const shift = clamp(barLeft, 4, vw - bar.offsetWidth - 4) - barLeft;
    bar.style.transform = `translateX(calc(-50% + ${shift}px))`;
  }

  function applySettings() {
    if (!ui) return;
    const { box } = ui;
    const hex = parseInt(settings.bgColor.slice(1), 16);
    box.style.setProperty('--bg', `${hex >> 16}, ${(hex >> 8) & 255}, ${hex & 255}`);
    box.style.setProperty('--alpha', settings.bgOpacity / 100);
    box.style.setProperty('--fg', settings.textColor);
    box.style.setProperty('--size', `${settings.fontSize}px`);
    box.style.setProperty('--px', `${settings.paddingX}px`);
    box.style.setProperty('--radius', `${settings.radius}px`);
    box.classList.toggle('shadow', settings.textShadow);
    box.classList.toggle('framed', settings.bgOpacity > 0);
  }

  const WORD = /([\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*)/gu;

  function clickableLine(text) {
    const line = el('div', 'line');
    text.split(WORD).forEach((part, i) => {
      if (i % 2 === 0 || !/\p{L}/u.test(part)) { line.append(part); return; }
      const word = el('span', 'word', part);
      word.tabIndex = 0;
      word.setAttribute('role', 'button');
      const open = () => openPopover(part, text.replace(/\n/g, ' '), word.getBoundingClientRect());
      word.addEventListener('click', () => { if (!suppressClick) open(); });
      word.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
      });
      line.append(word);
    });
    return line;
  }

  function render() {
    if (!ui || !video || !state) return;
    const time = video.currentTime + state.offset;
    const primary = tracks.primary?.textAt(time) || '';
    const secondary = tracks.secondary?.textAt(time) || '';
    const key = JSON.stringify([primary, secondary, hovering, settings.visible]);
    if (key === renderKey) return;
    renderKey = key;

    const lines = [];
    if (primary) lines.push(clickableLine(primary));
    if (secondary) lines.push(el('div', 'line secondary', secondary));
    if (settings.secondaryAbove) lines.reverse();
    // Keep a placeholder under the pointer so the sync bar never vanishes mid-adjustment.
    if (!lines.length && hovering) lines.push(el('div', 'line', '…'));
    applySettings();
    ui.box.replaceChildren(...lines);
    ui.zone.hidden = !settings.visible || !lines.length;
    // A hidden element never fires mouseleave.
    if (ui.zone.hidden && hovering) {
      hovering = false;
      ui.zone.classList.remove('hover');
      resume();
    }
    ui.readout.textContent = formatOffset(state.offset);
    place();
  }

  // ---------- Offset and visibility ----------
  const formatOffset = (value) => `${value > 0 ? '+' : ''}${value.toFixed(1)}s`;

  function flash(text) {
    if (!ui) return;
    ui.toast.textContent = text;
    ui.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { if (ui) ui.toast.hidden = true; }, 1200);
  }

  function changeOffset(delta, announce) {
    if (!state) return;
    state.offset = delta === null ? 0 : Math.round((state.offset + delta) * 10) / 10;
    quietly({ type: 'offset:set', offset: state.offset });
    renderKey = null;
    render();
    if (announce) flash(t('offset', formatOffset(state.offset)));
  }

  function runShortcut(code, shiftKey) {
    const size = shiftKey ? 0.1 : 0.5;
    if (code === 'KeyZ') changeOffset(-size, true);
    else if (code === 'KeyX') changeOffset(size, true);
    else if (code === 'KeyC') changeOffset(null, true);
    else if (code === 'KeyV') {
      settings.visible = !settings.visible;
      storage.saveSettings({ visible: settings.visible }).catch(() => {});
      renderKey = null;
      render();
      flash(t(settings.visible ? 'shown' : 'hidden'));
    }
  }

  window.addEventListener('keydown', (event) => {
    if (!state) return;
    if (event.key === 'Escape' && popover) {
      event.preventDefault();
      event.stopImmediatePropagation();
      closePopover();
      return;
    }
    if (!settings.shortcuts || event.ctrlKey || event.metaKey || event.altKey) return;
    if (!['KeyZ', 'KeyX', 'KeyC', 'KeyV'].includes(event.code)) return;
    const target = event.composedPath()[0];
    if (target?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName)) return;
    if (ui) {
      event.preventDefault();
      event.stopImmediatePropagation();
      runShortcut(event.code, event.shiftKey);
    } else {
      // Focus is in a frame without the overlay: forward to the video frame.
      quietly({ type: 'shortcut:relay', code: event.code, shiftKey: event.shiftKey });
    }
  }, true);

  // ---------- Hover pause ----------
  function pause() {
    if (video && !video.paused && !video.ended) {
      pausedByUs = true;
      video.pause();
    }
  }

  function resume() {
    if (!pausedByUs || hovering || popover || !video) return;
    pausedByUs = false;
    video.play().catch(() => {});
  }

  function onEnter() {
    clearTimeout(leaveTimer);
    hovering = true;
    ui.zone.classList.add('hover');
    if (settings.hoverPause) pause();
    place();
  }

  function onLeave() {
    if (drag?.moved) return;
    clearTimeout(leaveTimer);
    leaveTimer = setTimeout(() => {
      hovering = false;
      ui?.zone.classList.remove('hover');
      render();
      resume();
    }, 150);
  }

  // ---------- Drag and drop ----------
  function startDrag(event) {
    if (event.button !== 0 || event.composedPath().includes(ui.bar)) return;
    const rect = ui.zone.getBoundingClientRect();
    drag = { x: event.clientX, y: event.clientY, left: rect.left, top: rect.top, moved: false };
    window.addEventListener('pointermove', moveDrag, true);
    window.addEventListener('pointerup', endDrag, true);
    window.addEventListener('pointercancel', endDrag, true);
  }

  function moveDrag(event) {
    if (!drag) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved) {
      if (!(event.buttons & 1)) { endDrag(); return; }
      if (Math.hypot(dx, dy) < 5) return;
      drag.moved = true;
      ui.zone.setPointerCapture(event.pointerId); // only now, so plain clicks reach words
      ui.zone.classList.add('dragging');
    }
    position = {
      x: clamp((drag.left + dx + ui.zone.offsetWidth / 2) / viewportWidth(), 0, 1),
      y: clamp((drag.top + dy + ui.box.offsetHeight) / innerHeight, 0, 1)
    };
    place();
  }

  function endDrag() {
    window.removeEventListener('pointermove', moveDrag, true);
    window.removeEventListener('pointerup', endDrag, true);
    window.removeEventListener('pointercancel', endDrag, true);
    if (drag?.moved && ui) {
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 0);
      storage.savePosition(position).catch(() => {});
      ui.zone.classList.remove('dragging');
      drag = null;
      if (!ui.zone.matches(':hover')) onLeave();
    }
    drag = null;
  }

  // ---------- Native <video> fullscreen ----------
  // Chrome draws the overlay above a fullscreen <video> but sends all input to the
  // video, so hover and clicks are matched against our element rectangles instead.
  function hitTest(event) {
    if (!ui || !event.isTrusted || document.fullscreenElement?.tagName !== 'VIDEO') return undefined;
    const selectors = ['.popover button', '.popover', '.word', '.bar button', '.bar', '.box'];
    for (const node of selectors.flatMap((q) => [...ui.shadow.querySelectorAll(q)])) {
      const r = node.getBoundingClientRect();
      if (r.width && getComputedStyle(node).visibility !== 'hidden' && event.clientX >= r.left &&
          event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom) return node;
    }
    return null;
  }

  let proxyHover = false;
  window.addEventListener('pointermove', (event) => {
    const node = hitTest(event);
    if (node === undefined || Boolean(node) === proxyHover) return;
    proxyHover = Boolean(node);
    if (proxyHover) { onEnter(); render(); } else onLeave();
  }, true);

  window.addEventListener('click', (event) => {
    const node = hitTest(event);
    if (node === undefined || (!node && !popover)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!node) closePopover();
    else if (node.matches('button, .word')) node.click();
  }, true);

  // ---------- Dictionary popover ----------
  async function openPopover(word, sentence, rect) {
    pause();
    const current = { word, sentence, rect, meaning: '', entry: null, known: false, error: '' };
    popover = current;
    drawPopover();
    try {
      Object.assign(current, await storage.getWordState(word));
    } catch { /* lookup still works without saved state */ }
    const key = storage.normalize(word);
    try {
      current.meaning = meanings.get(key) || await send({ type: 'translate', word, sentence });
      meanings.set(key, current.meaning);
    } catch (error) {
      current.meaning = current.entry?.meaning || '';
      if (!current.meaning) current.error = error.code || 'failed';
    }
    if (popover === current) drawPopover();
  }

  async function mutate(current, message) {
    try {
      await send(message);
      Object.assign(current, await storage.getWordState(current.word));
    } catch {
      flash(t('saveError'));
    }
    if (popover === current) drawPopover();
  }

  function drawPopover() {
    if (!ui || !popover) return;
    const current = popover;
    const { card, backdrop } = ui;
    const { entry, meaning, error, word, sentence, known, rect } = current;
    const actions = el('div', 'actions');
    const save = () => mutate(current, {
      type: 'word:save',
      entry: { word, meaning, sentence, sourceTitle: document.title.slice(0, 200), sourceHost: location.hostname }
    });
    const saveButton = button(t(entry ? 'saved' : 'save'), () => (
      entry ? mutate(current, { type: 'words:delete', word }) : save()
    ), 'primary');
    if (entry) saveButton.title = t('remove_saved');
    saveButton.disabled = !entry && !meaning;
    actions.append(saveButton);
    if (entry && meaning && (entry.sentence !== sentence || entry.meaning !== meaning)) {
      actions.append(button(t('update'), save));
    }
    actions.append(button(t('close'), closePopover));
    actions.append(button(t(known ? 'known' : 'markKnown'),
      () => mutate(current, { type: 'word:known', word, known: !known }), 'quiet'));
    if (error) actions.append(button(t('retry'), () => openPopover(word, sentence, rect)));

    const message = error ? t(error) : meaning || t('translating');
    card.replaceChildren(el('div', 'term', word), el('div', error ? 'meaning error' : 'meaning', message), actions);
    backdrop.hidden = card.hidden = false;
    const vw = viewportWidth();
    const above = rect.top - card.offsetHeight - 10;
    card.style.left = `${clamp(rect.left + rect.width / 2 - card.offsetWidth / 2, 8, vw - card.offsetWidth - 8)}px`;
    card.style.top = `${clamp(above >= 8 ? above : rect.bottom + 10, 8, innerHeight - card.offsetHeight - 8)}px`;
  }

  function closePopover() {
    if (!popover) return;
    popover = null;
    if (ui) ui.backdrop.hidden = ui.card.hidden = true;
    // Give mouseenter time to fire if the pointer now rests on the subtitle.
    setTimeout(resume, 80);
  }

  // ---------- Lifecycle ----------
  const scheduleScan = () => {
    if (scanTimer) return;
    scanTimer = setTimeout(() => { scanTimer = 0; scan(); }, 500);
  };

  function setState(next) {
    state = next;
    tracks = {};
    for (const slot of ['primary', 'secondary']) {
      if (next?.[slot]) tracks[slot] = SL.srt.createTrack(next[slot].cues);
    }
    renderKey = null;
    if (state) {
      if (!poll) {
        poll = setInterval(scan, 2000);
        observer = new MutationObserver(scheduleScan);
        observer.observe(document.documentElement, { childList: true, subtree: true });
      }
      scan();
    } else {
      clearInterval(poll);
      poll = 0;
      observer?.disconnect();
      unmount();
      setVideo(null);
      quietly({ type: 'frame:report', score: 0 });
    }
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.type === 'state') setState(message.state);
    else if (message.type === 'shortcut' && ui) runShortcut(message.code, message.shiftKey);
    else if (message.type === 'ping') sendResponse(true);
  });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local' || (!changes.settings && !changes.position)) return;
    if (changes.settings) settings = { ...storage.DEFAULT_SETTINGS, ...changes.settings.newValue };
    if (changes.position) position = { ...storage.DEFAULT_POSITION, ...changes.position.newValue };
    renderKey = null;
    applySettings();
    render();
    place();
  });

  document.addEventListener('fullscreenchange', () => {
    proxyHover = false;
    if (hovering) onLeave();
    attach(true);
  });
  window.addEventListener('resize', place);

  (async () => {
    [settings, position] = await Promise.all([storage.getSettings(), storage.getPosition()]);
    const initial = await send({ type: 'state:get' });
    if (initial) setState(initial);
  })().catch(() => {});
})();
