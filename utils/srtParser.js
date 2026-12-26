// Tolerant SRT / WebVTT parser. Returns cues sorted by start time (seconds).
(() => {
  const SL = (globalThis.SubLayer = globalThis.SubLayer || {});
  const TIME = String.raw`(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[,.](\d{1,3}))?`;
  const TIMING = new RegExp(`^\\s*${TIME}\\s*-->\\s*${TIME}`);
  const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', lrm: '', rlm: '' };

  const seconds = (h, m, s, ms) =>
    Number(h || 0) * 3600 + Number(m) * 60 + Number(s) + Number((ms || '0').padEnd(3, '0')) / 1000;

  function clean(line) {
    return line
      .replace(/\{[^}]*\}/g, '')
      .replace(/<\/?[a-z0-9][^>]*>/gi, '')
      .replace(/&(#\d+|[a-z]+);/gi, (match, name) => {
        if (name[0] === '#') {
          const code = Number(name.slice(1));
          return code <= 0x10ffff ? String.fromCodePoint(code) : match;
        }
        return ENTITIES[name.toLowerCase()] ?? match;
      })
      .trim();
  }

  function addCue(cues, match, lines) {
    const start = seconds(match[1], match[2], match[3], match[4]);
    const end = seconds(match[5], match[6], match[7], match[8]);
    const text = lines.map(clean).filter(Boolean).join('\n');
    if (text && end > start) cues.push({ start, end, text });
  }

  function parse(input) {
    const source = String(input || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const cues = [];
    if (source.startsWith('WEBVTT')) {
      // VTT blocks are blank-line separated; NOTE/STYLE blocks have no timing line.
      for (const block of source.split(/\n\s*\n/)) {
        const lines = block.split('\n');
        const at = lines.findIndex((line) => TIMING.test(line));
        if (at >= 0) addCue(cues, lines[at].match(TIMING), lines.slice(at + 1));
      }
    } else {
      // SRT: split on timing lines so missing indexes or stray blank lines do not matter.
      const lines = source.split('\n');
      const marks = [];
      lines.forEach((line, i) => { if (TIMING.test(line)) marks.push(i); });
      marks.forEach((at, n) => {
        const body = lines.slice(at + 1, marks[n + 1] ?? lines.length).filter((l) => l.trim());
        if (n + 1 < marks.length && /^\s*\d+\s*$/.test(body[body.length - 1] || '')) body.pop();
        addCue(cues, lines[at].match(TIMING), body);
      });
    }
    return cues.sort((a, b) => a.start - b.start);
  }

  // Decodes UTF-8 first, then falls back to a legacy single-byte code page.
  function decode(buffer, fallback) {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
      return new TextDecoder(fallback).decode(buffer);
    }
  }

  // Binary search over start times; a running max of end times handles overlaps.
  function createTrack(cues) {
    let max = 0;
    const maxEnd = cues.map((cue) => (max = Math.max(max, cue.end)));
    return {
      textAt(time) {
        let low = 0;
        let high = cues.length - 1;
        let last = -1;
        while (low <= high) {
          const mid = (low + high) >> 1;
          if (cues[mid].start <= time) { last = mid; low = mid + 1; } else high = mid - 1;
        }
        const active = [];
        for (let i = last; i >= 0 && maxEnd[i] > time; i--) {
          if (cues[i].end > time) active.unshift(cues[i].text);
        }
        return active.join('\n');
      }
    };
  }

  SL.srt = { parse, decode, createTrack };
})();
