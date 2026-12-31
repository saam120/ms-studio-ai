/**
 * LarkPulse — Main Application Controller
 * Integrates AudioEngine (10-band EQ, 300% booster, 3D reverb, crossfade, A-B loop),
 * DemoTracks synthesizer, RingtoneCutter, 4-mode AudioVisualizer, Synced LyricsRenderer,
 * Adaptive ThemeManager, MediaDB (IndexedDB), SleepTimer, Bilingual I18n, and Wi-Fi Transfer Hub.
 */

import { AudioEngine, EQ_FREQUENCIES, EQ_PRESETS } from './audioEngine.js';
import { LarkPulseAI } from './aiEngine.js';
import { MediaConverter, AUDIO_OUTPUT_FORMATS, VIDEO_OUTPUT_FORMATS } from './mediaConverter.js';
import { getDemoTrackCatalog, synthesizeTrackWavUrl } from './demoTracks.js';
import { RingtoneCutter } from './ringtoneCutter.js';
import { AudioVisualizer } from './visualizer.js';
import { LyricsRenderer, parseLRC, serializeLRC } from './lyricsEngine.js';
import { ThemeManager, extractDominantColors } from './adaptiveTheme.js';
import { MediaDB } from './mediaDB.js';
import { SleepTimer } from './sleepTimer.js';
import { I18n } from './i18n.js';

const SPEED_STEPS = [0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0];
const CROSSFADE_STEPS = [0, 3, 6, 10];
const BOOST_STEPS = [100, 150, 200, 300];
const EQ_PRESET_I18N = {
  flat: 'eqPresetFlat',
  pop: 'eqPresetPop',
  rock: 'eqPresetRock',
  jazz: 'eqPresetJazz',
  classical: 'eqPresetClassical',
  bass: 'eqPresetBassBoost',
  vocal: 'eqPresetVocal',
  arabic: 'eqPresetOriental',
  electronic: 'eqPresetElectronic',
  hiphop: 'eqPresetHipHop',
};

const $ = (id) => document.getElementById(id);

function formatTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

class LarkPulseApp {
  constructor() {
    this.i18n = new I18n('ar');
    this.db = new MediaDB();
    this.theme = new ThemeManager();
    this.cutter = new RingtoneCutter();
    this.ai = new LarkPulseAI();
    this.converter = new MediaConverter();
    this.currentDna = null;
    this.aiMasterProfile = 'auto';
    this.convState = {
      trackId: null,
      customFile: null,
      category: 'audio',
      format: 'mp3',
      lastResult: null,
    };

    this.audioEl = $('audioElement');
    this.videoEl = $('videoElement');
    this.engine = new AudioEngine({ audioEl: this.audioEl, videoEl: this.videoEl });

    this.visualizer = new AudioVisualizer($('visualizerCanvas'), this.engine);
    this.mvVisualizer = new AudioVisualizer($('mvCanvas'), this.engine);
    this.mvVisualizer.setMode('flow');

    this.lyricsRenderer = new LyricsRenderer($('lyricsContainer'), {
      onSeek: (time) => this.engine.seek(time),
    });
    this.vinylLyricsRenderer = new LyricsRenderer($('vinylLyricsContainer'), {
      onSeek: (time) => this.engine.seek(time),
    });

    this.sleepTimer = new SleepTimer({
      onTick: (remainingSec, mode) => this.handleSleepTick(remainingSec, mode),
      onFadeVolume: (factor) => this.engine.setVolume(this.state.volume * factor),
      onFinish: () => {
        this.engine.pause();
        this.engine.setVolume(this.state.volume);
        this.showToast(this.i18n.t('sleepTimerDone'), 'info');
        this.handleSleepTick(0, null);
      },
    });

    this.state = {
      tracks: [],
      playlists: [],
      queue: [],
      currentTrackId: null,
      activeTab: 'songs',
      activeFolder: null,
      activePlaylistId: null,
      formatFilter: 'all',
      searchQuery: '',
      sortBy: 'addedAt',
      shuffle: false,
      repeatMode: 'all', // 'off' | 'all' | 'one'
      speedIndex: 2,
      crossfadeIndex: 0,
      volume: 0.85,
      muted: false,
      boostPercent: 100,
      eqPreset: 'flat',
      bassBoost: 0,
      reverb: 0,
      stage: 'cover',
      vizMode: 'harmony',
      editingTrackId: null,
      editingCoverDataUrl: null,
      playlistModalTrackId: null,
      cutterBuffer: null,
      cutterPeaks: null,
      cutterDuration: 0,
      cutterPreviewCtrl: null,
      abPendingA: null,
      draggedTrackId: null,
    };
  }

  async init() {
    this.theme.init();
    this.syncThemeControlsUI();
    this.i18n.setLang(this.i18n.getLang());

    await this.db.open();
    await this.loadPersistedState();
    this.setupDialogs();
    this.buildEqualizerUI();
    this.bindEvents();
    this.initAiStudio();
    this.initFormatConverter();
    this.initAndroidBridge();
    this.bindEngineEvents();
    this.registerServiceWorker();

    // Load initial track cleanly without auto-playing until interaction
    if (this.state.tracks.length > 0) {
      const savedId = await this.db.getSetting('lastPlayedId', null);
      const initial = this.state.tracks.find((t) => t.id === savedId) || this.state.tracks[0];
      await this.selectTrack(initial.id, { autoPlay: false });
    }

    this.renderLibrary();
    this.updateDynamicLabels();
  }

  async loadPersistedState() {
    const savedTracks = await this.db.getAllTracks();
    const demoCatalog = getDemoTrackCatalog();
    const savedMap = new Map(savedTracks.map((t) => [t.id, t]));

    // Merge demo catalog (preserving user edits/favorites on demo tracks) + user imported tracks
    const merged = [];
    for (const demo of demoCatalog) {
      const override = savedMap.get(demo.id);
      if (override) {
        merged.push({ ...demo, ...override, isDemo: true });
        savedMap.delete(demo.id);
      } else {
        merged.push({ ...demo });
      }
    }
    for (const userTrack of savedMap.values()) {
      merged.push(userTrack);
    }

    this.state.tracks = merged;
    this.state.playlists = await this.db.getAllPlaylists();

    // Create a default starter playlist if none exists
    if (this.state.playlists.length === 0 && merged.length >= 3) {
      const starter = {
        id: 'pl-starter-vibes',
        name: this.i18n.getLang() === 'ar' ? 'مختارات MS Studio AI ✨' : 'MS Studio AI Essentials ✨',
        trackIds: merged.slice(0, 4).map((t) => t.id),
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      await this.db.savePlaylist(starter);
      this.state.playlists = [starter];
    }

    this.state.queue = merged.map((t) => t.id);

    // Restore audio preferences
    const savedVol = await this.db.getSetting('volume', 1.0);
    const savedBoost = await this.db.getSetting('boostPercent', 100);
    const savedPreset = await this.db.getSetting('eqPreset', 'flat');
    const savedBands = await this.db.getSetting('eqBands', null);
    const savedBass = await this.db.getSetting('bassBoost', 0);
    const savedReverb = await this.db.getSetting('reverb', 0);

    this.state.volume = Number.isFinite(savedVol) ? (savedVol === 0.85 ? 1.0 : savedVol) : 1.0;
    this.state.boostPercent = BOOST_STEPS.includes(savedBoost) ? savedBoost : 100;
    this.state.eqPreset = savedPreset || 'flat';
    this.state.bassBoost = Number(savedBass) || 0;
    this.state.reverb = Number(savedReverb) || 0;

    $('volumeSlider').value = String(Math.round(this.state.volume * 100));
    this.engine.setVolume(this.state.volume);
    this.setBoost(this.state.boostPercent, false);

    if (Array.isArray(savedBands) && savedBands.length === 10) {
      savedBands.forEach((db, i) => this.engine.setEqBand(i, db));
    } else if (EQ_PRESETS[this.state.eqPreset]) {
      this.engine.applyEqPreset(this.state.eqPreset);
    }
    this.engine.setBassBoost(this.state.bassBoost);
    this.engine.setReverb(this.state.reverb);
  }

  setupDialogs() {
    const dialogs = document.querySelectorAll('dialog.lp-dialog');
    const supportsClosedBy = 'closedBy' in HTMLDialogElement.prototype;

    dialogs.forEach((dialog) => {
      // Mandatory Safari / non-closedby light-dismiss fallback (Modern Web Guidance)
      if (!supportsClosedBy) {
        dialog.addEventListener('click', (event) => {
          if (event.target !== dialog) return;
          const rect = dialog.getBoundingClientRect();
          const inside =
            rect.top <= event.clientY &&
            event.clientY <= rect.top + rect.height &&
            rect.left <= event.clientX &&
            event.clientX <= rect.left + rect.width;
          if (!inside) dialog.close();
        });
      }

      dialog.querySelectorAll('[data-close-dialog]').forEach((btn) => {
        btn.addEventListener('click', () => dialog.close());
      });
    });

    $('ringtoneDialog').addEventListener('close', () => {
      if (this.state.cutterPreviewCtrl) {
        this.state.cutterPreviewCtrl.stop();
        this.state.cutterPreviewCtrl = null;
      }
    });
  }

  buildEqualizerUI() {
    const presetsEl = $('eqPresetsContainer');
    presetsEl.innerHTML = Object.keys(EQ_PRESETS)
      .map((key) => {
        const i18nKey = EQ_PRESET_I18N[key] || key;
        const active = this.state.eqPreset === key ? 'active' : '';
        return `<button type="button" class="preset-chip ${active}" data-eq-preset="${key}" data-i18n="${i18nKey}">${escapeHtml(this.i18n.t(i18nKey))}</button>`;
      })
      .join('');

    const bandsEl = $('eqBandsGrid');
    const currentBands = this.engine.getEqBands();
    bandsEl.innerHTML = EQ_FREQUENCIES.map((freq, idx) => {
      const label = freq >= 1000 ? `${freq / 1000}k` : `${freq}`;
      const val = Math.round(currentBands[idx] || 0);
      return `
        <div class="eq-band">
          <span class="eq-db-value" id="eqDb${idx}">${val > 0 ? '+' : ''}${val}dB</span>
          <div class="eq-slider-track">
            <input class="eq-slider" type="range" min="-12" max="12" step="0.5" value="${val}" data-eq-band="${idx}" aria-label="${label} Hz" />
          </div>
          <span class="eq-freq-label">${label}</span>
        </div>
      `;
    }).join('');

    $('bassBoostSlider').value = String(this.state.bassBoost);
    $('bassBoostValue').textContent = `${this.state.bassBoost}%`;
    $('reverbSlider').value = String(this.state.reverb);
    $('reverbValue').textContent = `${this.state.reverb}%`;
  }

  bindEvents() {
    // Navigation tabs (sidebar, mobile tabs, bottom nav)
    document.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.switchTab(btn.dataset.tab);
      });
    });

    // Search
    $('searchInput').addEventListener('input', (e) => {
      this.state.searchQuery = e.target.value.trim();
      $('searchClearBtn').hidden = !this.state.searchQuery;
      this.renderLibrary();
    });
    $('searchClearBtn').addEventListener('click', () => {
      $('searchInput').value = '';
      this.state.searchQuery = '';
      $('searchClearBtn').hidden = true;
      this.renderLibrary();
    });

    // Format filters & sort
    $('formatFilterPills').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-filter]');
      if (!btn) return;
      this.state.formatFilter = btn.dataset.filter;
      $('formatFilterPills').querySelectorAll('.pill-btn').forEach((b) => b.classList.toggle('active', b === btn));
      this.renderLibrary();
    });

    $('sortSelect').addEventListener('change', (e) => {
      this.state.sortBy = e.target.value;
      this.renderLibrary();
    });

    // Library toolbar actions
    $('shuffleAllBtn').addEventListener('click', () => this.shuffleAllAndPlay());
    $('playAllBtn').addEventListener('click', () => this.playCurrentView());
    $('newPlaylistBtn').addEventListener('click', () => this.openPlaylistModal(null));
    $('backSubViewBtn').addEventListener('click', () => {
      this.state.activeFolder = null;
      this.state.activePlaylistId = null;
      this.renderLibrary();
    });
    $('clearQueueBtn').addEventListener('click', () => {
      this.state.queue = this.state.currentTrackId ? [this.state.currentTrackId] : [];
      this.renderLibrary();
      this.updateCounts();
    });

    // Import files / folders
    const openFilePicker = () => $('fileImportInput').click();
    const openFolderPicker = () => $('folderImportInput').click();
    $('headerImportBtn').addEventListener('click', openFilePicker);
    $('sidebarImportFilesBtn').addEventListener('click', openFilePicker);
    $('sidebarImportFolderBtn').addEventListener('click', openFolderPicker);

    $('fileImportInput').addEventListener('change', (e) => {
      if (e.target.files?.length) this.handleImportFiles(e.target.files);
      e.target.value = '';
    });
    $('folderImportInput').addEventListener('change', (e) => {
      if (e.target.files?.length) this.handleImportFiles(e.target.files);
      e.target.value = '';
    });

    // Global drag & drop files
    let dragCounter = 0;
    const dropOverlay = $('globalDropOverlay');
    window.addEventListener('dragenter', (e) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        dragCounter++;
        dropOverlay.hidden = false;
        dropOverlay.style.display = 'flex';
      }
    });
    window.addEventListener('dragover', (e) => {
      if (e.dataTransfer?.types?.includes('Files')) e.preventDefault();
    });
    window.addEventListener('dragleave', () => {
      dragCounter = Math.max(0, dragCounter - 1);
      if (dragCounter === 0) {
        dropOverlay.hidden = true;
        dropOverlay.style.display = 'none';
      }
    });
    window.addEventListener('drop', (e) => {
      if (e.dataTransfer?.files?.length) {
        e.preventDefault();
        dragCounter = 0;
        dropOverlay.hidden = true;
        dropOverlay.style.display = 'none';
        this.handleImportFiles(e.dataTransfer.files);
      }
    });

    // Language switch
    $('langToggleBtn').addEventListener('click', () => {
      this.i18n.toggleLang();
      this.renderLibrary();
      this.updateDynamicLabels();
    });

    // Studio stage switcher
    document.querySelectorAll('.studio-tab').forEach((btn) => {
      btn.addEventListener('click', () => this.switchStage(btn.dataset.stage));
    });

    // Visualizer modes
    $('vizModeButtons').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-viz]');
      if (!btn) return;
      this.state.vizMode = btn.dataset.viz;
      this.visualizer.setMode(this.state.vizMode);
      $('vizModeButtons').querySelectorAll('.viz-mode-pill').forEach((b) => b.classList.toggle('active', b === btn));
    });

    // Mobile Now Playing expand/collapse
    const openMobilePlayer = () => $('nowPlayingPanel').classList.add('is-open', 'mobile-open');
    const closeMobilePlayer = () => $('nowPlayingPanel').classList.remove('is-open', 'mobile-open');
    $('miniOpenArea').addEventListener('click', openMobilePlayer);
    $('mobileOpenPlayerBtn').addEventListener('click', openMobilePlayer);
    $('studioCollapseBtn').addEventListener('click', closeMobilePlayer);

    // Transport controls
    $('playPauseBtn').addEventListener('click', () => this.togglePlay());
    $('miniPlayBtn').addEventListener('click', () => this.togglePlay());
    $('vinylPlayBtn').addEventListener('click', () => this.togglePlay());

    $('nextBtn').addEventListener('click', () => this.playNext());
    $('miniNextBtn').addEventListener('click', () => this.playNext());
    $('vinylNextBtn').addEventListener('click', () => this.playNext());

    $('prevBtn').addEventListener('click', () => this.playPrev());
    $('miniPrevBtn').addEventListener('click', () => this.playPrev());
    $('vinylPrevBtn').addEventListener('click', () => this.playPrev());

    $('shuffleBtn').addEventListener('click', () => {
      this.state.shuffle = !this.state.shuffle;
      $('shuffleBtn').classList.toggle('active', this.state.shuffle);
      this.showToast(this.i18n.t(this.state.shuffle ? 'shuffleOn' : 'shuffleOff'), 'info');
    });

    $('repeatBtn').addEventListener('click', () => {
      const order = ['off', 'all', 'one'];
      this.state.repeatMode = order[(order.indexOf(this.state.repeatMode) + 1) % order.length];
      $('repeatBtn').classList.toggle('active', this.state.repeatMode !== 'off');
      $('repeatBtn').textContent = this.state.repeatMode === 'one' ? '🔂' : '🔁';
      const key = this.state.repeatMode === 'one' ? 'repeatOne' : this.state.repeatMode === 'all' ? 'repeatAll' : 'repeatOff';
      this.showToast(this.i18n.t(key), 'info');
    });

    // Seek bar
    $('seekSlider').addEventListener('input', (e) => {
      const dur = this.engine.getDuration() || this.getCurrentTrack()?.duration || 0;
      const target = (Number(e.target.value) / 100) * dur;
      this.engine.seek(target);
      $('currentTimeLabel').textContent = formatTime(target);
    });

    // Speed, Crossfade, A-B Loop
    $('speedBtn').addEventListener('click', () => {
      this.state.speedIndex = (this.state.speedIndex + 1) % SPEED_STEPS.length;
      const rate = SPEED_STEPS[this.state.speedIndex];
      this.engine.setPlaybackRate(rate);
      $('speedBtn').textContent = `${rate}x`;
      $('speedBtn').classList.toggle('active', rate !== 1.0);
    });

    $('crossfadeBtn').addEventListener('click', () => {
      this.state.crossfadeIndex = (this.state.crossfadeIndex + 1) % CROSSFADE_STEPS.length;
      const sec = CROSSFADE_STEPS[this.state.crossfadeIndex];
      this.engine.setCrossfade(sec);
      $('crossfadeLabel').textContent = `${sec}s`;
      $('crossfadeBtn').classList.toggle('active', sec > 0);
    });

    $('abLoopBtn').addEventListener('click', () => this.cycleABLoop());

    // Volume & 300% Booster
    $('volumeSlider').addEventListener('input', (e) => {
      this.state.volume = Number(e.target.value) / 100;
      this.state.muted = this.state.volume === 0;
      this.engine.setVolume(this.state.volume);
      $('muteBtn').textContent = this.state.muted ? '🔇' : this.state.volume < 0.45 ? '🔉' : '🔊';
      this.db.setSetting('volume', this.state.volume);
    });

    $('muteBtn').addEventListener('click', () => {
      this.state.muted = !this.state.muted;
      this.engine.setVolume(this.state.muted ? 0 : this.state.volume);
      $('muteBtn').textContent = this.state.muted ? '🔇' : '🔊';
    });

    $('boostCycleBtn').addEventListener('click', () => {
      const next = BOOST_STEPS[(BOOST_STEPS.indexOf(this.state.boostPercent) + 1) % BOOST_STEPS.length];
      this.setBoost(next, true);
    });

    // Favorite & Tag edit on Now Playing
    $('nowFavBtn').addEventListener('click', () => {
      if (this.state.currentTrackId) this.toggleFavorite(this.state.currentTrackId);
    });
    $('nowEditTagBtn').addEventListener('click', () => {
      if (this.state.currentTrackId) this.openTagEditor(this.state.currentTrackId);
    });

    // Vinyl Fullscreen
    $('openVinylBtn').addEventListener('click', () => this.toggleVinylFullscreen(true));
    $('closeVinylBtn').addEventListener('click', () => this.toggleVinylFullscreen(false));

    // MV PiP & Fullscreen
    $('pipBtn').addEventListener('click', () => this.activatePiP());
    $('mvFullscreenBtn').addEventListener('click', () => {
      const target = this.getCurrentTrack()?.isVideo ? this.videoEl : $('stageVideo');
      if (target?.requestFullscreen) target.requestFullscreen().catch(() => {});
    });

    // Modal triggers
    const openEq = () => $('eqDialog').showModal();
    $('headerEqBtn').addEventListener('click', openEq);
    $('sidebarEqBtn').addEventListener('click', openEq);
    $('openEqQuickBtn').addEventListener('click', openEq);

    const openTheme = () => {
      this.syncThemeControlsUI();
      $('themeDialog').showModal();
    };
    $('headerThemeBtn').addEventListener('click', openTheme);
    $('sidebarThemeBtn').addEventListener('click', openTheme);

    const openSleep = () => $('sleepDialog').showModal();
    $('headerSleepBtn').addEventListener('click', openSleep);
    $('sidebarSleepBtn').addEventListener('click', openSleep);
    $('openSleepQuickBtn').addEventListener('click', openSleep);

    const openWifi = () => this.openWifiModal();
    $('headerWifiBtn').addEventListener('click', openWifi);
    $('sidebarWifiBtn').addEventListener('click', openWifi);

    $('openCutterQuickBtn').addEventListener('click', () => {
      if (this.state.currentTrackId) this.openRingtoneCutter(this.state.currentTrackId);
    });

    // Equalizer interactions
    $('eqPresetsContainer').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-eq-preset]');
      if (!btn) return;
      const preset = btn.dataset.eqPreset;
      this.state.eqPreset = preset;
      this.engine.applyEqPreset(preset);
      this.syncEqSlidersUI();
      this.db.setSetting('eqPreset', preset);
      this.db.setSetting('eqBands', this.engine.getEqBands());
    });

    $('eqBandsGrid').addEventListener('input', (e) => {
      const slider = e.target.closest('[data-eq-band]');
      if (!slider) return;
      const idx = Number(slider.dataset.eqBand);
      const val = Number(slider.value);
      this.engine.setEqBand(idx, val);
      $(`eqDb${idx}`).textContent = `${val > 0 ? '+' : ''}${val}dB`;
      this.state.eqPreset = 'custom';
      $('eqPresetsContainer').querySelectorAll('.preset-chip').forEach((c) => c.classList.remove('active'));
      this.db.setSetting('eqPreset', 'custom');
      this.db.setSetting('eqBands', this.engine.getEqBands());
    });

    $('bassBoostSlider').addEventListener('input', (e) => {
      this.state.bassBoost = Number(e.target.value);
      $('bassBoostValue').textContent = `${this.state.bassBoost}%`;
      this.engine.setBassBoost(this.state.bassBoost);
      this.db.setSetting('bassBoost', this.state.bassBoost);
    });

    $('reverbSlider').addEventListener('input', (e) => {
      this.state.reverb = Number(e.target.value);
      $('reverbValue').textContent = `${this.state.reverb}%`;
      this.engine.setReverb(this.state.reverb);
      this.db.setSetting('reverb', this.state.reverb);
    });

    $('boostSelector').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-boost]');
      if (!btn) return;
      this.setBoost(Number(btn.dataset.boost), true);
    });

    $('eqResetBtn').addEventListener('click', () => {
      this.state.eqPreset = 'flat';
      this.state.bassBoost = 0;
      this.state.reverb = 0;
      this.engine.applyEqPreset('flat');
      this.engine.setBassBoost(0);
      this.engine.setReverb(0);
      this.setBoost(100, true);
      this.syncEqSlidersUI();
      $('bassBoostSlider').value = '0';
      $('bassBoostValue').textContent = '0%';
      $('reverbSlider').value = '0';
      $('reverbValue').textContent = '0%';
      this.db.setSetting('eqPreset', 'flat');
      this.db.setSetting('eqBands', this.engine.getEqBands());
      this.db.setSetting('bassBoost', 0);
      this.db.setSetting('reverb', 0);
    });

    // Lyrics toolbar & editor
    $('editLyricsBtn').addEventListener('click', () => this.openLyricsEditor());
    $('importLrcBtn').addEventListener('click', () => $('lrcImportInput').click());
    $('modalImportLrcBtn').addEventListener('click', () => $('lrcImportInput').click());
    $('lrcImportInput').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const text = await file.text();
      $('lyricsTextarea').value = text;
      await this.saveCurrentTrackLyrics(text);
      e.target.value = '';
    });
    $('exportLrcBtn').addEventListener('click', () => {
      const track = this.getCurrentTrack();
      if (!this.lyricsRenderer.exportLrcFile(track?.title || 'lyrics')) {
        this.showToast(this.i18n.t('lyricsNoLyrics'), 'warning');
      }
    });
    $('stampTimeBtn').addEventListener('click', () => this.stampCurrentTimeInLyrics());
    $('nudgeMinusBtn').addEventListener('click', () => this.nudgeLyricsOffset(-0.1));
    $('nudgePlusBtn').addEventListener('click', () => this.nudgeLyricsOffset(0.1));
    $('saveLyricsBtn').addEventListener('click', async () => {
      await this.saveCurrentTrackLyrics($('lyricsTextarea').value);
      $('lyricsEditorDialog').close();
    });

    // Tag & Cover Editor
    $('tagChangeCoverBtn').addEventListener('click', () => $('coverImportInput').click());
    $('coverImportInput').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        this.state.editingCoverDataUrl = reader.result;
        $('tagCoverPreview').src = reader.result;
      };
      reader.readAsDataURL(file);
      e.target.value = '';
    });
    $('tagSaveBtn').addEventListener('click', () => this.saveTagEdits());

    // Theme Dialog
    $('schemeSegmented').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-scheme]');
      if (!btn) return;
      this.theme.setScheme(btn.dataset.scheme);
      this.syncThemeControlsUI();
    });
    $('adaptiveToggle').addEventListener('change', async (e) => {
      this.theme.setAdaptiveEnabled(e.target.checked);
      if (e.target.checked) {
        const track = this.getCurrentTrack();
        if (track?.cover) await this.applyTrackAdaptiveColors(track.cover);
      }
    });
    $('swatchGrid').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-color]');
      if (!btn) return;
      this.theme.setAdaptiveEnabled(false);
      this.theme.setManualAccent(btn.dataset.color);
      this.visualizer.setColors({ primary: btn.dataset.color, secondary: '#4deec8', accent: '#ff4f7b' });
      this.syncThemeControlsUI();
    });
    $('uploadWallpaperBtn').addEventListener('click', () => $('wallpaperImportInput').click());
    $('wallpaperImportInput').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const blur = Number($('wallpaperBlurSlider').value) || 18;
        this.theme.setCustomBackground(reader.result, blur);
        this.syncWallpaperLayer();
      };
      reader.readAsDataURL(file);
      e.target.value = '';
    });
    $('removeWallpaperBtn').addEventListener('click', () => {
      this.theme.setCustomBackground(null);
      this.syncWallpaperLayer();
    });
    $('wallpaperBlurSlider').addEventListener('input', (e) => {
      const bg = this.theme.getCustomBackground();
      if (bg?.url) {
        this.theme.setCustomBackground(bg.url, Number(e.target.value));
        this.syncWallpaperLayer();
      }
    });
    $('themeResetBtn').addEventListener('click', () => {
      this.theme.resetTheme();
      this.syncThemeControlsUI();
      this.syncWallpaperLayer();
    });

    // Sleep Timer Dialog
    $('sleepPresets').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-minutes]');
      if (!btn) return;
      const val = btn.dataset.minutes;
      if (val === 'end') {
        this.sleepTimer.startEndOfTrack();
      } else {
        this.sleepTimer.startMinutes(Number(val));
      }
      $('sleepPresets').querySelectorAll('.sleep-chip').forEach((c) => c.classList.toggle('active', c === btn));
      this.showToast(`${this.i18n.t('sleepTimer')} ✓`, 'success');
    });
    $('sleepCustomStartBtn').addEventListener('click', () => {
      const mins = Number($('sleepCustomMinutes').value);
      if (mins > 0) {
        this.sleepTimer.startMinutes(mins);
        this.showToast(`${this.i18n.t('sleepTimerMinutes', { min: mins })} ✓`, 'success');
      }
    });
    $('sleepCancelBtn').addEventListener('click', () => {
      this.sleepTimer.cancel();
      $('sleepPresets').querySelectorAll('.sleep-chip').forEach((c) => c.classList.remove('active'));
      this.handleSleepTick(0, null);
    });

    // Ringtone Cutter sliders & buttons
    const updateCutterDraw = () => this.renderCutterCanvas(null);
    $('cutterStartRange').addEventListener('input', () => {
      if (Number($('cutterStartRange').value) >= Number($('cutterEndRange').value) - 2) {
        $('cutterStartRange').value = String(Math.max(0, Number($('cutterEndRange').value) - 2));
      }
      updateCutterDraw();
    });
    $('cutterEndRange').addEventListener('input', () => {
      if (Number($('cutterEndRange').value) <= Number($('cutterStartRange').value) + 2) {
        $('cutterEndRange').value = String(Math.min(100, Number($('cutterStartRange').value) + 2));
      }
      updateCutterDraw();
    });
    $('cutterPreviewBtn').addEventListener('click', () => this.toggleCutterPreview());
    $('cutterExportBtn').addEventListener('click', () => this.exportRingtoneWav());

    // Playlist dialog create
    $('playlistCreateBtn').addEventListener('click', () => this.createPlaylistFromDialog());

    // Wi-Fi Transfer Dialog
    $('wifiCopyUrlBtn').addEventListener('click', async () => {
      const url = $('wifiTransferUrl').textContent;
      try {
        await navigator.clipboard.writeText(url);
        this.showToast(this.i18n.t('wifiCopied'), 'success');
      } catch {
        this.showToast(url, 'info');
      }
    });
    $('wifiDropzone').addEventListener('click', () => $('wifiUploadInput').click());
    $('wifiUploadInput').addEventListener('change', (e) => {
      if (e.target.files?.length) this.uploadToWifiHub(e.target.files);
      e.target.value = '';
    });
    $('wifiDropzone').addEventListener('dragover', (e) => {
      e.preventDefault();
      $('wifiDropzone').classList.add('is-dragover');
    });
    $('wifiDropzone').addEventListener('dragleave', () => $('wifiDropzone').classList.remove('is-dragover'));
    $('wifiDropzone').addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      $('wifiDropzone').classList.remove('is-dragover');
      if (e.dataTransfer?.files?.length) this.uploadToWifiHub(e.dataTransfer.files);
    });
    $('wifiRefreshBtn').addEventListener('click', () => this.refreshWifiFiles());

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target?.tagName)) return;
      if (e.code === 'Space') {
        e.preventDefault();
        this.togglePlay();
      } else if (e.code === 'ArrowRight') {
        this.engine.seek(this.engine.getCurrentTime() + 5);
      } else if (e.code === 'ArrowLeft') {
        this.engine.seek(Math.max(0, this.engine.getCurrentTime() - 5));
      } else if (e.key === 'v' || e.key === 'V') {
        this.toggleVinylFullscreen(!$('vinylFullscreen').classList.contains('is-open'));
      } else if (e.key === 'e' || e.key === 'E') {
        $('eqDialog').open ? $('eqDialog').close() : $('eqDialog').showModal();
      } else if (e.key === 'Escape' && $('vinylFullscreen').classList.contains('is-open')) {
        this.toggleVinylFullscreen(false);
      }
    });
  }

  bindEngineEvents() {
    this.engine.on('timeupdate', ({ currentTime, duration }) => {
      const dur = duration || this.getCurrentTrack()?.duration || 0;
      const pct = dur > 0 ? Math.min(100, (currentTime / dur) * 100) : 0;
      $('seekSlider').value = String(pct);
      $('miniProgress').style.width = `${pct}%`;
      $('currentTimeLabel').textContent = formatTime(currentTime);
      if (dur > 0) $('durationLabel').textContent = formatTime(dur);

      this.lyricsRenderer.updateTime(currentTime);
      this.vinylLyricsRenderer.updateTime(currentTime);
    });

    this.engine.on('loadedmetadata', ({ duration }) => {
      if (duration > 0) $('durationLabel').textContent = formatTime(duration);
    });

    this.engine.on('play', () => this.syncPlayStateUI(true));
    this.engine.on('pause', () => this.syncPlayStateUI(false));

    this.engine.on('ended', () => {
      if (this.sleepTimer.notifyTrackEnded()) return;
      if (this.state.repeatMode === 'one') {
        this.engine.seek(0);
        this.engine.play();
      } else {
        this.playNext(true);
      }
    });

    this.engine.on('error', () => {
      this.showToast(this.i18n.t('toastError'), 'error');
    });
  }

  // ==================== Playback Core ====================

  getCurrentTrack() {
    return this.state.tracks.find((t) => t.id === this.state.currentTrackId) || null;
  }

  async resolveTrackUrl(track) {
    if (!track) return null;
    if (track.isDemo) {
      return await synthesizeTrackWavUrl(track.id);
    }
    if (track.blob instanceof Blob || track.file instanceof Blob) {
      return this.db.createTrackObjectUrl(track);
    }
    if (track.url) return track.url;
    return null;
  }

  async selectTrack(trackId, { autoPlay = true } = {}) {
    const track = this.state.tracks.find((t) => t.id === trackId);
    if (!track) return;

    this.state.currentTrackId = track.id;
    this.state.abPendingA = null;
    this.engine.clearABLoop();
    this.updateABLoopUI();

    this.updateNowPlayingUI(track);
    this.renderLibrary();

    const url = await this.resolveTrackUrl(track);
    if (!url) return;

    const isVideo = Boolean(track.isVideo || track.mediaType === 'video');
    this.engine.loadSource(url, isVideo);
    this.updateVideoStageVisibility(track);

    if (isVideo && autoPlay) {
      this.switchStage('video');
    }

    this.engine.updateMediaSession(track, {
      onPlay: () => this.engine.play(),
      onPause: () => this.engine.pause(),
      onNext: () => this.playNext(),
      onPrev: () => this.playPrev(),
      onSeek: (t) => this.engine.seek(t),
    });

    if (track.cover) {
      await this.applyTrackAdaptiveColors(track.cover);
    }

    this.db.setSetting('lastPlayedId', track.id);

    if (autoPlay) {
      this.engine.initContext();
      await this.engine.play().catch(() => {});
    }
  }

  async togglePlay() {
    this.engine.initContext();
    if (!this.state.currentTrackId && this.state.tracks.length > 0) {
      await this.selectTrack(this.state.tracks[0].id, { autoPlay: true });
      return;
    }
    await this.engine.togglePlay();
  }

  async playNext(fromAutoEnd = false) {
    const queue = this.state.queue.length ? this.state.queue : this.state.tracks.map((t) => t.id);
    if (queue.length === 0) return;

    if (this.state.shuffle && queue.length > 1) {
      const others = queue.filter((id) => id !== this.state.currentTrackId);
      const pick = others[Math.floor(Math.random() * others.length)];
      await this.selectTrack(pick, { autoPlay: true });
      return;
    }

    const idx = queue.indexOf(this.state.currentTrackId);
    const nextIdx = idx + 1;
    if (nextIdx >= queue.length) {
      if (fromAutoEnd && this.state.repeatMode === 'off') {
        this.engine.pause();
        return;
      }
      await this.selectTrack(queue[0], { autoPlay: true });
    } else {
      await this.selectTrack(queue[nextIdx], { autoPlay: true });
    }
  }

  async playPrev() {
    if (this.engine.getCurrentTime() > 3) {
      this.engine.seek(0);
      return;
    }
    const queue = this.state.queue.length ? this.state.queue : this.state.tracks.map((t) => t.id);
    if (queue.length === 0) return;
    const idx = queue.indexOf(this.state.currentTrackId);
    const prevIdx = idx <= 0 ? queue.length - 1 : idx - 1;
    await this.selectTrack(queue[prevIdx], { autoPlay: true });
  }

  async shuffleAllAndPlay() {
    const list = this.getFilteredTracks();
    if (list.length === 0) return;
    const ids = list.map((t) => t.id);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    this.state.queue = ids;
    this.state.shuffle = true;
    $('shuffleBtn').classList.add('active');
    await this.selectTrack(ids[0], { autoPlay: true });
    this.updateCounts();
  }

  async playCurrentView() {
    const list = this.getFilteredTracks();
    if (list.length === 0) return;
    this.state.queue = list.map((t) => t.id);
    await this.selectTrack(list[0].id, { autoPlay: true });
    this.updateCounts();
  }

  syncPlayStateUI(playing) {
    const icon = playing ? '⏸' : '▶';
    $('playPauseBtn').textContent = icon;
    $('miniPlayBtn').textContent = icon;
    $('vinylPlayBtn').textContent = icon;
    $('vinylDisc').classList.toggle('is-spinning', playing);
    $('vinylTonearm').classList.toggle('is-engaged', playing);
    $('appShell').classList.toggle('is-playing', playing);
    document.querySelectorAll('.eq-mini-bars').forEach((el) => el.classList.toggle('is-paused', !playing));
  }

  updateNowPlayingUI(track) {
    const cover = track.cover || '/icons/ms-logo.png';
    $('nowCoverImg').src = cover;
    $('miniCover').src = cover;
    $('vinylLabelImg').src = cover;
    $('mvFallbackCover').src = cover;

    $('nowTitle').textContent = track.title;
    $('nowArtist').textContent = `${track.artist || this.i18n.t('unknownArtist')}${track.album ? ` · ${track.album}` : ''}`;
    $('miniTitle').textContent = track.title;
    $('miniArtist').textContent = track.artist || this.i18n.t('unknownArtist');
    $('vinylTitle').textContent = track.title;
    $('vinylArtist').textContent = track.artist || this.i18n.t('unknownArtist');
    $('mvFallbackTitle').textContent = `${track.title} — ${track.artist || ''}`;

    $('durationLabel').textContent = formatTime(track.duration || 0);
    $('nowFavBtn').classList.toggle('is-fav', Boolean(track.favorite));
    $('nowFavBtn').textContent = track.favorite ? '♥' : '♡';

    const badges = [];
    if (track.isVideo || track.mediaType === 'video') badges.push('<span class="badge badge-mv">MV / VIDEO</span>');
    else badges.push('<span class="badge badge-audio">HI-FI AUDIO</span>');
    if (track.lrc || track.lyrics) badges.push('<span class="badge badge-lrc">LRC</span>');
    if (track.bpm) badges.push(`<span class="badge badge-hq">${track.bpm} BPM</span>`);
    if (track.mood) badges.push(`<span class="badge badge-demo">${escapeHtml(track.mood)}</span>`);
    $('nowBadges').innerHTML = badges.join('');

    const lrcText = track.lrc || track.lyrics || '';
    this.lyricsRenderer.setLyrics(lrcText);
    this.vinylLyricsRenderer.setLyrics(lrcText);
  }

  updateVideoStageVisibility(track) {
    const isRealVideo = Boolean(track?.isVideo || track?.mediaType === 'video');
    $('mvAudioFallback').style.display = isRealVideo ? 'none' : 'flex';
    this.videoEl.style.display = isRealVideo ? 'block' : 'none';
  }

  async applyTrackAdaptiveColors(coverSrc) {
    if (!this.theme.isAdaptiveEnabled()) return;
    const palette = await extractDominantColors(coverSrc);
    this.theme.applyAdaptiveColors(palette);
    this.visualizer.setColors({ primary: palette.primary, secondary: palette.secondary, accent: '#ff4f7b' });
    this.mvVisualizer.setColors({ primary: palette.primary, secondary: palette.secondary, accent: '#4deec8' });
    try {
      window.AndroidBridge?.setSystemBarColor?.(palette.primary);
    } catch {}
  }

  // ==================== DSP, A-B Loop, PiP, Vinyl ====================

  setBoost(percent, persist = true) {
    this.state.boostPercent = percent;
    this.engine.setBoost(percent);

    const pill = $('boostCycleBtn');
    pill.textContent = `${percent}%`;
    pill.classList.toggle('boost-warn', percent === 200);
    pill.classList.toggle('boost-danger', percent >= 300);

    $('eqBoostReadout').textContent = `${percent}%`;
    $('boostSelector').querySelectorAll('.boost-option').forEach((btn) => {
      btn.classList.toggle('is-active', Number(btn.dataset.boost) === percent);
    });
    $('boostWarningBanner').hidden = percent <= 150;
    $('boostWarningBanner').classList.toggle('is-danger', percent >= 300);

    if (persist) this.db.setSetting('boostPercent', percent);
  }

  syncEqSlidersUI() {
    const bands = this.engine.getEqBands();
    bands.forEach((db, idx) => {
      const slider = document.querySelector(`[data-eq-band="${idx}"]`);
      if (slider) slider.value = String(db);
      const label = $(`eqDb${idx}`);
      if (label) label.textContent = `${db > 0 ? '+' : ''}${Math.round(db)}dB`;
    });
    $('eqPresetsContainer').querySelectorAll('.preset-chip').forEach((chip) => {
      chip.classList.toggle('active', chip.dataset.eqPreset === this.state.eqPreset);
    });
  }

  cycleABLoop() {
    const current = this.engine.getCurrentTime();
    const rawLoop = this.engine.getABLoop();
    const isLoopActive = Boolean(rawLoop && Number.isFinite(rawLoop.a) && Number.isFinite(rawLoop.b));

    if (isLoopActive) {
      this.engine.clearABLoop();
      this.state.abPendingA = null;
      this.showToast(this.i18n.t('abLoopClear'), 'info');
    } else if (this.state.abPendingA === null) {
      this.state.abPendingA = current;
      this.showToast(`${this.i18n.t('abLoopSetA')} (${formatTime(current)})`, 'info');
    } else {
      const a = Math.min(this.state.abPendingA, current);
      const b = Math.max(this.state.abPendingA, current);
      if (b - a < 0.5) {
        this.state.abPendingA = null;
      } else {
        this.engine.setABLoop(a, b);
        this.state.abPendingA = null;
        this.showToast(`${this.i18n.t('abLoopActive')} (${formatTime(a)} → ${formatTime(b)})`, 'success');
      }
    }
    this.updateABLoopUI();
  }

  updateABLoopUI() {
    const rawLoop = this.engine.getABLoop();
    const loop = rawLoop && Number.isFinite(rawLoop.a) && Number.isFinite(rawLoop.b) ? rawLoop : null;
    const dur = this.engine.getDuration() || this.getCurrentTrack()?.duration || 1;
    const region = $('abLoopRegion');
    const mA = $('abMarkerA');
    const mB = $('abMarkerB');
    const btn = $('abLoopBtn');

    if (loop) {
      const pA = Math.min(100, (loop.a / dur) * 100);
      const pB = Math.min(100, (loop.b / dur) * 100);
      region.hidden = false;
      region.style.left = `${pA}%`;
      region.style.width = `${Math.max(1, pB - pA)}%`;
      mA.hidden = false;
      mA.style.left = `${pA}%`;
      mB.hidden = false;
      mB.style.left = `${pB}%`;
      btn.classList.add('active');
      btn.textContent = 'A↔B';
    } else if (this.state.abPendingA !== null) {
      const pA = Math.min(100, (this.state.abPendingA / dur) * 100);
      region.hidden = true;
      mA.hidden = false;
      mA.style.left = `${pA}%`;
      mB.hidden = true;
      btn.classList.add('active');
      btn.textContent = 'A→?';
    } else {
      region.hidden = true;
      mA.hidden = true;
      mB.hidden = true;
      btn.classList.remove('active');
      btn.textContent = 'A-B';
    }
  }

  async activatePiP() {
    const track = this.getCurrentTrack();
    if (track && (track.isVideo || track.mediaType === 'video') && document.pictureInPictureEnabled) {
      try {
        if (document.pictureInPictureElement) {
          await document.exitPictureInPicture();
        } else {
          await this.videoEl.requestPictureInPicture();
        }
        return;
      } catch {
        // fall through to Document PiP or toast
      }
    }
    this.showToast(this.i18n.t('toastPipUnsupported'), 'info');
  }

  toggleVinylFullscreen(open) {
    const el = $('vinylFullscreen');
    el.classList.toggle('is-open', open);
    el.setAttribute('aria-hidden', String(!open));
    if (open) {
      this.vinylLyricsRenderer.updateTime(this.engine.getCurrentTime());
    }
  }

  switchStage(stage) {
    this.state.stage = stage;
    document.querySelectorAll('.studio-tab').forEach((b) => b.classList.toggle('active', b.dataset.stage === stage));
    const map = { cover: 'stageCover', visualizer: 'stageVisualizer', lyrics: 'stageLyrics', video: 'stageVideo' };
    Object.entries(map).forEach(([k, id]) => $(id).classList.toggle('active', k === stage));
    if (stage === 'visualizer') {
      this.visualizer.resize();
      this.visualizer.start();
    } else {
      this.visualizer.stop();
    }
    if (stage === 'video') {
      this.mvVisualizer.resize();
      this.mvVisualizer.start();
    } else {
      this.mvVisualizer.stop();
    }
  }

  // ==================== Library Views & Rendering ====================

  switchTab(tab) {
    this.state.activeTab = tab;
    this.state.activeFolder = null;
    this.state.activePlaylistId = null;

    document.querySelectorAll('[data-tab]').forEach((el) => {
      el.classList.toggle('active', el.dataset.tab === tab);
    });

    const headingMap = {
      songs: 'navSongs',
      videos: 'navVideos',
      playlists: 'navPlaylists',
      folders: 'navFolders',
      favorites: 'navFavorites',
      queue: 'navQueue',
    };
    const key = headingMap[tab] || 'navSongs';
    $('libraryHeading').dataset.i18n = key;
    $('libraryHeading').textContent = this.i18n.t(key);

    this.renderLibrary();
  }

  getFilteredTracks() {
    let list = [...this.state.tracks];

    if (this.state.activeTab === 'videos') {
      list = list.filter((t) => t.isVideo || t.mediaType === 'video' || t.hasMvVisual);
    } else if (this.state.activeTab === 'favorites') {
      list = list.filter((t) => t.favorite);
    } else if (this.state.activeTab === 'queue') {
      const map = new Map(this.state.tracks.map((t) => [t.id, t]));
      list = this.state.queue.map((id) => map.get(id)).filter(Boolean);
    } else if (this.state.activeTab === 'folders' && this.state.activeFolder) {
      list = list.filter((t) => (t.folder || 'Local Files') === this.state.activeFolder);
    } else if (this.state.activeTab === 'playlists' && this.state.activePlaylistId) {
      const pl = this.state.playlists.find((p) => p.id === this.state.activePlaylistId);
      const map = new Map(this.state.tracks.map((t) => [t.id, t]));
      list = pl ? pl.trackIds.map((id) => map.get(id)).filter(Boolean) : [];
    }

    if (this.state.formatFilter === 'audio') {
      list = list.filter((t) => !(t.isVideo || t.mediaType === 'video'));
    } else if (this.state.formatFilter === 'video') {
      list = list.filter((t) => t.isVideo || t.mediaType === 'video' || t.hasMvVisual);
    } else if (this.state.formatFilter === 'lrc') {
      list = list.filter((t) => Boolean(t.lrc || t.lyrics));
    }

    if (this.state.searchQuery) {
      const q = this.state.searchQuery.toLowerCase();
      list = list.filter((t) =>
        `${t.title || ''} ${t.artist || ''} ${t.album || ''} ${t.folder || ''}`.toLowerCase().includes(q)
      );
    }

    if (this.state.activeTab !== 'queue' && !(this.state.activeTab === 'playlists' && this.state.activePlaylistId)) {
      const sort = this.state.sortBy;
      list.sort((a, b) => {
        if (sort === 'title') return (a.title || '').localeCompare(b.title || '');
        if (sort === 'artist') return (a.artist || '').localeCompare(b.artist || '');
        if (sort === 'duration') return (b.duration || 0) - (a.duration || 0);
        return (b.addedAt || 0) - (a.addedAt || 0);
      });
    }

    return list;
  }

  renderLibrary() {
    const container = $('libraryContent');
    $('newPlaylistBtn').hidden = this.state.activeTab !== 'playlists' || Boolean(this.state.activePlaylistId);
    $('clearQueueBtn').hidden = this.state.activeTab !== 'queue';
    $('backSubViewBtn').hidden = !(this.state.activeFolder || this.state.activePlaylistId);

    // Folders Grid View
    if (this.state.activeTab === 'folders' && !this.state.activeFolder) {
      this.renderFoldersGrid(container);
      return;
    }

    // Playlists Grid View
    if (this.state.activeTab === 'playlists' && !this.state.activePlaylistId) {
      this.renderPlaylistsGrid(container);
      return;
    }

    const tracks = this.getFilteredTracks();
    const subLabel = this.state.activeFolder
      ? `📁 ${this.state.activeFolder} · ${this.i18n.t('tracksCount', { count: tracks.length })}`
      : this.state.activePlaylistId
      ? `📑 ${this.state.playlists.find((p) => p.id === this.state.activePlaylistId)?.name || ''} · ${this.i18n.t('playlistDragHint')}`
      : this.i18n.t('tracksCount', { count: tracks.length });
    $('librarySubtitle').textContent = subLabel;

    if (tracks.length === 0) {
      const emptyKey = this.state.searchQuery
        ? 'emptySearch'
        : this.state.activeTab === 'favorites'
        ? 'emptyFavorites'
        : this.state.activeTab === 'queue'
        ? 'emptyQueue'
        : 'emptyLibraryTitle';
      container.className = 'track-list';
      container.innerHTML = `
        <div class="empty-state">
          <div style="font-size:2.6rem;margin-bottom:8px;">🎶</div>
          <h3>${escapeHtml(this.i18n.t(emptyKey))}</h3>
          <p style="opacity:0.7;font-size:0.86rem;">${escapeHtml(this.i18n.t('emptyLibraryDesc'))}</p>
        </div>
      `;
      return;
    }

    const reorderable = this.state.activeTab === 'queue' || Boolean(this.state.activePlaylistId);
    container.className = 'track-list';
    const isPlaying = this.engine.isPlaying();

    container.innerHTML = tracks
      .map((t) => {
        const active = t.id === this.state.currentTrackId;
        const isVid = Boolean(t.isVideo || t.mediaType === 'video');
        const hasLrc = Boolean(t.lrc || t.lyrics);
        return `
          <div class="track-row ${active ? 'is-playing' : ''}" data-track-id="${escapeHtml(t.id)}" ${reorderable ? 'draggable="true"' : ''}>
            ${reorderable ? '<span class="drag-handle" aria-hidden="true">⋮⋮</span>' : ''}
            <div class="track-cover-wrap">
              <img class="track-cover" src="${escapeHtml(t.cover || '/icons/ms-logo.png')}" alt="" loading="lazy" />
              ${
                active
                  ? `<div class="track-cover-overlay"><div class="eq-mini-bars ${isPlaying ? '' : 'is-paused'}"><span></span><span></span><span></span></div></div>`
                  : '<div class="track-cover-overlay">▶</div>'
              }
            </div>
            <div class="track-meta">
              <div class="track-title">${escapeHtml(t.title)}</div>
              <div class="track-subtitle">${escapeHtml(t.artist || this.i18n.t('unknownArtist'))}${t.album ? ` · ${escapeHtml(t.album)}` : ''}</div>
              <div class="track-badges">
                ${isVid ? '<span class="badge badge-mv">VIDEO</span>' : t.hasMvVisual ? '<span class="badge badge-mv">MV</span>' : '<span class="badge badge-audio">AUDIO</span>'}
                ${hasLrc ? '<span class="badge badge-lrc">LRC</span>' : ''}
                ${t.isDemo ? '<span class="badge badge-demo">STUDIO</span>' : ''}
              </div>
            </div>
            <span class="track-duration">${formatTime(t.duration || 0)}</span>
            <div class="track-actions">
              <button type="button" class="icon-btn fav-btn ${t.favorite ? 'is-fav' : ''}" data-action="fav" title="${escapeHtml(this.i18n.t(t.favorite ? 'favoriteRemove' : 'favoriteAdd'))}">${t.favorite ? '♥' : '♡'}</button>
              <button type="button" class="icon-btn" data-action="playlist" title="${escapeHtml(this.i18n.t('addToPlaylist'))}">📑</button>
              <button type="button" class="icon-btn" data-action="edit" title="${escapeHtml(this.i18n.t('editTagAndCover'))}">✏️</button>
              <button type="button" class="icon-btn" data-action="convert" title="${this.i18n.getLang() === 'ar' ? 'تغيير الصيغة' : 'Convert Format'}">🔄</button>
              <button type="button" class="icon-btn" data-action="cut" title="${escapeHtml(this.i18n.t('ringtoneCutter'))}">✂️</button>
              ${!t.isDemo ? `<button type="button" class="icon-btn" data-action="delete" title="${escapeHtml(this.i18n.t('deleteTrack'))}">🗑️</button>` : ''}
            </div>
          </div>
        `;
      })
      .join('');

    this.bindTrackRowEvents(container, reorderable);
  }

  bindTrackRowEvents(container, reorderable) {
    container.querySelectorAll('.track-row').forEach((row) => {
      const id = row.dataset.trackId;
      row.addEventListener('click', (e) => {
        const actionBtn = e.target.closest('[data-action]');
        if (actionBtn) {
          e.stopPropagation();
          const act = actionBtn.dataset.action;
          if (act === 'fav') this.toggleFavorite(id);
          else if (act === 'playlist') this.openPlaylistModal(id);
          else if (act === 'edit') this.openTagEditor(id);
          else if (act === 'convert') this.openFormatConverter(id);
          else if (act === 'cut') this.openRingtoneCutter(id);
          else if (act === 'delete') this.deleteTrack(id);
          return;
        }
        if (id === this.state.currentTrackId) {
          this.togglePlay();
        } else {
          this.selectTrack(id, { autoPlay: true });
        }
      });

      if (reorderable) {
        row.addEventListener('dragstart', () => {
          this.state.draggedTrackId = id;
          row.classList.add('is-dragging');
        });
        row.addEventListener('dragend', () => {
          this.state.draggedTrackId = null;
          row.classList.remove('is-dragging');
          container.querySelectorAll('.drag-over').forEach((el) => el.classList.remove('drag-over'));
        });
        row.addEventListener('dragover', (e) => {
          e.preventDefault();
          row.classList.add('drag-over');
        });
        row.addEventListener('dragleave', () => row.classList.remove('drag-over'));
        row.addEventListener('drop', async (e) => {
          e.preventDefault();
          row.classList.remove('drag-over');
          if (!this.state.draggedTrackId || this.state.draggedTrackId === id) return;
          await this.handleTrackReorder(this.state.draggedTrackId, id);
        });
      }
    });
  }

  async handleTrackReorder(fromId, toId) {
    if (this.state.activeTab === 'queue') {
      const q = [...this.state.queue];
      const fi = q.indexOf(fromId);
      const ti = q.indexOf(toId);
      if (fi >= 0 && ti >= 0) {
        q.splice(fi, 1);
        q.splice(ti, 0, fromId);
        this.state.queue = q;
        this.renderLibrary();
      }
    } else if (this.state.activePlaylistId) {
      const pl = this.state.playlists.find((p) => p.id === this.state.activePlaylistId);
      if (!pl) return;
      const ids = [...pl.trackIds];
      const fi = ids.indexOf(fromId);
      const ti = ids.indexOf(toId);
      if (fi >= 0 && ti >= 0) {
        ids.splice(fi, 1);
        ids.splice(ti, 0, fromId);
        pl.trackIds = ids;
        await this.db.reorderPlaylistTracks(pl.id, ids);
        this.renderLibrary();
      }
    }
  }

  renderFoldersGrid(container) {
    const groups = new Map();
    for (const t of this.state.tracks) {
      const folder = t.folder || 'Local Files';
      if (!groups.has(folder)) groups.set(folder, []);
      groups.get(folder).push(t);
    }
    $('librarySubtitle').textContent = this.i18n.t('foldersCount', { count: groups.size });
    container.className = 'media-grid';
    container.innerHTML = Array.from(groups.entries())
      .map(
        ([name, items]) => `
        <button type="button" class="folder-card" data-folder-name="${escapeHtml(name)}" style="text-align:start;cursor:pointer;">
          <div style="font-size:2rem;margin-bottom:8px;">📁</div>
          <div style="font-weight:700;font-size:1rem;">${escapeHtml(name)}</div>
          <div style="opacity:0.7;font-size:0.82rem;margin-top:4px;">${escapeHtml(this.i18n.t('tracksCount', { count: items.length }))}</div>
        </button>
      `
      )
      .join('');
    container.querySelectorAll('[data-folder-name]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.state.activeFolder = btn.dataset.folderName;
        this.renderLibrary();
      });
    });
  }

  renderPlaylistsGrid(container) {
    $('librarySubtitle').textContent = this.i18n.t('playlistsCount', { count: this.state.playlists.length });
    if (this.state.playlists.length === 0) {
      container.className = 'track-list';
      container.innerHTML = `<div class="empty-state"><h3>${escapeHtml(this.i18n.t('emptyPlaylists'))}</h3></div>`;
      return;
    }
    container.className = 'media-grid';
    container.innerHTML = this.state.playlists
      .map((pl) => {
        const firstTrack = this.state.tracks.find((t) => t.id === pl.trackIds[0]);
        return `
          <div class="playlist-card" data-playlist-id="${escapeHtml(pl.id)}" style="cursor:pointer;">
            <img src="${escapeHtml(firstTrack?.cover || '/icons/ms-logo.png')}" alt="" style="width:100%;aspect-ratio:16/10;object-fit:cover;border-radius:12px;margin-bottom:10px;" />
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
              <div>
                <div style="font-weight:700;">${escapeHtml(pl.name)}</div>
                <div style="font-size:0.8rem;opacity:0.7;">${escapeHtml(this.i18n.t('tracksCount', { count: pl.trackIds.length }))}</div>
              </div>
              <button type="button" class="icon-btn" data-delete-playlist="${escapeHtml(pl.id)}" aria-label="Delete Playlist">🗑️</button>
            </div>
          </div>
        `;
      })
      .join('');

    container.querySelectorAll('[data-playlist-id]').forEach((card) => {
      card.addEventListener('click', async (e) => {
        const delBtn = e.target.closest('[data-delete-playlist]');
        if (delBtn) {
          e.stopPropagation();
          const pid = delBtn.dataset.deletePlaylist;
          await this.db.deletePlaylist(pid);
          this.state.playlists = this.state.playlists.filter((p) => p.id !== pid);
          this.renderLibrary();
          this.updateCounts();
          this.showToast(this.i18n.t('toastDeleted'), 'info');
          return;
        }
        this.state.activePlaylistId = card.dataset.playlistId;
        this.renderLibrary();
      });
    });
  }

  updateCounts() {
    $('badgeSongs').textContent = String(this.state.tracks.length);
    $('badgeVideos').textContent = String(
      this.state.tracks.filter((t) => t.isVideo || t.mediaType === 'video' || t.hasMvVisual).length
    );
    $('badgePlaylists').textContent = String(this.state.playlists.length);
    const folders = new Set(this.state.tracks.map((t) => t.folder || 'Local Files'));
    $('badgeFolders').textContent = String(folders.size);
    $('badgeFavorites').textContent = String(this.state.tracks.filter((t) => t.favorite).length);
    $('badgeQueue').textContent = String(this.state.queue.length);
    $('storageCountLabel').textContent = this.i18n.t('tracksCount', { count: this.state.tracks.length });
    $('storageBarFill').style.width = `${Math.min(100, Math.max(12, this.state.tracks.length * 8))}%`;
  }

  // ==================== Import, Favorites, Tag Editor, Lyrics ====================

  async handleImportFiles(fileList) {
    try {
      const { addedTracks, matchedLyrics } = await this.db.importFiles(fileList);
      if (addedTracks.length > 0) {
        for (const t of addedTracks) {
          this.state.tracks.unshift(t);
          this.state.queue.unshift(t.id);
        }
        this.showToast(this.i18n.t('toastImported', { count: addedTracks.length }), 'success');
        await this.selectTrack(addedTracks[0].id, { autoPlay: true });
      }
      if (matchedLyrics.length > 0) {
        for (const m of matchedLyrics) {
          const track = this.state.tracks.find((t) => t.id === m.trackId);
          if (track) {
            track.lrc = m.lyrics;
            track.lyrics = m.lyrics;
            if (track.id === this.state.currentTrackId) this.updateNowPlayingUI(track);
          }
        }
        this.showToast(this.i18n.t('toastLyricsMatched', { count: matchedLyrics.length }), 'info');
      }
      this.renderLibrary();
      this.updateCounts();
    } catch (err) {
      console.error(err);
      this.showToast(this.i18n.t('toastError'), 'error');
    }
  }

  async toggleFavorite(trackId) {
    const track = this.state.tracks.find((t) => t.id === trackId);
    if (!track) return;
    track.favorite = !track.favorite;
    await this.db.saveTrack(track);
    if (track.id === this.state.currentTrackId) {
      $('nowFavBtn').classList.toggle('is-fav', track.favorite);
      $('nowFavBtn').textContent = track.favorite ? '♥' : '♡';
    }
    this.renderLibrary();
    this.updateCounts();
  }

  async deleteTrack(trackId) {
    await this.db.deleteTrack(trackId);
    this.state.tracks = this.state.tracks.filter((t) => t.id !== trackId);
    this.state.queue = this.state.queue.filter((id) => id !== trackId);
    if (this.state.currentTrackId === trackId) {
      this.engine.pause();
      if (this.state.tracks.length > 0) {
        await this.selectTrack(this.state.tracks[0].id, { autoPlay: false });
      }
    }
    this.renderLibrary();
    this.updateCounts();
    this.showToast(this.i18n.t('toastDeleted'), 'info');
  }

  openTagEditor(trackId) {
    const track = this.state.tracks.find((t) => t.id === trackId);
    if (!track) return;
    this.state.editingTrackId = track.id;
    this.state.editingCoverDataUrl = track.cover || null;
    $('tagCoverPreview').src = track.cover || '/icons/ms-logo.png';
    $('tagTitleInput').value = track.title || '';
    $('tagArtistInput').value = track.artist || '';
    $('tagAlbumInput').value = track.album || '';
    $('tagFolderInput').value = track.folder || 'Local Files';
    $('tagDialog').showModal();
  }

  async saveTagEdits() {
    const track = this.state.tracks.find((t) => t.id === this.state.editingTrackId);
    if (!track) return;
    track.title = $('tagTitleInput').value.trim() || track.title;
    track.artist = $('tagArtistInput').value.trim();
    track.album = $('tagAlbumInput').value.trim();
    track.folder = $('tagFolderInput').value.trim() || 'Local Files';
    if (this.state.editingCoverDataUrl) {
      track.cover = this.state.editingCoverDataUrl;
    }
    await this.db.saveTrack(track);
    if (track.id === this.state.currentTrackId) {
      this.updateNowPlayingUI(track);
      if (track.cover) await this.applyTrackAdaptiveColors(track.cover);
    }
    this.renderLibrary();
    this.updateCounts();
    $('tagDialog').close();
    this.showToast(this.i18n.t('toastSaved'), 'success');
  }

  openLyricsEditor() {
    const track = this.getCurrentTrack();
    if (!track) return;
    $('lyricsTextarea').value = track.lrc || track.lyrics || '';
    $('lyricsEditorDialog').showModal();
  }

  stampCurrentTimeInLyrics() {
    const ta = $('lyricsTextarea');
    const sec = this.engine.getCurrentTime();
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(Math.floor(sec % 60)).padStart(2, '0');
    const cs = String(Math.floor((sec % 1) * 100)).padStart(2, '0');
    const tag = `[${m}:${s}.${cs}] `;
    const pos = ta.selectionStart || 0;
    const before = ta.value.slice(0, pos);
    const after = ta.value.slice(pos);
    ta.value = `${before}${tag}${after}`;
    ta.focus();
    ta.selectionStart = ta.selectionEnd = pos + tag.length;
  }

  nudgeLyricsOffset(deltaSec) {
    const ta = $('lyricsTextarea');
    const lines = parseLRC(ta.value);
    if (lines.length === 0) return;
    const shifted = lines.map((l) => ({ time: Math.max(0, l.time + deltaSec), text: l.text }));
    ta.value = serializeLRC(shifted);
  }

  async saveCurrentTrackLyrics(lrcText) {
    const track = this.getCurrentTrack();
    if (!track) return;
    track.lrc = lrcText;
    track.lyrics = lrcText;
    await this.db.saveTrack(track);
    this.updateNowPlayingUI(track);
    this.renderLibrary();
    this.showToast(this.i18n.t('toastSaved'), 'success');
  }

  // ==================== Ringtone Cutter ====================

  async openRingtoneCutter(trackId) {
    const track = this.state.tracks.find((t) => t.id === trackId);
    if (!track) return;
    $('cutterTrackName').textContent = `${track.title} — ${track.artist || ''}`;
    $('ringtoneDialog').showModal();

    try {
      const url = await this.resolveTrackUrl(track);
      const decoded = await this.cutter.decodeAudio(url);
      this.state.cutterBuffer = decoded.audioBuffer;
      this.state.cutterPeaks = decoded.peaks;
      this.state.cutterDuration = decoded.duration;
      $('cutterStartRange').value = '10';
      $('cutterEndRange').value = '60';
      this.renderCutterCanvas(null);
    } catch (err) {
      console.error(err);
      this.showToast(this.i18n.t('toastError'), 'error');
    }
  }

  renderCutterCanvas(playheadRatio) {
    if (!this.state.cutterPeaks) return;
    const sRatio = Number($('cutterStartRange').value) / 100;
    const eRatio = Number($('cutterEndRange').value) / 100;
    const dur = this.state.cutterDuration || 0;
    const startSec = sRatio * dur;
    const endSec = eRatio * dur;

    $('cutterStartLabel').textContent = formatTime(startSec);
    $('cutterEndLabel').textContent = formatTime(endSec);
    $('cutterDurationLabel').textContent = formatTime(Math.max(0, endSec - startSec));

    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent-primary').trim() || '#2596ff';
    this.cutter.drawWaveform($('cutterCanvas'), this.state.cutterPeaks, sRatio, eRatio, playheadRatio, accent);
  }

  toggleCutterPreview() {
    if (this.state.cutterPreviewCtrl) {
      this.state.cutterPreviewCtrl.stop();
      this.state.cutterPreviewCtrl = null;
      this.renderCutterCanvas(null);
      return;
    }
    if (!this.state.cutterBuffer) return;
    this.engine.pause();
    const dur = this.state.cutterDuration;
    const startSec = (Number($('cutterStartRange').value) / 100) * dur;
    const endSec = (Number($('cutterEndRange').value) / 100) * dur;

    this.state.cutterPreviewCtrl = this.cutter.previewSlice(
      this.state.cutterBuffer,
      startSec,
      endSec,
      (ratio) => this.renderCutterCanvas(ratio),
      () => {
        this.state.cutterPreviewCtrl = null;
        this.renderCutterCanvas(null);
      }
    );
  }

  exportRingtoneWav() {
    if (!this.state.cutterBuffer) return;
    const dur = this.state.cutterDuration;
    const startSec = (Number($('cutterStartRange').value) / 100) * dur;
    const endSec = (Number($('cutterEndRange').value) / 100) * dur;
    const wav = this.cutter.exportTrimmedWav(this.state.cutterBuffer, startSec, endSec);
    const title = (this.getCurrentTrack()?.title || 'ringtone').replace(/[^a-zA-Z0-9\u0600-\u06FF_-]+/g, '_');
    this.cutter.downloadBlob(wav, `${title}_ringtone.wav`);
    this.showToast(this.i18n.t('ringtoneExported'), 'success');
  }

  // ==================== Playlists, Sleep, Themes, Wi-Fi Hub ====================

  openPlaylistModal(trackId) {
    this.state.playlistModalTrackId = trackId;
    const pickList = $('playlistPickList');
    if (trackId && this.state.playlists.length > 0) {
      pickList.innerHTML = this.state.playlists
        .map(
          (pl) => `
          <button type="button" class="btn btn-secondary" data-add-to-pl="${escapeHtml(pl.id)}" style="justify-content:space-between;width:100%;">
            <span>📑 ${escapeHtml(pl.name)}</span>
            <small>${pl.trackIds.length}</small>
          </button>
        `
        )
        .join('');
      pickList.querySelectorAll('[data-add-to-pl]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const pl = this.state.playlists.find((p) => p.id === btn.dataset.addToPl);
          if (pl && !pl.trackIds.includes(trackId)) {
            pl.trackIds.push(trackId);
            await this.db.savePlaylist(pl);
            this.showToast(this.i18n.t('toastAddedToPlaylist', { name: pl.name }), 'success');
            this.renderLibrary();
          }
          $('playlistDialog').close();
        });
      });
    } else {
      pickList.innerHTML = '';
    }
    $('playlistNameInput').value = '';
    $('playlistDialog').showModal();
  }

  async createPlaylistFromDialog() {
    const name = $('playlistNameInput').value.trim();
    if (!name) return;
    const pl = {
      id: `pl-${Date.now()}`,
      name,
      trackIds: this.state.playlistModalTrackId ? [this.state.playlistModalTrackId] : [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await this.db.savePlaylist(pl);
    this.state.playlists.unshift(pl);
    this.renderLibrary();
    this.updateCounts();
    $('playlistDialog').close();
    this.showToast(this.i18n.t('toastSaved'), 'success');
  }

  handleSleepTick(remainingSec, mode) {
    const badge = $('sleepBadge');
    const modalDisp = $('sleepCountdownDisplay');
    if (!mode) {
      badge.hidden = true;
      modalDisp.hidden = true;
      $('openSleepQuickBtn').classList.remove('active');
      return;
    }
    const label = mode === 'end-of-track' ? this.i18n.t('sleepTimerEndOfTrack') : SleepTimer.formatRemaining(remainingSec);
    badge.hidden = false;
    badge.textContent = `🌙 ${label}`;
    modalDisp.hidden = false;
    modalDisp.textContent = label;
    $('openSleepQuickBtn').classList.add('active');
  }

  syncThemeControlsUI() {
    const scheme = this.theme.getScheme();
    $('schemeSegmented').querySelectorAll('.scheme-option').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.scheme === scheme);
    });
    $('adaptiveToggle').checked = this.theme.isAdaptiveEnabled();
    this.syncWallpaperLayer();
  }

  syncWallpaperLayer() {
    const bg = this.theme.getCustomBackground();
    const layer = $('customBgLayer');
    layer.classList.toggle('has-custom-bg', Boolean(bg?.url));
    if (bg?.blur != null) $('wallpaperBlurSlider').value = String(bg.blur);
  }

  async openWifiModal() {
    $('wifiDialog').showModal();
    try {
      const infoRes = await fetch('/api/info');
      if (infoRes.ok) {
        const info = await infoRes.json();
        $('wifiTransferUrl').textContent = info.transferUrl || window.location.origin;
        $('wifiIpList').innerHTML = (info.ips || [])
          .map((ip) => `<span class="badge badge-audio">http://${escapeHtml(ip)}:${info.port}</span>`)
          .join(' ');
      }
    } catch {}
    await this.refreshWifiFiles();
  }

  async refreshWifiFiles() {
    const listEl = $('wifiTransferList');
    try {
      const res = await fetch('/api/transfer/files');
      const files = await res.json();
      if (!Array.isArray(files) || files.length === 0) {
        listEl.innerHTML = `<div style="opacity:0.65;text-align:center;padding:12px;">${escapeHtml(this.i18n.t('wifiConnected'))}</div>`;
        return;
      }
      listEl.innerHTML = files
        .map(
          (f) => `
          <div class="transfer-item">
            <div class="transfer-item-meta">
              <strong>${escapeHtml(f.name)}</strong>
              <small style="opacity:0.7;">${(f.size / (1024 * 1024)).toFixed(2)} MB</small>
            </div>
            <div class="transfer-item-actions">
              <button type="button" class="btn btn-secondary btn-sm" data-wifi-import="${escapeHtml(f.url)}" data-wifi-name="${escapeHtml(f.name)}" data-wifi-video="${f.isVideo ? '1' : '0'}">＋</button>
              <button type="button" class="icon-btn" data-wifi-del="${escapeHtml(f.id)}" aria-label="Delete">🗑️</button>
            </div>
          </div>
        `
        )
        .join('');

      listEl.querySelectorAll('[data-wifi-import]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const url = btn.dataset.wifiImport;
          const name = btn.dataset.wifiName;
          const blob = await (await fetch(url)).blob();
          const file = new File([blob], name, { type: blob.type });
          await this.handleImportFiles([file]);
          $('wifiDialog').close();
        });
      });

      listEl.querySelectorAll('[data-wifi-del]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          await fetch(`/api/transfer/file/${encodeURIComponent(btn.dataset.wifiDel)}`, { method: 'DELETE' });
          await this.refreshWifiFiles();
        });
      });
    } catch {
      listEl.innerHTML = '';
    }
  }

  async uploadToWifiHub(fileList) {
    const form = new FormData();
    Array.from(fileList).forEach((f) => form.append('files', f));
    $('wifiUploadProgress').hidden = false;
    $('wifiUploadProgressBar').style.width = '45%';
    try {
      const res = await fetch('/api/transfer/upload', { method: 'POST', body: form });
      $('wifiUploadProgressBar').style.width = '100%';
      if (res.ok) {
        const data = await res.json();
        this.showToast(this.i18n.t('toastImported', { count: data.count || fileList.length }), 'success');
        await this.refreshWifiFiles();
      }
    } catch {
      this.showToast(this.i18n.t('toastError'), 'error');
    } finally {
      setTimeout(() => {
        $('wifiUploadProgress').hidden = true;
        $('wifiUploadProgressBar').style.width = '0%';
      }, 600);
    }
  }

  // ==================== LarkPulse AI Studio ====================

  initAiStudio() {
    const openAi = (tab = 'dj') => {
      this.switchAiTab(tab);
      $('aiDialog').showModal();
      if (tab === 'master') this.analyzeCurrentTrackDNA();
      if (tab === 'lyrics') {
        const track = this.getCurrentTrack();
        $('aiLyricsPreviewArea').value = track?.lrc || track?.lyrics || '';
      }
    };

    $('headerAiBtn')?.addEventListener('click', () => openAi('dj'));
    $('sidebarAiBtn')?.addEventListener('click', () => openAi('dj'));
    $('openAiQuickBtn')?.addEventListener('click', () => openAi('dj'));

    $('aiStudioTabs')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-ai-tab]');
      if (!btn) return;
      const tab = btn.dataset.aiTab;
      this.switchAiTab(tab);
      if (tab === 'master') this.analyzeCurrentTrackDNA();
      if (tab === 'lyrics') {
        const track = this.getCurrentTrack();
        if (!$('aiLyricsPreviewArea').value.trim()) {
          $('aiLyricsPreviewArea').value = track?.lrc || track?.lyrics || '';
        }
      }
    });

    // Welcome bubble in AI DJ chat
    this.appendAiBubble(
      'assistant',
      this.i18n.getLang() === 'ar'
        ? 'مرحباً! أنا مساعد MS Studio AI الذكي ✨\nيمكنني إنشاء قوائم تشغيل حسب مزاجك، ضبط المعادل والماسترينغ تلقائياً، عزل صوت المغني (كاريوكي)، ترتيب الـ BPM بأسلوب DJ، وترجمة الكلمات المتزامنة!'
        : 'Hi! I am MS Studio AI DJ ✨\nAsk me to curate mood playlists, auto-master EQ from real audio DNA, activate Karaoke vocal removal, harmonic BPM sort, or translate synced lyrics!'
    );

    // Quick prompt chips
    $('aiQuickChips')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-ai-prompt]');
      if (!btn) return;
      this.submitAiDjPrompt(btn.dataset.aiPrompt);
    });

    $('aiChatForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = $('aiChatInput').value.trim();
      if (!text) return;
      $('aiChatInput').value = '';
      this.submitAiDjPrompt(text);
    });

    // Audio DNA & Auto-Master
    $('aiReanalyzeBtn')?.addEventListener('click', () => this.analyzeCurrentTrackDNA(true));
    $('aiMasterProfiles')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-master-profile]');
      if (!btn) return;
      this.aiMasterProfile = btn.dataset.masterProfile;
      $('aiMasterProfiles').querySelectorAll('.preset-chip').forEach((c) => c.classList.toggle('active', c === btn));
      this.updateAiMasterPreview();
    });
    $('aiApplyMasterBtn')?.addEventListener('click', () => this.applyAiAutoMaster(this.aiMasterProfile));

    // AI Vocal Remover / Karaoke Studio
    $('aiVocalModeButtons')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-vocal-mode]');
      if (!btn) return;
      const mode = btn.dataset.vocalMode;
      const intensity = Number($('vocalIntensitySlider').value) || 85;
      this.setAiVocalMode(mode, intensity);
    });
    $('vocalIntensitySlider')?.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      $('vocalIntensityValue').textContent = `${val}%`;
      this.engine.initContext();
      this.engine.setVocalMode(this.engine.getVocalMode().mode, val);
    });

    // AI Lyrics Studio + Quick Translate button on Lyrics stage
    $('aiTranslateLyricsQuickBtn')?.addEventListener('click', async () => {
      const track = this.getCurrentTrack();
      if (!track) return;
      const src = track.lrc || track.lyrics || '';
      if (!src.trim()) {
        openAi('lyrics');
        return;
      }
      const translated = await this.ai.translateSyncedLyrics(src, 'auto');
      if (translated) {
        await this.saveCurrentTrackLyrics(translated);
        this.showToast(this.i18n.getLang() === 'ar' ? '✨ تمت ترجمة الكلمات المتزامنة بنجاح' : '✨ Synced lyrics translated', 'success');
      }
    });

    $('aiLyricsTranslateArBtn')?.addEventListener('click', async () => {
      const track = this.getCurrentTrack();
      const src = $('aiLyricsPreviewArea').value.trim() || track?.lrc || track?.lyrics || '';
      if (!src) {
        this.showToast(this.i18n.t('lyricsNoLyrics'), 'warning');
        return;
      }
      const translated = await this.ai.translateSyncedLyrics(src, 'auto');
      if (translated) {
        $('aiLyricsPreviewArea').value = translated;
        this.showToast(this.i18n.getLang() === 'ar' ? '✨ تم تجهيز الترجمة الثنائية المتزامنة' : '✨ Bilingual synced translation ready', 'success');
      }
    });

    $('aiLyricsGenerateBtn')?.addEventListener('click', async () => {
      const track = this.getCurrentTrack();
      if (!track) return;
      const lrc = await this.ai.autoSyncOrGenerateLyrics(track, '', this.i18n.getLang());
      $('aiLyricsPreviewArea').value = lrc;
      this.showToast(this.i18n.getLang() === 'ar' ? '✨ تم توليد كلمات متزامنة بالذكاء الاصطناعي' : '✨ AI synced lyrics generated', 'success');
    });

    $('aiLyricsAutoSyncBtn')?.addEventListener('click', async () => {
      const track = this.getCurrentTrack();
      if (!track) return;
      const raw = $('aiLyricsPreviewArea').value.trim();
      const lrc = await this.ai.autoSyncOrGenerateLyrics(track, raw, this.i18n.getLang());
      $('aiLyricsPreviewArea').value = lrc;
      this.showToast(this.i18n.getLang() === 'ar' ? '⏱ تمت المزامنة التلقائية بنجاح' : '⏱ Auto-synced lyrics ready', 'success');
    });

    $('aiApplyLyricsBtn')?.addEventListener('click', async () => {
      const lrc = $('aiLyricsPreviewArea').value.trim();
      if (!lrc) return;
      await this.saveCurrentTrackLyrics(lrc);
      this.switchStage('lyrics');
      $('aiDialog').close();
    });

    // Check hybrid cloud/on-device status
    this.ai.checkServerStatus().then((st) => {
      const badge = $('aiEngineBadge');
      if (badge) {
        badge.textContent = st.cloudGemini ? 'Gemini Helium + DSP AI' : 'On-Device Audio AI';
      }
    });
  }

  switchAiTab(tab) {
    $('aiStudioTabs')?.querySelectorAll('.ai-tab').forEach((b) => b.classList.toggle('active', b.dataset.aiTab === tab));
    const panels = { dj: 'aiPanelDj', master: 'aiPanelMaster', vocal: 'aiPanelVocal', lyrics: 'aiPanelLyrics' };
    Object.entries(panels).forEach(([k, id]) => $(id)?.classList.toggle('active', k === tab));
  }

  appendAiBubble(role, text) {
    const feed = $('aiChatFeed');
    if (!feed) return;
    const div = document.createElement('div');
    div.className = `ai-bubble ${role}`;
    div.textContent = text;
    feed.appendChild(div);
    feed.scrollTop = feed.scrollHeight;
  }

  async submitAiDjPrompt(promptText) {
    this.appendAiBubble('user', promptText);
    const result = await this.ai.runDjPrompt(promptText, {
      tracks: this.state.tracks,
      currentTrack: this.getCurrentTrack(),
      lang: this.i18n.getLang(),
    });
    this.appendAiBubble('assistant', result.reply);
    await this.executeAiActions(result.actions || []);
  }

  async executeAiActions(actions) {
    for (const act of actions) {
      if (act.type === 'playSmartPlaylist' && Array.isArray(act.trackIds) && act.trackIds.length > 0) {
        const pl = {
          id: `pl-ai-${Date.now()}`,
          name: act.name || '✨ AI Mix',
          trackIds: act.trackIds,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        await this.db.savePlaylist(pl);
        this.state.playlists.unshift(pl);
        this.state.queue = [...act.trackIds];
        this.updateCounts();
        this.renderLibrary();
        await this.selectTrack(act.trackIds[0], { autoPlay: true });
      } else if (act.type === 'applyMaster') {
        await this.applyAiAutoMaster(act.profile || 'auto');
      } else if (act.type === 'applyEqPreset' && EQ_PRESETS[act.preset]) {
        this.state.eqPreset = act.preset;
        this.engine.applyEqPreset(act.preset);
        this.syncEqSlidersUI();
      } else if (act.type === 'setVocalMode') {
        this.setAiVocalMode(act.mode || 'normal', act.intensity ?? 85);
      } else if (act.type === 'setSleepTimer' && act.minutes > 0) {
        this.sleepTimer.startMinutes(act.minutes);
      } else if (act.type === 'setVisualizer' && act.mode) {
        this.state.vizMode = act.mode;
        this.visualizer.setMode(act.mode);
        $('vizModeButtons')?.querySelectorAll('.viz-mode-pill').forEach((b) => b.classList.toggle('active', b.dataset.viz === act.mode));
      } else if (act.type === 'setCrossfade' && Number.isFinite(act.seconds)) {
        this.engine.setCrossfade(act.seconds);
        $('crossfadeLabel').textContent = `${act.seconds}s`;
        $('crossfadeBtn').classList.toggle('active', act.seconds > 0);
      } else if (act.type === 'harmonicQueue') {
        this.state.queue = this.ai.sortHarmonicDJQueue(this.state.tracks);
        this.renderLibrary();
        this.updateCounts();
      } else if (act.type === 'setScheme' && act.scheme) {
        this.theme.setScheme(act.scheme);
        this.syncThemeControlsUI();
      } else if (act.type === 'openVinyl') {
        $('aiDialog').close();
        this.toggleVinylFullscreen(true);
      }
    }
  }

  async analyzeCurrentTrackDNA(force = false) {
    const track = this.getCurrentTrack();
    if (!track) return;
    $('aiDnaTrackTitle').textContent = `${track.title} — ${track.artist || ''}`;
    $('aiDnaMoodText').textContent = this.i18n.getLang() === 'ar' ? 'جارٍ تحليل البصمة الصوتية بالذكاء الاصطناعي...' : 'Analyzing real acoustic DNA...';
    if (force) this.ai._dnaCache.delete(track.id);

    const url = await this.resolveTrackUrl(track);
    const dna = await this.ai.analyzeTrackAudio(url, track);
    this.currentDna = dna;

    const isAr = this.i18n.getLang() === 'ar';
    $('aiDnaMoodText').textContent = `${isAr ? dna.moodAr : dna.moodEn} · ${isAr ? dna.vibeAr : dna.vibeEn}`;
    $('aiStatBpm').textContent = `${dna.bpm}`;
    $('aiStatEnergy').textContent = `${dna.energy}%`;
    $('aiStatWarmth').textContent = `${dna.warmth}%`;
    $('aiStatDynamic').textContent = `${dna.dynamicRange}%`;

    $('dnaBarSub').style.height = `${dna.bands.subBass}%`;
    $('dnaBarBass').style.height = `${dna.bands.bass}%`;
    $('dnaBarMid').style.height = `${dna.bands.mids}%`;
    $('dnaBarPres').style.height = `${dna.bands.presence}%`;
    $('dnaBarAir').style.height = `${dna.bands.treble}%`;

    this.updateAiMasterPreview();
  }

  updateAiMasterPreview() {
    const master = this.ai.computeAutoMaster(this.currentDna, this.aiMasterProfile);
    const isAr = this.i18n.getLang() === 'ar';
    $('aiMasterExplanation').textContent = isAr ? master.explanationAr : master.explanationEn;
  }

  async applyAiAutoMaster(profile = 'auto') {
    this.aiMasterProfile = profile;
    if (!this.currentDna) {
      await this.analyzeCurrentTrackDNA();
    }
    const master = this.ai.computeAutoMaster(this.currentDna, profile);
    this.engine.initContext();
    master.bands.forEach((db, idx) => this.engine.setEqBand(idx, db));
    this.engine.setBassBoost(master.bassBoost);
    this.engine.setReverb(master.reverb);
    this.state.eqPreset = 'custom';
    this.state.bassBoost = master.bassBoost;
    this.state.reverb = master.reverb;
    this.setBoost(master.boostPercent, true);
    this.syncEqSlidersUI();
    $('bassBoostSlider').value = String(master.bassBoost);
    $('bassBoostValue').textContent = `${master.bassBoost}%`;
    $('reverbSlider').value = String(master.reverb);
    $('reverbValue').textContent = `${master.reverb}%`;
    this.db.setSetting('eqBands', master.bands);
    this.db.setSetting('bassBoost', master.bassBoost);
    this.db.setSetting('reverb', master.reverb);
    this.updateAiMasterPreview();
    this.showToast(
      this.i18n.getLang() === 'ar' ? `✨ تم تطبيق الماسترينغ الذكي (${profile.toUpperCase()})` : `✨ AI Auto-Master applied (${profile.toUpperCase()})`,
      'success'
    );
  }

  setAiVocalMode(mode, intensity = 85) {
    this.engine.initContext();
    this.engine.setVocalMode(mode, intensity);
    $('vocalIntensitySlider').value = String(intensity);
    $('vocalIntensityValue').textContent = `${intensity}%`;
    $('aiVocalModeButtons')?.querySelectorAll('[data-vocal-mode]').forEach((b) => {
      b.classList.toggle('active', b.dataset.vocalMode === mode);
    });
    const isAr = this.i18n.getLang() === 'ar';
    const msg =
      mode === 'karaoke'
        ? isAr ? '🎤 وضع الكاريوكي (عزل صوت المغني) مفعّل' : '🎤 AI Karaoke Vocal Removal active'
        : mode === 'vocal'
        ? isAr ? '🎙️ وضع إبراز الغناء والوضوح مفعّل' : '🎙️ AI Vocal Focus active'
        : isAr ? '🎵 تمت العودة للصوت الطبيعي' : '🎵 Normal stereo audio restored';
    this.showToast(msg, 'info');
  }

  // ==================== Native Android App Bridge ====================

  initAndroidBridge() {
    const isAndroidApp = typeof window !== 'undefined' && Boolean(window.AndroidBridge);
    if (!isAndroidApp) return;

    // Inside native Android APK: hide APK download link, show native MediaStore phone scanner!
    const apkLink = $('sidebarApkLink');
    if (apkLink) apkLink.hidden = true;
    const scanBtn = $('sidebarAndroidScanBtn');
    if (scanBtn) {
      scanBtn.hidden = false;
      scanBtn.addEventListener('click', () => this.scanAndroidDeviceMedia());
    }

    // Handle Android hardware back button cleanly
    window.__larkPulseHandleAndroidBack = () => {
      if ($('vinylFullscreen')?.classList.contains('is-open')) {
        this.toggleVinylFullscreen(false);
        return true;
      }
      const openDialog = document.querySelector('dialog[open]');
      if (openDialog) {
        openDialog.close();
        return true;
      }
      if ($('nowPlayingPanel')?.classList.contains('mobile-open')) {
        $('nowPlayingPanel').classList.remove('is-open', 'mobile-open');
        return true;
      }
      return false;
    };

    // Auto-scan device music once if permission already granted
    try {
      this.scanAndroidDeviceMedia(true);
    } catch {}
  }

  scanAndroidDeviceMedia(silent = false) {
    if (!window.AndroidBridge?.scanDeviceMedia) return;
    try {
      const jsonStr = window.AndroidBridge.scanDeviceMedia();
      const items = JSON.parse(jsonStr || '[]');
      if (!Array.isArray(items) || items.length === 0) {
        if (!silent) {
          this.showToast(
            this.i18n.getLang() === 'ar' ? 'لم يتم العثور على ملفات صوتية إضافية — يمكنك الإضافة يدوياً' : 'No extra local audio found — you can import files manually',
            'info'
          );
        }
        return;
      }
      let added = 0;
      for (const item of items) {
        const id = `android-${item.id}`;
        if (this.state.tracks.some((t) => t.id === id)) continue;
        const track = {
          id,
          title: item.title || 'Unknown Track',
          artist: item.artist || this.i18n.t('unknownArtist'),
          album: item.album || this.i18n.t('unknownAlbum'),
          folder: item.folder || 'Android Music',
          duration: Math.max(0, Math.round((item.durationMs || 0) / 1000)),
          isVideo: Boolean(item.isVideo),
          mediaType: item.isVideo ? 'video' : 'audio',
          url: item.url,
          cover: '/icons/ms-logo.png',
          favorite: false,
          addedAt: Date.now(),
        };
        this.state.tracks.unshift(track);
        this.state.queue.unshift(track.id);
        added++;
      }
      if (added > 0) {
        this.renderLibrary();
        this.updateCounts();
        this.showToast(this.i18n.t('toastImported', { count: added }), 'success');
      }
    } catch (err) {
      console.error('Android MediaStore scan failed:', err);
    }
  }

  // ==================== Studio Format Converter ====================

  initFormatConverter() {
    $('sidebarConverterBtn')?.addEventListener('click', () => this.openFormatConverter(this.state.currentTrackId));
    $('openConverterQuickBtn')?.addEventListener('click', () => this.openFormatConverter(this.state.currentTrackId));

    $('converterPickFileBtn')?.addEventListener('click', () => $('converterFileInput')?.click());
    $('converterFileInput')?.addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      this.convState.customFile = f;
      this.convState.trackId = null;
      this.convState.lastResult = null;
      $('converterSourceName').textContent = `${f.name} (${(f.size / (1024 * 1024)).toFixed(2)} MB)`;
      $('converterResultCard').hidden = true;
      e.target.value = '';
    });

    $('converterCategoryTabs')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-conv-cat]');
      if (!btn) return;
      const cat = btn.dataset.convCat;
      this.convState.category = cat;
      this.convState.format = cat === 'video' ? 'mp4' : 'mp3';
      $('converterCategoryTabs').querySelectorAll('[data-conv-cat]').forEach((b) => b.classList.toggle('active', b === btn));
      $('converterResolutionField').hidden = cat !== 'video';
      this.renderConverterFormats();
    });

    $('converterStartBtn')?.addEventListener('click', () => this.runFormatConversion());

    $('converterDownloadBtn')?.addEventListener('click', () => {
      if (this.convState.lastResult) {
        this.converter.downloadBlob(this.convState.lastResult.blob, this.convState.lastResult.filename);
      }
    });

    $('converterAddLibBtn')?.addEventListener('click', async () => {
      const res = this.convState.lastResult;
      if (!res) return;
      const file = new File([res.blob], res.filename, { type: res.mimeType });
      await this.handleImportFiles([file]);
      $('converterDialog').close();
    });

    this.converter.checkCapabilities().then((caps) => {
      const badge = $('converterEngineBadge');
      if (badge) {
        badge.textContent = caps.serverFfmpeg && !window.AndroidBridge ? 'FFmpeg Studio' : 'Offline WAV DSP';
      }
    });
  }

  openFormatConverter(trackId = null) {
    this.convState.trackId = trackId || this.state.currentTrackId;
    this.convState.customFile = null;
    this.convState.lastResult = null;
    $('converterProgressWrap').hidden = true;
    $('converterResultCard').hidden = true;

    const track = this.state.tracks.find((t) => t.id === this.convState.trackId);
    $('converterSourceName').textContent = track
      ? `${track.title}${track.artist ? ` — ${track.artist}` : ''}`
      : this.i18n.getLang() === 'ar'
      ? 'اختر ملفاً من جهازك'
      : 'Pick a file from your device';

    this.renderConverterFormats();
    $('converterDialog').showModal();
  }

  renderConverterFormats() {
    const grid = $('converterFormatsGrid');
    if (!grid) return;
    const isAr = this.i18n.getLang() === 'ar';
    const list = this.convState.category === 'video' ? VIDEO_OUTPUT_FORMATS : AUDIO_OUTPUT_FORMATS;
    if (!list.some((f) => f.id === this.convState.format)) {
      this.convState.format = list[0].id;
    }

    grid.innerHTML = list
      .map(
        (fmt) => `
        <button type="button" class="format-card-btn ${fmt.id === this.convState.format ? 'active' : ''}" data-conv-fmt="${fmt.id}">
          <strong>.${fmt.label}</strong>
          <small>${escapeHtml(isAr ? fmt.descAr : fmt.descEn)}</small>
        </button>
      `
      )
      .join('');

    grid.querySelectorAll('[data-conv-fmt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.convState.format = btn.dataset.convFmt;
        grid.querySelectorAll('[data-conv-fmt]').forEach((b) => b.classList.toggle('active', b === btn));
      });
    });
  }

  async runFormatConversion() {
    const isAr = this.i18n.getLang() === 'ar';
    const track = this.state.tracks.find((t) => t.id === this.convState.trackId);
    let file = this.convState.customFile;
    let sourceUrl = null;
    let baseName = file?.name || track?.title || 'MS_Studio_AI_Media';

    if (!file) {
      if (!track) {
        this.showToast(isAr ? 'اختر مقطعاً أو ملفاً للتحويل أولاً' : 'Please select a track or file first', 'warning');
        return;
      }
      if (track.blob instanceof Blob || track.file instanceof Blob) {
        file = track.blob || track.file;
      } else {
        sourceUrl = await this.resolveTrackUrl(track);
      }
    }

    const startBtn = $('converterStartBtn');
    startBtn.disabled = true;
    $('converterProgressWrap').hidden = false;
    $('converterResultCard').hidden = true;
    $('converterStatusText').textContent = isAr
      ? `جارٍ التحويل إلى ${this.convState.format.toUpperCase()}...`
      : `Converting to ${this.convState.format.toUpperCase()}...`;
    $('converterProgressBar').style.width = '15%';
    $('converterProgressPct').textContent = '15%';

    try {
      const result = await this.converter.convert({
        file,
        sourceUrl,
        baseName,
        targetFormat: this.convState.format,
        bitrate: $('converterBitrateSelect').value,
        sampleRate: $('converterSampleRateSelect').value,
        channels: $('converterChannelsSelect').value,
        resolution: $('converterResSelect').value,
        onProgress: (pct) => {
          $('converterProgressBar').style.width = `${pct}%`;
          $('converterProgressPct').textContent = `${pct}%`;
        },
      });

      this.convState.lastResult = result;
      $('converterStatusText').textContent = isAr ? 'اكتمل التحويل بنجاح ✓' : 'Conversion completed ✓';
      $('converterResultFilename').textContent = result.filename;
      const sizeKb = result.size < 1024 * 1024
        ? `${(result.size / 1024).toFixed(1)} KB`
        : `${(result.size / (1024 * 1024)).toFixed(2)} MB`;
      $('converterResultMeta').textContent = `${result.format.toUpperCase()} · ${sizeKb} · ${result.engine}`;
      $('converterResultCard').hidden = false;
      this.showToast(isAr ? `✨ تم التحويل إلى ${result.format.toUpperCase()} بنجاح` : `✨ Converted to ${result.format.toUpperCase()}`, 'success');
    } catch (err) {
      console.error('Conversion error:', err);
      $('converterStatusText').textContent = isAr ? 'فشل التحويل' : 'Conversion failed';
      this.showToast(err?.message || this.i18n.t('toastError'), 'error');
    } finally {
      startBtn.disabled = false;
    }
  }

  updateDynamicLabels() {
    const isAr = this.i18n.getLang() === 'ar';
    document.title = isAr
      ? 'MS Studio AI — مشغّل الموسيقى والفيديو بالذكاء الاصطناعي'
      : 'MS Studio AI — Smart Offline Music & Video Player';
    if ($('backSubViewLabel')) $('backSubViewLabel').textContent = isAr ? 'رجوع' : 'Back';
    if ($('tabLabelCover')) $('tabLabelCover').textContent = isAr ? 'الغلاف' : 'Cover';
    if ($('tabLabelViz')) $('tabLabelViz').textContent = isAr ? 'مؤثرات' : 'Visuals';
    if ($('tabLabelLyrics')) $('tabLabelLyrics').textContent = isAr ? 'كلمات' : 'Lyrics';
    if ($('mobileNavPlayerLbl')) $('mobileNavPlayerLbl').textContent = isAr ? 'المشغّل' : 'Player';
    if ($('sidebarAiLabel')) $('sidebarAiLabel').textContent = isAr ? 'استوديو الذكاء الاصطناعي' : 'AI Studio';
    if ($('sidebarConverterLabel')) $('sidebarConverterLabel').textContent = isAr ? 'محوّل الصيغ (صوت / فيديو)' : 'Format Converter';
    if ($('converterModalTitleText')) $('converterModalTitleText').textContent = isAr ? 'محوّل صيغ الصوت والفيديو' : 'Audio & Video Format Converter';
    if ($('converterSourceHint')) $('converterSourceHint').textContent = isAr ? 'الملف المحدد للتحويل' : 'Selected source media';
    if ($('converterPickFileLbl')) $('converterPickFileLbl').textContent = isAr ? 'اختر ملف من الجهاز' : 'Choose File';
    if ($('convCatAudioLbl')) $('convCatAudioLbl').textContent = isAr ? 'تحويل لصوت / استخراج صوت' : 'Convert / Extract Audio';
    if ($('convCatVideoLbl')) $('convCatVideoLbl').textContent = isAr ? 'تحويل لفيديو / إنشاء MV' : 'Convert Video / Create MV';
    if ($('convStartLbl')) $('convStartLbl').textContent = isAr ? 'بدء التحويل الآن' : 'Convert Now';
    if ($('convDownloadLbl')) $('convDownloadLbl').textContent = isAr ? 'تنزيل الملف' : 'Download';
    if ($('convAddLibLbl')) $('convAddLibLbl').textContent = isAr ? 'إضافة للمكتبة' : 'Add to Library';
    if ($('headerAiLabel')) $('headerAiLabel').textContent = isAr ? 'ذكاء اصطناعي' : 'AI Studio';
    if ($('sidebarApkLabel')) $('sidebarApkLabel').textContent = isAr ? 'تحميل تطبيق أندرويد (APK)' : 'Download Android APK';
    if ($('sidebarAndroidScanLabel')) $('sidebarAndroidScanLabel').textContent = isAr ? 'مسح أغاني الهاتف' : 'Scan Phone Music';
    if ($('aiModalTitleText')) $('aiModalTitleText').textContent = isAr ? 'MS Studio AI — استوديو الذكاء الاصطناعي' : 'MS Studio AI Studio';
    if ($('aiTabDjLabel')) $('aiTabDjLabel').textContent = isAr ? 'مساعد DJ الذكي' : 'AI DJ Chat';
    if ($('aiTabMasterLabel')) $('aiTabMasterLabel').textContent = isAr ? 'ماسترينغ الصوت' : 'Auto-Master';
    if ($('aiTabVocalLabel')) $('aiTabVocalLabel').textContent = isAr ? 'عزل الصوت' : 'Vocal AI';
    if ($('aiTabLyricsLabel')) $('aiTabLyricsLabel').textContent = isAr ? 'كلمات ذكية' : 'AI Lyrics';
    if ($('aiSendLabel')) $('aiSendLabel').textContent = isAr ? 'تنفيذ' : 'Run AI';
    if ($('aiTranslateQuickLabel')) $('aiTranslateQuickLabel').textContent = isAr ? 'ترجمة AI' : 'AI Translate';
    if ($('aiApplyMasterLabel')) $('aiApplyMasterLabel').textContent = isAr ? 'تطبيق الماسترينغ الذكي على المعادل فوراً' : 'Apply AI Auto-Master to 10-Band EQ';
    if ($('aiAnalyzeBtnLabel')) $('aiAnalyzeBtnLabel').textContent = isAr ? 'تحليل الصوت' : 'Analyze Audio';
    if ($('vocalNormalLbl')) $('vocalNormalLbl').textContent = isAr ? 'صوت عادي' : 'Normal';
    if ($('vocalKaraokeLbl')) $('vocalKaraokeLbl').textContent = isAr ? 'كاريوكي (عزل المغني)' : 'Karaoke (No Vocals)';
    if ($('vocalFocusLbl')) $('vocalFocusLbl').textContent = isAr ? 'إبراز الغناء' : 'Vocal Focus';
    if ($('vocalIntensityLabel')) $('vocalIntensityLabel').textContent = isAr ? 'شدة المعالجة الذكية' : 'AI Isolation Strength';
    this.buildEqualizerUI();
    this.updateCounts();
  }

  showToast(message, type = 'info') {
    const container = $('toastContainer');
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(8px)';
      setTimeout(() => toast.remove(), 250);
    }, 2800);
  }

  registerServiceWorker() {
    if ('serviceWorker' in navigator && !window.AndroidBridge) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }
}

const app = new LarkPulseApp();
app.init().catch((err) => console.error('LarkPulse init failed:', err));
