/**
 * Bilingual i18n module (Arabic default RTL + English LTR) for LarkPulse.
 *
 * Exports:
 *  - TRANSLATIONS: { ar: Record<string, string>, en: Record<string, string> }
 *  - class I18n
 */

const STORAGE_KEY = 'larkpulse_lang';

export const TRANSLATIONS = {
  ar: {
    // Brand & Status
    appName: 'MS Studio AI',
    appTagline: 'مشغّل الموسيقى والفيديو الاحترافي بدون إنترنت',
    allFormatsBadge: 'MP3 · FLAC · WAV · M4A · OPUS · MP4 · WEBM',
    offlineReady: 'يعمل بدون إنترنت',
    languageName: 'العربية',
    switchLanguage: 'English',

    // Navigation
    navSongs: 'الأغاني',
    navVideos: 'الفيديو / MV',
    navPlaylists: 'قوائم التشغيل',
    navFolders: 'المجلدات',
    navFavorites: 'المفضلة',
    navQueue: 'قائمة الانتظار',
    navWifiTransfer: 'نقل عبر Wi-Fi',

    // Library & Search
    searchPlaceholder: 'ابحث عن أغنية، فنان، ألبوم...',
    shuffleAll: 'تشغيل عشوائي للكل',
    playAll: 'تشغيل الكل',
    tracksCount: '{count} مقاطع',
    songsCount: '{count} أغنية',
    videosCount: '{count} فيديو',
    foldersCount: '{count} مجلدات',
    playlistsCount: '{count} قوائم تشغيل',
    sortBy: 'ترتيب حسب',
    sortTitle: 'العنوان',
    sortArtist: 'الفنان',
    sortDateAdded: 'تاريخ الإضافة',
    sortDuration: 'المدة',
    unknownArtist: 'فنان غير معروف',
    unknownAlbum: 'ألبوم غير معروف',
    localFiles: 'الملفات المحلية',
    emptyLibraryTitle: 'مكتبتك فارغة حالياً',
    emptyLibraryDesc: 'أضف ملفات الصوت أو الفيديو أو مجلداً كاملاً للاستمتاع بالتشغيل بدون إنترنت.',
    emptyFavorites: 'لا توجد مقاطع في المفضلة بعد',
    emptyQueue: 'قائمة الانتظار فارغة',
    emptyPlaylists: 'لم تُنشئ أي قائمة تشغيل بعد',
    emptySearch: 'لا توجد نتائج مطابقة لبحثك',
    clearQueue: 'مسح قائمة الانتظار',

    // Player Controls
    play: 'تشغيل',
    pause: 'إيقاف مؤقت',
    playPause: 'تشغيل / إيقاف مؤقت',
    next: 'التالي',
    previous: 'السابق',
    shuffle: 'تشغيل عشوائي',
    shuffleOn: 'التشغيل العشوائي مفعّل',
    shuffleOff: 'التشغيل العشوائي متوقف',
    repeat: 'التكرار',
    repeatOff: 'تكرار متوقف',
    repeatAll: 'تكرار الكل',
    repeatOne: 'تكرار الأغنية الحالية',
    speed: 'سرعة التشغيل',
    crossfade: 'انتقال سلس',
    crossfadeSeconds: '{sec} ثانية',
    crossfadeOff: 'متوقف',
    abLoop: 'تكرار A-B',
    abLoopSetA: 'تحديد النقطة A',
    abLoopSetB: 'تحديد النقطة B',
    abLoopActive: 'تكرار A-B نشط',
    abLoopClear: 'إلغاء تكرار A-B',
    vinylMode: 'وضع الأسطوانة',
    landscapeMode: 'الوضع الأفقي',
    lyrics: 'الكلمات',
    floatingLyrics: 'الكلمات العائمة',
    visualizer: 'المؤثرات المرئية',
    mvMode: 'وضع MV',
    audioOnlyMode: 'تشغيل كصوت فقط',
    pipMode: 'نافذة عائمة PiP',
    fullscreen: 'ملء الشاشة',
    volume: 'مستوى الصوت',
    mute: 'كتم الصوت',
    unmute: 'إلغاء الكتم',
    favoriteAdd: 'إضافة إلى المفضلة',
    favoriteRemove: 'إزالة من المفضلة',
    nowPlaying: 'قيد التشغيل الآن',
    upNext: 'التالي في القائمة',
    playNext: 'تشغيل تالياً',
    addToQueue: 'إضافة إلى قائمة الانتظار',
    addToPlaylist: 'إضافة إلى قائمة تشغيل',
    removeFromQueue: 'إزالة من قائمة الانتظار',
    removeFromPlaylist: 'إزالة من القائمة',
    deleteTrack: 'حذف المقطع',
    trackInfo: 'معلومات الملف',

    // Sound / DSP / Equalizer
    equalizer: 'معادل الصوت',
    eqEnabled: 'تفعيل المعادل',
    eqPreset: 'النمط الصوتي',
    eqPresetCustom: 'مخصص',
    eqPresetFlat: 'مسطح',
    eqPresetPop: 'بوب',
    eqPresetRock: 'روك',
    eqPresetJazz: 'جاز',
    eqPresetClassical: 'كلاسيكي',
    eqPresetBassBoost: 'تعزيز البيس',
    eqPresetVocal: 'صوت غنائي',
    eqPresetOriental: 'شرقي / عود',
    eqPresetElectronic: 'إلكتروني',
    eqPresetHipHop: 'هيب هوب',
    volumeBooster: 'معزز مستوى الصوت',
    volumeBoosterRange: '100% - 300%',
    volumeBoosterWarning: 'قد يؤدي رفع الصوت فوق 200% إلى تشويش الصوت أو إجهاد السماعات.',
    bassBoost: 'تعزيز الجهير',
    reverb3d: 'صدى ثلاثي الأبعاد',
    reverbSmallRoom: 'غرفة صغيرة',
    reverbHall: 'قاعة حفلات',
    reverbStudio: 'استوديو',
    reverbCathedral: 'صدى واسع',
    soundEffects: 'المؤثرات الصوتية',
    preamp: 'التضخيم المسبق',
    reset: 'إعادة ضبط',

    // Tools & Modals
    importFiles: 'إضافة ملفات',
    importFolder: 'إضافة مجلد',
    editTagAndCover: 'تعديل البيانات والغلاف',
    ringtoneCutter: 'صانع نغمة الرنين',
    sleepTimer: 'مؤقت النوم',
    themesAndColors: 'السمات والألوان',
    adaptiveColors: 'ألوان متكيفة من الغلاف',
    themeMode: 'مظهر التطبيق',
    themeSystem: 'النظام',
    themeDark: 'داكن',
    themeLight: 'فاتح',
    accentColor: 'اللون الأساسي',
    customBackground: 'خلفية مخصصة',
    removeBackground: 'إزالة الخلفية',
    backgroundBlur: 'تمويه الخلفية',
    lyricsEditor: 'تعديل الكلمات المتزامنة',
    newPlaylist: 'قائمة تشغيل جديدة',

    // Tag & Cover Editor Modal
    tagTitle: 'عنوان الأغنية',
    tagArtist: 'اسم الفنان',
    tagAlbum: 'الألبوم',
    tagGenre: 'النوع الموسيقي',
    tagYear: 'السنة',
    tagChangeCover: 'تغيير صورة الغلاف',
    tagRemoveCover: 'حذف الغلاف',

    // Lyrics & Lyrics Editor
    lyricsNoLyrics: 'لا توجد كلمات متاحة لهذا المقطع',
    lyricsAddOrImport: 'استيراد ملف .lrc أو كتابة الكلمات',
    lyricsSyncOffset: 'إزاحة التزامن',
    lyricsStampTime: 'ختم الوقت الحالي',
    lyricsPlaceholder: '[00:12.50] اكتب سطر الكلمات هنا...',
    lyricsImportLrc: 'استيراد ملف LRC',
    lyricsExportLrc: 'تصدير ملف LRC',

    // Ringtone Cutter Modal
    ringtoneStart: 'البداية',
    ringtoneEnd: 'النهاية',
    ringtoneDuration: 'مدة النغمة',
    ringtonePreview: 'معاينة المقطع',
    ringtoneStopPreview: 'إيقاف المعاينة',
    ringtoneFadeIn: 'تدرج في البداية',
    ringtoneFadeOut: 'تدرج في النهاية',
    ringtoneExportWav: 'حفظ نغمة الرنين (WAV)',
    ringtoneExporting: 'جارٍ تجهيز النغمة...',
    ringtoneExported: 'تم حفظ نغمة الرنين بنجاح',

    // Sleep Timer Modal
    sleepTimerOff: 'متوقف',
    sleepTimerMinutes: '{min} دقيقة',
    sleepTimerCustom: 'مدة مخصصة (بالدقائق)',
    sleepTimerEndOfTrack: 'عند نهاية الأغنية الحالية',
    sleepTimerRemaining: 'متبقي {time}',
    sleepTimerCancel: 'إلغاء المؤقت',
    sleepTimerStart: 'بدء المؤقت',
    sleepTimerFadeHint: 'ينخفض الصوت تدريجياً خلال آخر 10 ثوانٍ قبل الإيقاف.',
    sleepTimerDone: 'انتهى مؤقت النوم وتم إيقاف التشغيل مؤقتاً.',

    // Playlist Modal
    playlistNamePlaceholder: 'أدخل اسم قائمة التشغيل...',
    playlistCreate: 'إنشاء القائمة',
    playlistRename: 'إعادة التسمية',
    playlistDelete: 'حذف القائمة',
    playlistDragHint: 'اسحب المقاطع لإعادة ترتيبها',

    // Wi-Fi Transfer Modal
    wifiTransferTitle: 'نقل الملفات عبر Wi-Fi',
    wifiTransferDesc: 'افتح هذا الرابط من هاتفك أو جهازك الآخر على نفس الشبكة لرفع الأغاني والفيديوهات مباشرة.',
    wifiCopyUrl: 'نسخ الرابط',
    wifiCopied: 'تم نسخ الرابط',
    wifiDropFiles: 'اسحب الملفات هنا أو اضغط لاختيارها',
    wifiConnected: 'جاهز لاستقبال الملفات',

    // Actions & Feedback Toasts
    save: 'حفظ',
    cancel: 'إلغاء',
    close: 'إغلاق',
    confirm: 'تأكيد',
    delete: 'حذف',
    done: 'تم',
    apply: 'تطبيق',
    toastImported: 'تمت إضافة {count} ملفات بنجاح',
    toastLyricsMatched: 'تم ربط كلمات متزامنة لـ {count} مقاطع',
    toastSaved: 'تم الحفظ بنجاح',
    toastDeleted: 'تم الحذف',
    toastAddedToQueue: 'تمت الإضافة إلى قائمة الانتظار',
    toastAddedToPlaylist: 'تمت الإضافة إلى "{name}"',
    toastPipUnsupported: 'متصفحك لا يدعم وضع النافذة العائمة لهذا المقطع',
    toastError: 'حدث خطأ غير متوقع',
  },

  en: {
    // Brand & Status
    appName: 'MS Studio AI',
    appTagline: 'Offline Hi-Fi Music & Video Player',
    allFormatsBadge: 'MP3 · FLAC · WAV · M4A · OPUS · MP4 · WEBM',
    offlineReady: 'Offline Ready',
    languageName: 'English',
    switchLanguage: 'العربية',

    // Navigation
    navSongs: 'Songs',
    navVideos: 'Videos / MV',
    navPlaylists: 'Playlists',
    navFolders: 'Folders',
    navFavorites: 'Favorites',
    navQueue: 'Queue',
    navWifiTransfer: 'Wi-Fi Transfer',

    // Library & Search
    searchPlaceholder: 'Search songs, artists, albums...',
    shuffleAll: 'Shuffle All',
    playAll: 'Play All',
    tracksCount: '{count} tracks',
    songsCount: '{count} songs',
    videosCount: '{count} videos',
    foldersCount: '{count} folders',
    playlistsCount: '{count} playlists',
    sortBy: 'Sort by',
    sortTitle: 'Title',
    sortArtist: 'Artist',
    sortDateAdded: 'Date Added',
    sortDuration: 'Duration',
    unknownArtist: 'Unknown Artist',
    unknownAlbum: 'Unknown Album',
    localFiles: 'Local Files',
    emptyLibraryTitle: 'Your library is empty',
    emptyLibraryDesc: 'Import audio files, videos, or a folder to enjoy seamless offline playback.',
    emptyFavorites: 'No favorite tracks yet',
    emptyQueue: 'Playback queue is empty',
    emptyPlaylists: 'No playlists created yet',
    emptySearch: 'No tracks match your search',
    clearQueue: 'Clear Queue',

    // Player Controls
    play: 'Play',
    pause: 'Pause',
    playPause: 'Play / Pause',
    next: 'Next',
    previous: 'Previous',
    shuffle: 'Shuffle',
    shuffleOn: 'Shuffle On',
    shuffleOff: 'Shuffle Off',
    repeat: 'Repeat',
    repeatOff: 'Repeat Off',
    repeatAll: 'Repeat All',
    repeatOne: 'Repeat One',
    speed: 'Playback Speed',
    crossfade: 'Crossfade',
    crossfadeSeconds: '{sec}s',
    crossfadeOff: 'Off',
    abLoop: 'A-B Loop',
    abLoopSetA: 'Set Point A',
    abLoopSetB: 'Set Point B',
    abLoopActive: 'A-B Loop Active',
    abLoopClear: 'Clear A-B Loop',
    vinylMode: 'Vinyl Mode',
    landscapeMode: 'Landscape Mode',
    lyrics: 'Lyrics',
    floatingLyrics: 'Floating Lyrics',
    visualizer: 'Visualizer',
    mvMode: 'MV Mode',
    audioOnlyMode: 'Play Audio Only',
    pipMode: 'Picture-in-Picture (PiP)',
    fullscreen: 'Fullscreen',
    volume: 'Volume',
    mute: 'Mute',
    unmute: 'Unmute',
    favoriteAdd: 'Add to Favorites',
    favoriteRemove: 'Remove from Favorites',
    nowPlaying: 'Now Playing',
    upNext: 'Up Next',
    playNext: 'Play Next',
    addToQueue: 'Add to Queue',
    addToPlaylist: 'Add to Playlist',
    removeFromQueue: 'Remove from Queue',
    removeFromPlaylist: 'Remove from Playlist',
    deleteTrack: 'Delete Track',
    trackInfo: 'Track Info',

    // Sound / DSP / Equalizer
    equalizer: 'Equalizer',
    eqEnabled: 'Enable Equalizer',
    eqPreset: 'Preset',
    eqPresetCustom: 'Custom',
    eqPresetFlat: 'Flat',
    eqPresetPop: 'Pop',
    eqPresetRock: 'Rock',
    eqPresetJazz: 'Jazz',
    eqPresetClassical: 'Classical',
    eqPresetBassBoost: 'Bass Boost',
    eqPresetVocal: 'Vocal',
    eqPresetOriental: 'Oriental / Oud',
    eqPresetElectronic: 'Electronic',
    eqPresetHipHop: 'Hip Hop',
    volumeBooster: 'Volume Booster',
    volumeBoosterRange: '100% - 300%',
    volumeBoosterWarning: 'Boosting above 200% may cause distortion or strain your speakers.',
    bassBoost: 'Bass Boost',
    reverb3d: '3D Reverb',
    reverbSmallRoom: 'Small Room',
    reverbHall: 'Concert Hall',
    reverbStudio: 'Studio',
    reverbCathedral: 'Cathedral',
    soundEffects: 'Sound Effects',
    preamp: 'Preamp',
    reset: 'Reset',

    // Tools & Modals
    importFiles: 'Import Files',
    importFolder: 'Import Folder',
    editTagAndCover: 'Edit Tag & Cover',
    ringtoneCutter: 'Ringtone Cutter',
    sleepTimer: 'Sleep Timer',
    themesAndColors: 'Themes & Colors',
    adaptiveColors: 'Adaptive Cover Colors',
    themeMode: 'Appearance',
    themeSystem: 'System',
    themeDark: 'Dark',
    themeLight: 'Light',
    accentColor: 'Accent Color',
    customBackground: 'Custom Background',
    removeBackground: 'Remove Background',
    backgroundBlur: 'Background Blur',
    lyricsEditor: 'Synced Lyrics Editor',
    newPlaylist: 'New Playlist',

    // Tag & Cover Editor Modal
    tagTitle: 'Track Title',
    tagArtist: 'Artist',
    tagAlbum: 'Album',
    tagGenre: 'Genre',
    tagYear: 'Year',
    tagChangeCover: 'Change Cover Art',
    tagRemoveCover: 'Remove Cover',

    // Lyrics & Lyrics Editor
    lyricsNoLyrics: 'No lyrics available for this track',
    lyricsAddOrImport: 'Import an .lrc file or write synced lyrics',
    lyricsSyncOffset: 'Sync Offset',
    lyricsStampTime: 'Stamp Current Time',
    lyricsPlaceholder: '[00:12.50] Type lyric line here...',
    lyricsImportLrc: 'Import LRC File',
    lyricsExportLrc: 'Export LRC File',

    // Ringtone Cutter Modal
    ringtoneStart: 'Start',
    ringtoneEnd: 'End',
    ringtoneDuration: 'Clip Length',
    ringtonePreview: 'Preview Clip',
    ringtoneStopPreview: 'Stop Preview',
    ringtoneFadeIn: 'Fade In',
    ringtoneFadeOut: 'Fade Out',
    ringtoneExportWav: 'Export Ringtone (WAV)',
    ringtoneExporting: 'Rendering ringtone...',
    ringtoneExported: 'Ringtone exported successfully',

    // Sleep Timer Modal
    sleepTimerOff: 'Off',
    sleepTimerMinutes: '{min} min',
    sleepTimerCustom: 'Custom minutes',
    sleepTimerEndOfTrack: 'End of current track',
    sleepTimerRemaining: '{time} left',
    sleepTimerCancel: 'Cancel Timer',
    sleepTimerStart: 'Start Timer',
    sleepTimerFadeHint: 'Volume gently fades out during the final 10 seconds before pausing.',
    sleepTimerDone: 'Sleep timer finished — playback paused.',

    // Playlist Modal
    playlistNamePlaceholder: 'Enter playlist name...',
    playlistCreate: 'Create Playlist',
    playlistRename: 'Rename',
    playlistDelete: 'Delete Playlist',
    playlistDragHint: 'Drag tracks to reorder',

    // Wi-Fi Transfer Modal
    wifiTransferTitle: 'Wi-Fi File Transfer',
    wifiTransferDesc: 'Open this URL on your phone or another device on the same network to upload music & videos directly.',
    wifiCopyUrl: 'Copy URL',
    wifiCopied: 'URL Copied',
    wifiDropFiles: 'Drop files here or click to browse',
    wifiConnected: 'Ready to receive files',

    // Actions & Feedback Toasts
    save: 'Save',
    cancel: 'Cancel',
    close: 'Close',
    confirm: 'Confirm',
    delete: 'Delete',
    done: 'Done',
    apply: 'Apply',
    toastImported: 'Imported {count} media file(s)',
    toastLyricsMatched: 'Matched synced lyrics for {count} track(s)',
    toastSaved: 'Saved successfully',
    toastDeleted: 'Deleted',
    toastAddedToQueue: 'Added to queue',
    toastAddedToPlaylist: 'Added to "{name}"',
    toastPipUnsupported: 'Picture-in-Picture is not supported for this track',
    toastError: 'Something went wrong',
  },
};

export class I18n {
  /**
   * @param {'ar' | 'en'} [defaultLang='ar']
   */
  constructor(defaultLang = 'ar') {
    this._listeners = new Set();
    const fallback = TRANSLATIONS[defaultLang] ? defaultLang : 'ar';

    let saved = null;
    try {
      if (typeof localStorage !== 'undefined') {
        saved = localStorage.getItem(STORAGE_KEY);
      }
    } catch {
      // Ignore storage access errors (private browsing / sandbox)
    }

    this._lang = saved && TRANSLATIONS[saved] ? saved : fallback;
  }

  /**
   * Switches active language, updates HTML `lang`/`dir`, persists to localStorage,
   * and updates all `[data-i18n]`, `[data-i18n-placeholder]`, and `[data-i18n-aria]` elements.
   *
   * @param {'ar' | 'en'} lang
   * @returns {'ar' | 'en'}
   */
  setLang(lang) {
    const normalized = TRANSLATIONS[lang] ? lang : 'ar';
    this._lang = normalized;

    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, normalized);
      }
    } catch {
      // Ignore storage errors
    }

    if (typeof document !== 'undefined') {
      const dir = normalized === 'ar' ? 'rtl' : 'ltr';
      document.documentElement.lang = normalized;
      document.documentElement.dir = dir;
      this.applyTranslations(document);

      if (typeof CustomEvent !== 'undefined') {
        document.dispatchEvent(
          new CustomEvent('larkpulse:langchange', {
            detail: { lang: normalized, dir },
          })
        );
      }
    }

    for (const listener of this._listeners) {
      try {
        listener(normalized);
      } catch {
        // Ignore listener errors
      }
    }

    return normalized;
  }

  /**
   * Translates a key with optional variable interpolation (`{varName}`).
   *
   * @param {string} key
   * @param {Record<string, string | number>} [vars={}]
   * @returns {string}
   */
  t(key, vars = {}) {
    const dict = TRANSLATIONS[this._lang] || TRANSLATIONS.ar;
    let template =
      Object.prototype.hasOwnProperty.call(dict, key)
        ? dict[key]
        : Object.prototype.hasOwnProperty.call(TRANSLATIONS.en, key)
          ? TRANSLATIONS.en[key]
          : Object.prototype.hasOwnProperty.call(TRANSLATIONS.ar, key)
            ? TRANSLATIONS.ar[key]
            : key;

    if (vars && typeof vars === 'object') {
      template = String(template).replace(/\{\{?(\w+)\}?\}/g, (match, name) => {
        return Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match;
      });
    }

    return template;
  }

  /**
   * Returns the active language code ('ar' or 'en').
   * @returns {'ar' | 'en'}
   */
  getLang() {
    return this._lang;
  }

  /**
   * Toggles between Arabic ('ar') and English ('en').
   * @returns {'ar' | 'en'}
   */
  toggleLang() {
    return this.setLang(this._lang === 'ar' ? 'en' : 'ar');
  }

  /**
   * Applies translations to all marked elements within a DOM root.
   * Supports `data-i18n`, `data-i18n-placeholder`, `data-i18n-aria`, and `data-i18n-title`.
   *
   * @param {Document | Element} [root=document]
   */
  applyTranslations(root = typeof document !== 'undefined' ? document : null) {
    if (!root || typeof root.querySelectorAll !== 'function') return;

    root.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n');
      if (key) {
        el.textContent = this.t(key);
      }
    });

    root.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
      const key = el.getAttribute('data-i18n-placeholder');
      if (key) {
        const value = this.t(key);
        el.setAttribute('placeholder', value);
        if ('placeholder' in el) {
          el.placeholder = value;
        }
      }
    });

    root.querySelectorAll('[data-i18n-aria]').forEach((el) => {
      const key = el.getAttribute('data-i18n-aria');
      if (key) {
        el.setAttribute('aria-label', this.t(key));
      }
    });

    root.querySelectorAll('[data-i18n-title]').forEach((el) => {
      const key = el.getAttribute('data-i18n-title');
      if (key) {
        el.setAttribute('title', this.t(key));
      }
    });
  }

  /**
   * Subscribes to language changes. Returns an unsubscribe function.
   * @param {(lang: 'ar' | 'en') => void} callback
   * @returns {() => void}
   */
  onChange(callback) {
    if (typeof callback !== 'function') return () => {};
    this._listeners.add(callback);
    return () => this._listeners.delete(callback);
  }
}

export default I18n;
