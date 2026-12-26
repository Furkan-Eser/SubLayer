// Classic script shared by content scripts, extension pages and the service worker.
(() => {
  const SL = (globalThis.SubLayer = globalThis.SubLayer || {});
  // Each row is [Turkish, English].
  const strings = {
    tagline: ['Her videoda kendi altyazın', 'Your subtitles on any video'],
    dropPrimary: ['İngilizce altyazıyı sürükle veya seç', 'Drop or choose English subtitles'],
    dropSecondary: ['İkinci altyazı (Türkçe, isteğe bağlı)', 'Second subtitle (Turkish, optional)'],
    noFile: ['Yüklü altyazı yok', 'No subtitle loaded'],
    cues: ['{0} satır', '{0} cues'],
    remove: ['Kaldır', 'Remove'],
    parseError: ['Dosya okunamadı veya boş. Geçerli bir .srt / .vtt dosyası seç.', 'Could not parse the file, or it is empty. Choose a valid .srt / .vtt file.'],
    tooLarge: ['Dosya çok büyük (en fazla 3 MB).', 'File is too large (3 MB maximum).'],
    reload: ['Bu sekmeye bağlanılamadı. Sayfayı yenile (chrome:// sayfaları desteklenmez).', 'Cannot reach this tab. Reload the page (chrome:// pages are unsupported).'],
    videoFound: ['Video bulundu', 'Video found'],
    videoMissing: ['Altyazı yüklü, video aranıyor…', 'Subtitle loaded, looking for a video…'],
    appearance: ['Görünüm', 'Appearance'],
    fontSize: ['Yazı boyutu', 'Font size'],
    bgOpacity: ['Arka plan opaklığı', 'Background opacity'],
    bgColor: ['Arka plan rengi', 'Background color'],
    textColor: ['Yazı rengi', 'Text color'],
    maxWidth: ['En fazla genişlik', 'Max width'],
    paddingX: ['Yatay boşluk', 'Horizontal padding'],
    radius: ['Köşe yuvarlaklığı', 'Corner radius'],
    textShadow: ['Yazı gölgesi / kontur', 'Text shadow / outline'],
    visible: ['Altyazıyı göster (V)', 'Show subtitles (V)'],
    hoverPause: ['Üzerine gelince duraklat', 'Pause on hover'],
    shortcuts: ['Klavye kısayolları (Z, X, C, V)', 'Keyboard shortcuts (Z, X, C, V)'],
    secondaryAbove: ['İkinci altyazı üstte', 'Second subtitle on top'],
    resetPosition: ['Konumu sıfırla', 'Reset position'],
    savedWords: ['Kayıtlı kelimeler', 'Saved words'],
    openVocab: ['Kelime defterini aç', 'Open vocabulary notebook'],
    noWords: ['Henüz kelime yok. Altyazıda bir kelimeye tıkla.', 'No words yet. Click a word in the subtitle.'],
    vocabTitle: ['Kelime Defteri', 'Vocabulary Notebook'],
    search: ['Kelime, anlam veya cümle ara', 'Search word, meaning or sentence'],
    loadMore: ['Daha fazla yükle', 'Load more'],
    noResults: ['Sonuç bulunamadı.', 'No results.'],
    total: ['{0} kelime', '{0} words'],
    exportCsv: ['CSV (Excel)', 'CSV (Excel)'],
    exportAnki: ['Anki (TSV)', 'Anki (TSV)'],
    exportJson: ['Yedek al', 'Back up'],
    importJson: ['Yedek yükle', 'Restore backup'],
    imported: ['{0} kelime içe aktarıldı.', 'Imported {0} words.'],
    importError: ['Geçersiz yedek dosyası.', 'Invalid backup file.'],
    clearAll: ['Tümünü sil', 'Delete all'],
    confirmClear: ['Tüm kayıtlı ve bilinen kelimeler silinsin mi?', 'Delete all saved and known words?'],
    cancel: ['Vazgeç', 'Cancel'],
    delete: ['Sil', 'Delete'],
    remove_saved: ['Kayıttan çıkarmak için tıkla', 'Click to remove'],
    translating: ['Çevriliyor…', 'Translating…'],
    offline: ['İnternet bağlantısı yok.', 'No internet connection.'],
    rate: ['Çeviri servisi yoğun. Biraz sonra dene.', 'Translation service is busy. Try again shortly.'],
    timeout: ['Çeviri zaman aşımına uğradı.', 'Translation timed out.'],
    failed: ['Çeviri alınamadı.', 'Translation failed.'],
    retry: ['Tekrar dene', 'Retry'],
    save: ['★ Kaydet', '★ Save'],
    saved: ['✓ Kaydedildi', '✓ Saved'],
    update: ['Güncelle', 'Update'],
    close: ['✓ Kapat', '✓ Close'],
    markKnown: ['Öğrendim', 'Mark known'],
    known: ['Öğrenildi ✓', 'Known ✓'],
    reset: ['Sıfırla', 'Reset'],
    offset: ['Kayma {0}', 'Offset {0}'],
    shown: ['Altyazı açık', 'Subtitles on'],
    hidden: ['Altyazı gizli', 'Subtitles hidden'],
    saveError: ['Kaydedilemedi. Sayfayı yenile.', 'Could not save. Reload the page.']
  };
  const LANGUAGE = 0; // 0 = Turkish, 1 = English
  SL.t = (key, ...args) =>
    (strings[key]?.[LANGUAGE] ?? key).replace(/\{(\d)\}/g, (_, i) => String(args[i]));
  SL.localize = (root) => {
    root.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = SL.t(el.dataset.i18n); });
  };
})();
