// Pure formatters for vocabulary exports.
(() => {
  const SL = (globalThis.SubLayer = globalThis.SubLayer || {});
  const FIELDS = ['word', 'meaning', 'sentence', 'savedAt'];
  // Prevents spreadsheet apps from executing subtitle text as a formula.
  const safe = (value) => {
    const text = String(value ?? '');
    return /^\s*[=+\-@]/.test(text) ? `'${text}` : text;
  };
  const quote = (value) => `"${safe(value).replace(/"/g, '""')}"`;

  SL.exporter = {
    toCsv: (words) => '\uFEFF' + [FIELDS.join(','),
      ...words.map((w) => FIELDS.map((f) => quote(w[f])).join(','))].join('\r\n'),
    toAnki: (words) => ['#separator:tab', '#html:false', `#columns:${FIELDS.join('\t')}`,
      ...words.map((w) => FIELDS.map((f) => String(w[f] ?? '').replace(/[\t\r\n]+/g, ' ')
        .replace(/^#/, ' #').replace(/^"/, ' "')).join('\t'))].join('\n')
  };
})();
