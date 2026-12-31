/**
 * LarkPulse Web Audio DSP Engine
 * 10-band Parametric Peaking EQ, Bass Boost (85Hz lowshelf), Procedural 3D Stereo Reverb,
 * 300% Volume Booster with DynamicsCompressor anti-clipping, AnalyserNode, Crossfade,
 * A-B Loop, and Media Session integration for both <audio> and <video> elements.
 */

export const EQ_FREQUENCIES = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

export const EQ_PRESETS = {
  flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  pop: [-1, 2, 4, 5, 3, 0, -1, 1, 3, 4],
  rock: [5, 4, 2, 0, -1, 1, 3, 4, 5, 5],
  jazz: [3, 2, 1, 2, -1, -1, 0, 2, 3, 4],
  classical: [4, 3, 2, 1, -1, -1, 0, 2, 4, 5],
  bass: [9, 8, 6, 3, 0, -1, -1, 0, 1, 2],
  vocal: [-3, -2, -1, 2, 5, 6, 5, 2, 0, -1],
  arabic: [4, 3, 1, 2, 4, 5, 3, 4, 5, 3],
  electronic: [6, 5, 2, 0, -2, 1, 3, 5, 6, 5],
  hiphop: [7, 6, 3, 1, -1, -1, 1, 2, 3, 4],
};

const SUPPORTED_EVENTS = new Set([
  'timeupdate',
  'ended',
  'play',
  'pause',
  'loadedmetadata',
  'error',
  'abloop',
]);

function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

export class AudioEngine {
  constructor({ audioEl, videoEl } = {}) {
    this.audioEl = audioEl || null;
    this.videoEl = videoEl || null;
    this.activeEl = this.audioEl || this.videoEl;
    this.isVideoMode = false;

    // Web Audio nodes (lazily initialized on first user gesture)
    this.ctx = null;
    this.initialized = false;
    this.audioSource = null;
    this.videoSource = null;
    this.inputBus = null;
    this.eqFilters = [];
    this.bassFilter = null;
    this.reverbNode = null;
    this.dryGain = null;
    this.wetGain = null;
    this.reverbMerge = null;
    this.crossfadeGain = null;
    this.masterGain = null;
    this.compressor = null;
    this.analyser = null;

    // DSP & playback state (preserved before and after initContext)
    this.eqGains = new Array(EQ_FREQUENCIES.length).fill(0);
    this.bassBoostPercent = 0; // 0..100 -> 0..14 dB
    this.reverbPercent = 0; // 0..100
    this.volume = 1.0; // 0..1
    this.boostPercent = 100; // 100..300
    this.playbackRate = 1.0; // 0.5..2.0
    this.crossfadeSec = 0;
    this.abLoop = { a: null, b: null };
    this.vocalMode = 'normal'; // 'normal' | 'karaoke' | 'vocal'
    this.vocalIntensity = 85; // 0..100

    // Crossfade tracking
    this._pendingCrossfadeIn = false;
    this._inEndFadeOut = false;

    // Event listeners
    this._listeners = new Map();
    for (const evt of SUPPORTED_EVENTS) {
      this._listeners.set(evt, new Set());
    }

    this._bindMediaElement(this.audioEl);
    this._bindMediaElement(this.videoEl);
    this._applyFallbackElementVolume();
  }

  _bindMediaElement(el) {
    if (!el) return;

    try {
      if ('preservesPitch' in el) el.preservesPitch = true;
      else if ('webkitPreservesPitch' in el) el.webkitPreservesPitch = true;
    } catch {
      // Ignore if browser disallows setting pitch preservation
    }

    el.addEventListener('timeupdate', (e) => {
      if (el !== this.activeEl) return;

      const currentTime = el.currentTime || 0;
      const duration = Number.isFinite(el.duration) ? el.duration : 0;

      // Automatic A-B loop seek-back
      if (
        this.abLoop.a !== null &&
        this.abLoop.b !== null &&
        this.abLoop.b > this.abLoop.a + 0.05 &&
        currentTime >= this.abLoop.b
      ) {
        el.currentTime = this.abLoop.a;
        this._emit('abloop', {
          a: this.abLoop.a,
          b: this.abLoop.b,
          looped: true,
        });
      }

      // Smooth end-of-track crossfade ramp-down when crossfadeSec > 0
      if (
        this.ctx &&
        this.crossfadeGain &&
        this.crossfadeSec > 0 &&
        duration > this.crossfadeSec + 1.5 &&
        !el.paused
      ) {
        const remaining = duration - currentTime;
        if (remaining <= this.crossfadeSec && remaining > 0) {
          this._inEndFadeOut = true;
          const fadeRatio = clamp(remaining / this.crossfadeSec, 0.01, 1);
          this.crossfadeGain.gain.setTargetAtTime(fadeRatio, this.ctx.currentTime, 0.08);
        } else if (this._inEndFadeOut && remaining > this.crossfadeSec) {
          this._inEndFadeOut = false;
          this.crossfadeGain.gain.setTargetAtTime(1.0, this.ctx.currentTime, 0.04);
        }
      }

      this._emit('timeupdate', {
        currentTime: el.currentTime || 0,
        duration,
        event: e,
      });
    });

    el.addEventListener('ended', (e) => {
      if (el !== this.activeEl) return;
      this._inEndFadeOut = false;
      this._emit('ended', { event: e });
    });

    el.addEventListener('play', (e) => {
      if (el !== this.activeEl) return;
      this._updateMediaSessionPlaybackState('playing');
      this._emit('play', { event: e });
    });

    el.addEventListener('pause', (e) => {
      if (el !== this.activeEl) return;
      this._updateMediaSessionPlaybackState('paused');
      this._emit('pause', { event: e });
    });

    el.addEventListener('loadedmetadata', (e) => {
      if (el !== this.activeEl) return;
      el.playbackRate = this.playbackRate;
      this._emit('loadedmetadata', {
        duration: Number.isFinite(el.duration) ? el.duration : 0,
        event: e,
      });
    });

    el.addEventListener('error', (e) => {
      if (el !== this.activeEl) return;
      this._emit('error', {
        error: el.error || null,
        event: e,
      });
    });
  }

  /**
   * Lazily initializes the Web Audio API DSP graph on first user gesture.
   * Safe to call multiple times.
   */
  initContext() {
    if (this.initialized && this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    const AudioCtx =
      typeof window !== 'undefined'
        ? window.AudioContext || window.webkitAudioContext
        : null;
    if (!AudioCtx) return null;

    // Use 'playback' latencyHint so Android WebView allocates a spacious glitch-free audio buffer (zero crackling/buzz)
    let ctx;
    try {
      ctx = new AudioCtx({ latencyHint: 'playback' });
    } catch {
      ctx = new AudioCtx();
    }
    this.ctx = ctx;

    // Merge bus for both <audio> and <video> elements
    this.inputBus = ctx.createGain();
    this.inputBus.gain.value = 1.0;

    if (this.audioEl && !this.audioSource) {
      try {
        this.audioSource = ctx.createMediaElementSource(this.audioEl);
        this.audioSource.connect(this.inputBus);
      } catch {
        // Element may already be bound in an edge case
      }
    }

    if (this.videoEl && !this.videoSource) {
      try {
        this.videoSource = ctx.createMediaElementSource(this.videoEl);
        this.videoSource.connect(this.inputBus);
      } catch {
        // Element may already be bound in an edge case
      }
    }

    // 10-band Peaking EQ (Q = 1.4)
    this.eqFilters = EQ_FREQUENCIES.map((freq, idx) => {
      const filter = ctx.createBiquadFilter();
      filter.type = 'peaking';
      filter.frequency.value = freq;
      filter.Q.value = 1.4;
      filter.gain.value = this.eqGains[idx];
      return filter;
    });

    let chainTail = this.inputBus;
    for (const eqNode of this.eqFilters) {
      chainTail.connect(eqNode);
      chainTail = eqNode;
    }

    // Bass Boost: 85Hz lowshelf (0..14 dB)
    this.bassFilter = ctx.createBiquadFilter();
    this.bassFilter.type = 'lowshelf';
    this.bassFilter.frequency.value = 85;
    this.bassFilter.gain.value = (this.bassBoostPercent / 100) * 14;
    chainTail.connect(this.bassFilter);

    // Dry / Wet 3D Stereo Reverb — TRUE BYPASS when reverbPercent === 0 (zero mobile CPU load!)
    this.dryGain = ctx.createGain();
    this.dryGain.gain.value = 1.0;
    this.wetGain = ctx.createGain();
    this.wetGain.gain.value = 0.0;
    this.reverbMerge = ctx.createGain();
    this.reverbNode = null;
    this._reverbConnected = false;

    this.bassFilter.connect(this.dryGain);
    this.dryGain.connect(this.reverbMerge);

    // AI Vocal Processor — TRUE BYPASS when vocalMode === 'normal' (zero phase artifacts or CPU load!)
    this.vocalNormalGain = ctx.createGain();
    this.vocalNormalGain.gain.value = 1.0;
    this.vocalKaraokeGain = ctx.createGain();
    this.vocalKaraokeGain.gain.value = 0.0;
    this.vocalFocusGain = ctx.createGain();
    this.vocalFocusGain.gain.value = 0.0;
    this.vocalOutMerge = ctx.createGain();
    this._vocalFxConnected = false;

    this.reverbMerge.connect(this.vocalNormalGain);
    this.vocalNormalGain.connect(this.vocalOutMerge);

    // Crossfade Gain (isolated from user volume/boost)
    this.crossfadeGain = ctx.createGain();
    this.crossfadeGain.gain.value = 1.0;

    // Master Volume + Clean Boost Stage
    this.masterGain = ctx.createGain();

    // Smooth, non-pumping Mastering Limiter (250ms smooth release eliminates any fluttering/vibrations)
    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -3.0;
    this.compressor.knee.value = 14;
    this.compressor.ratio.value = 8;
    this.compressor.attack.value = 0.006;
    this.compressor.release.value = 0.25;

    // Real-time AnalyserNode (fftSize = 512, smoothingTimeConstant = 0.82)
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 512;
    this.analyser.smoothingTimeConstant = 0.82;

    // Clean audiophile signal path (zero unnecessary coloring filters)
    this.vocalOutMerge.connect(this.crossfadeGain);
    this.crossfadeGain.connect(this.masterGain);
    this.masterGain.connect(this.compressor);
    this.compressor.connect(this.analyser);
    this.analyser.connect(ctx.destination);

    // Keep raw media elements at unity gain so masterGain handles full volume/boost smoothly
    if (this.audioEl) this.audioEl.volume = 1.0;
    if (this.videoEl) this.videoEl.volume = 1.0;

    this.initialized = true;
    this._applyReverbMix();
    this._applyVocalMix();
    this._applyMasterGain();

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  _ensureVocalFxBranches() {
    if (this._vocalFxConnected || !this.ctx) return;
    const ctx = this.ctx;

    // Branch B: Karaoke (L - R center vocal cancellation + <180Hz bass retention)
    const splitter = ctx.createChannelSplitter(2);
    const invertR = ctx.createGain();
    invertR.gain.value = -1;
    const sideSum = ctx.createGain();
    sideSum.gain.value = 0.85;
    const karaokeHp = ctx.createBiquadFilter();
    karaokeHp.type = 'highpass';
    karaokeHp.frequency.value = 160;
    const bassKeepLp = ctx.createBiquadFilter();
    bassKeepLp.type = 'lowpass';
    bassKeepLp.frequency.value = 180;
    const bassKeepGain = ctx.createGain();
    bassKeepGain.gain.value = 0.9;

    this.reverbMerge.connect(splitter);
    splitter.connect(sideSum, 0);
    splitter.connect(invertR, 1);
    invertR.connect(sideSum);
    sideSum.connect(karaokeHp);
    karaokeHp.connect(this.vocalKaraokeGain);
    this.reverbMerge.connect(bassKeepLp);
    bassKeepLp.connect(bassKeepGain);
    bassKeepGain.connect(this.vocalKaraokeGain);
    this.vocalKaraokeGain.connect(this.vocalOutMerge);

    // Branch C: Vocal Focus (260Hz-3800Hz human vocal presence filter)
    const vocalBp = ctx.createBiquadFilter();
    vocalBp.type = 'bandpass';
    vocalBp.frequency.value = 1350;
    vocalBp.Q.value = 0.65;
    const vocalBoost = ctx.createGain();
    vocalBoost.gain.value = 1.45;
    this.reverbMerge.connect(vocalBp);
    vocalBp.connect(vocalBoost);
    vocalBoost.connect(this.vocalFocusGain);
    this.vocalFocusGain.connect(this.vocalOutMerge);

    this._vocalFxConnected = true;
  }

  _applyVocalMix() {
    if (!this.ctx || !this.vocalNormalGain) return;
    const t = this.ctx.currentTime;
    const amt = clamp(this.vocalIntensity, 0, 100) / 100;
    if (this.vocalMode === 'karaoke') {
      this._ensureVocalFxBranches();
      this.vocalNormalGain.gain.setTargetAtTime(1 - amt * 0.92, t, 0.04);
      this.vocalKaraokeGain.gain.setTargetAtTime(amt * 1.1, t, 0.04);
      this.vocalFocusGain.gain.setTargetAtTime(0, t, 0.04);
    } else if (this.vocalMode === 'vocal') {
      this._ensureVocalFxBranches();
      this.vocalNormalGain.gain.setTargetAtTime(1 - amt * 0.85, t, 0.04);
      this.vocalKaraokeGain.gain.setTargetAtTime(0, t, 0.04);
      this.vocalFocusGain.gain.setTargetAtTime(amt * 1.1, t, 0.04);
    } else {
      this.vocalNormalGain.gain.setTargetAtTime(1, t, 0.04);
      this.vocalKaraokeGain.gain.setTargetAtTime(0, t, 0.04);
      this.vocalFocusGain.gain.setTargetAtTime(0, t, 0.04);
    }
  }

  setVocalMode(mode = 'normal', intensity = this.vocalIntensity) {
    const valid = ['normal', 'karaoke', 'vocal'].includes(mode) ? mode : 'normal';
    this.vocalMode = valid;
    this.vocalIntensity = clamp(Number(intensity) || 0, 0, 100);
    this._applyVocalMix();
    return this.getVocalMode();
  }

  getVocalMode() {
    return { mode: this.vocalMode, intensity: this.vocalIntensity };
  }

  /**
   * Procedurally generates a lush stereo impulse response for the 3D Reverb ConvolverNode.
   */
  _createReverbImpulse(ctx, durationSec = 2.2, decay = 2.6) {
    const sampleRate = ctx.sampleRate || 44100;
    const length = Math.floor(sampleRate * durationSec);
    const impulse = ctx.createBuffer(2, length, sampleRate);
    const preDelaySamples = Math.floor(sampleRate * 0.014);

    // Deterministic PRNG for consistent acoustic character
    let seed = 0x517cc1b7;
    const nextNoise = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return (seed / 0xffffffff) * 2 - 1;
    };

    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      let lp = 0;
      const damp = ch === 0 ? 0.36 : 0.33; // Slight L/R stereo decorrelation

      for (let i = 0; i < length; i++) {
        if (i < preDelaySamples) {
          data[i] = 0;
          continue;
        }
        const progress = (i - preDelaySamples) / (length - preDelaySamples);
        const env = Math.pow(1 - progress, decay);
        const white = nextNoise();
        // Smooth one-pole lowpass damping for warm hall reflections
        lp += damp * (white - lp);
        data[i] = lp * env;
      }

      // Subtle early reflection taps for 3D spatial depth
      const taps = ch === 0 ? [0.022, 0.039, 0.061] : [0.027, 0.045, 0.068];
      taps.forEach((sec, idx) => {
        const pos = Math.floor(sec * sampleRate);
        if (pos < length) {
          data[pos] += (idx % 2 === 0 ? 1 : -1) * (0.28 / (idx + 1));
        }
      });
    }

    return impulse;
  }

  _applyFallbackElementVolume() {
    if (this.initialized) return;
    const v = clamp(this.volume, 0, 1);
    if (this.audioEl) this.audioEl.volume = v;
    if (this.videoEl) this.videoEl.volume = v;
  }

  _applyMasterGain() {
    // Clean, distortion-free gain staging (1.15x at 100% = pure loud headroom without pumping; scales smoothly up to 2.65x at 300%)
    const vol = clamp(this.volume, 0, 1);
    const boost = clamp(this.boostPercent, 100, 300);
    const boostFactor = boost <= 100 ? 1.15 : 1.15 + ((boost - 100) / 200) * 1.5;
    const linearGain = vol * boostFactor;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(linearGain, this.ctx.currentTime, 0.02);
    } else {
      this._applyFallbackElementVolume();
    }
  }

  _applyReverbMix() {
    if (!this.ctx || !this.dryGain || !this.wetGain) return;
    const norm = clamp(this.reverbPercent, 0, 100) / 100;
    const now = this.ctx.currentTime;

    if (norm <= 0.001) {
      this.dryGain.gain.setTargetAtTime(1.0, now, 0.025);
      this.wetGain.gain.setTargetAtTime(0.0, now, 0.025);
      if (this._reverbConnected && this.reverbNode) {
        try {
          this.bassFilter.disconnect(this.reverbNode);
          this.reverbNode.disconnect(this.wetGain);
          this.wetGain.disconnect(this.reverbMerge);
        } catch {}
        this._reverbConnected = false;
      }
      return;
    }

    if (!this.reverbNode) {
      this.reverbNode = this.ctx.createConvolver();
      this.reverbNode.buffer = this._createReverbImpulse(this.ctx, 1.6, 2.8);
    }
    if (!this._reverbConnected) {
      this.bassFilter.connect(this.reverbNode);
      this.reverbNode.connect(this.wetGain);
      this.wetGain.connect(this.reverbMerge);
      this._reverbConnected = true;
    }

    const wet = norm * 0.65;
    const dry = 1 - norm * 0.3;
    this.dryGain.gain.setTargetAtTime(dry, now, 0.025);
    this.wetGain.gain.setTargetAtTime(wet, now, 0.025);
  }

  /**
   * Loads a new audio or video source URL. Supports smooth crossfade ramp down/up
   * when crossfadeSec > 0 and switching between tracks.
   */
  loadSource(url, isVideo = false) {
    const wasPlaying = this.isPlaying();
    const targetEl = isVideo && this.videoEl ? this.videoEl : this.audioEl || this.videoEl;
    if (!targetEl) return;

    // Pause inactive media element if switching modes
    const otherEl = targetEl === this.audioEl ? this.videoEl : this.audioEl;
    if (otherEl && !otherEl.paused) {
      otherEl.pause();
    }

    // Reset A-B loop when switching sources
    if (this.abLoop.a !== null || this.abLoop.b !== null) {
      this.clearABLoop();
    }

    this._inEndFadeOut = false;

    // Prepare click-free crossfade transition
    if (this.crossfadeSec > 0 && (wasPlaying || this._inEndFadeOut)) {
      this._pendingCrossfadeIn = true;
      if (this.ctx && this.crossfadeGain) {
        const now = this.ctx.currentTime;
        this.crossfadeGain.gain.cancelScheduledValues(now);
        this.crossfadeGain.gain.setTargetAtTime(0.01, now, 0.02);
      }
    } else {
      this._pendingCrossfadeIn = false;
      if (this.ctx && this.crossfadeGain) {
        const now = this.ctx.currentTime;
        this.crossfadeGain.gain.cancelScheduledValues(now);
        this.crossfadeGain.gain.setValueAtTime(1.0, now);
      }
    }

    this.isVideoMode = Boolean(isVideo && this.videoEl);
    this.activeEl = targetEl;

    if (typeof url === 'string' && !url.startsWith('blob:') && !url.startsWith('data:')) {
      try {
        targetEl.crossOrigin = 'anonymous';
      } catch {
        // Ignore
      }
    }

    targetEl.src = url || '';
    targetEl.playbackRate = this.playbackRate;
    targetEl.load();
  }

  async play() {
    if (!this.activeEl) return;
    this.initContext();

    if (this.ctx && this.ctx.state === 'suspended') {
      await this.ctx.resume().catch(() => {});
    }

    if (this.ctx && this.crossfadeGain) {
      const now = this.ctx.currentTime;
      this.crossfadeGain.gain.cancelScheduledValues(now);

      if (this._pendingCrossfadeIn && this.crossfadeSec > 0) {
        this._pendingCrossfadeIn = false;
        const rampDur = clamp(this.crossfadeSec, 0.25, 10);
        this.crossfadeGain.gain.setValueAtTime(0.01, now);
        this.crossfadeGain.gain.linearRampToValueAtTime(1.0, now + rampDur);
      } else {
        this.crossfadeGain.gain.setTargetAtTime(1.0, now, 0.02);
      }
    }

    return this.activeEl.play();
  }

  pause() {
    if (!this.activeEl) return;
    this.activeEl.pause();
  }

  togglePlay() {
    if (this.isPlaying()) {
      this.pause();
      return Promise.resolve(false);
    }
    return this.play().then(() => true);
  }

  seek(seconds) {
    if (!this.activeEl || !Number.isFinite(seconds)) return;
    const duration = this.getDuration();
    const target = duration > 0 ? clamp(seconds, 0, duration) : Math.max(0, seconds);
    this.activeEl.currentTime = target;

    // Restore full crossfade gain if user seeks back out of end fadeout
    if (this._inEndFadeOut && this.ctx && this.crossfadeGain) {
      this._inEndFadeOut = false;
      this.crossfadeGain.gain.setTargetAtTime(1.0, this.ctx.currentTime, 0.03);
    }
  }

  setVolume(vol) {
    if (!Number.isFinite(vol)) return;
    this.volume = clamp(vol, 0, 1);
    this._applyMasterGain();
  }

  setBoost(percent) {
    if (!Number.isFinite(percent)) return;
    this.boostPercent = clamp(percent, 100, 300);
    this._applyMasterGain();
  }

  setPlaybackRate(rate) {
    if (!Number.isFinite(rate)) return;
    this.playbackRate = clamp(rate, 0.5, 2.0);
    if (this.audioEl) this.audioEl.playbackRate = this.playbackRate;
    if (this.videoEl) this.videoEl.playbackRate = this.playbackRate;
  }

  setEqBand(index, db) {
    if (index < 0 || index >= EQ_FREQUENCIES.length || !Number.isFinite(db)) return;
    const clampedDb = clamp(db, -12, 12);
    this.eqGains[index] = clampedDb;
    if (this.ctx && this.eqFilters[index]) {
      this.eqFilters[index].gain.setTargetAtTime(clampedDb, this.ctx.currentTime, 0.02);
    }
  }

  getEqBands() {
    return [...this.eqGains];
  }

  applyEqPreset(key) {
    const preset = EQ_PRESETS[key];
    if (!preset) return this.getEqBands();
    preset.forEach((db, i) => this.setEqBand(i, db));
    return [...preset];
  }

  setBassBoost(percent) {
    if (!Number.isFinite(percent)) return;
    this.bassBoostPercent = clamp(percent, 0, 100);
    const db = (this.bassBoostPercent / 100) * 14;
    if (this.ctx && this.bassFilter) {
      this.bassFilter.gain.setTargetAtTime(db, this.ctx.currentTime, 0.025);
    }
  }

  setReverb(percent) {
    if (!Number.isFinite(percent)) return;
    this.reverbPercent = clamp(percent, 0, 100);
    this._applyReverbMix();
  }

  setCrossfade(seconds) {
    if (!Number.isFinite(seconds)) return;
    this.crossfadeSec = clamp(seconds, 0, 12);
  }

  setABLoop(a, b) {
    let pointA = Number.isFinite(a) ? Math.max(0, a) : null;
    let pointB = Number.isFinite(b) ? Math.max(0, b) : null;

    if (pointA !== null && pointB !== null && pointB < pointA) {
      [pointA, pointB] = [pointB, pointA];
    }

    this.abLoop = { a: pointA, b: pointB };
    this._emit('abloop', { a: pointA, b: pointB, looped: false });
  }

  clearABLoop() {
    this.abLoop = { a: null, b: null };
    this._emit('abloop', { a: null, b: null, looped: false });
  }

  getABLoop() {
    return { ...this.abLoop };
  }

  getFrequencyData(uint8Arr) {
    if (!this.analyser) {
      const out = uint8Arr || new Uint8Array(256);
      out.fill(0);
      return out;
    }
    const out = uint8Arr || new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteFrequencyData(out);
    return out;
  }

  getTimeDomainData(uint8Arr) {
    if (!this.analyser) {
      const out = uint8Arr || new Uint8Array(512);
      out.fill(128);
      return out;
    }
    const out = uint8Arr || new Uint8Array(this.analyser.fftSize);
    this.analyser.getByteTimeDomainData(out);
    return out;
  }

  getCurrentTime() {
    return this.activeEl ? this.activeEl.currentTime || 0 : 0;
  }

  getDuration() {
    if (!this.activeEl) return 0;
    const d = this.activeEl.duration;
    return Number.isFinite(d) ? d : 0;
  }

  isPlaying() {
    return Boolean(this.activeEl && !this.activeEl.paused && !this.activeEl.ended);
  }

  getActiveElement() {
    return this.activeEl;
  }

  _updateMediaSessionPlaybackState(state) {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.playbackState = state;
    } catch {
      // Ignore unsupported environments
    }
  }

  updateMediaSession(track, handlers = {}) {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;

    if (track && typeof MediaMetadata !== 'undefined') {
      const artwork = track.cover
        ? [
            {
              src: track.cover,
              sizes: '512x512',
              type: track.cover.startsWith('data:image/svg+xml')
                ? 'image/svg+xml'
                : 'image/png',
            },
          ]
        : [];

      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: track.title || 'LarkPulse Track',
          artist: track.artist || 'Unknown Artist',
          album: track.album || 'LarkPulse',
          artwork,
        });
      } catch {
        // Ignore metadata construction issues
      }
    }

    this._updateMediaSessionPlaybackState(this.isPlaying() ? 'playing' : 'paused');

    const actionMap = {
      play: handlers.play || (() => this.play().catch(() => {})),
      pause: handlers.pause || (() => this.pause()),
      previoustrack: handlers.previoustrack || handlers.prev || null,
      nexttrack: handlers.nexttrack || handlers.next || null,
      seekbackward:
        handlers.seekbackward ||
        ((details) => this.seek(this.getCurrentTime() - (details?.seekOffset || 10))),
      seekforward:
        handlers.seekforward ||
        ((details) => this.seek(this.getCurrentTime() + (details?.seekOffset || 10))),
      seekto:
        handlers.seekto ||
        ((details) => {
          if (details && Number.isFinite(details.seekTime)) {
            this.seek(details.seekTime);
          }
        }),
      stop: handlers.stop || (() => this.pause()),
    };

    for (const [action, fn] of Object.entries(actionMap)) {
      try {
        navigator.mediaSession.setActionHandler(action, fn || null);
      } catch {
        // Some browsers do not support every MediaSession action
      }
    }

    if (typeof navigator.mediaSession.setPositionState === 'function') {
      const duration = this.getDuration();
      const position = clamp(this.getCurrentTime(), 0, duration || 0);
      if (duration > 0) {
        try {
          navigator.mediaSession.setPositionState({
            duration,
            playbackRate: this.playbackRate,
            position,
          });
        } catch {
          // Ignore invalid state errors
        }
      }
    }
  }

  on(event, cb) {
    if (!SUPPORTED_EVENTS.has(event) || typeof cb !== 'function') {
      return () => {};
    }
    const set = this._listeners.get(event);
    set.add(cb);
    return () => set.delete(cb);
  }

  _emit(event, payload) {
    const set = this._listeners.get(event);
    if (!set) return;
    for (const cb of set) {
      try {
        cb(payload);
      } catch (err) {
        console.error(`[AudioEngine] listener error on "${event}":`, err);
      }
    }
  }
}
