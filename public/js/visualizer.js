/**
 * LarkPulse Audio Visualizer
 * Smooth 60fps Canvas 2D audio visualizer with 4 Lark Player-inspired modes:
 * - harmony: Concentric pulsing radial spectrum ring with bass-reactive harmonic particles
 * - bounce: Grounded rounded vertical frequency bars with reflection & falling peak-hold caps
 * - rise: Multi-layered smooth Bezier mountain spectrum waves with additive glow
 * - flow: Fluid oscillating waveform aurora ribbons driven by time-domain + bass energy
 */

export const VISUALIZER_MODES = ['harmony', 'bounce', 'rise', 'flow'];

const DEFAULT_COLORS = {
  primary: '#ff6b35',
  secondary: '#8b5cf6',
  accent: '#06b6d4',
};

/**
 * Parse a hex (#rgb / #rrggbb) or rgb(...) color string into an [r, g, b] tuple.
 * @param {string} color
 * @param {[number, number, number]} fallback
 * @returns {[number, number, number]}
 */
function parseColorToRgb(color, fallback = [255, 107, 53]) {
  if (typeof color !== 'string') return [...fallback];
  const trimmed = color.trim();

  if (trimmed.startsWith('#')) {
    let hex = trimmed.slice(1);
    if (hex.length === 3) {
      hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
    }
    if (hex.length >= 6) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
        return [r, g, b];
      }
    }
  }

  const rgbMatch = trimmed.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgbMatch) {
    return [
      Math.min(255, Math.max(0, Number(rgbMatch[1]))),
      Math.min(255, Math.max(0, Number(rgbMatch[2]))),
      Math.min(255, Math.max(0, Number(rgbMatch[3]))),
    ];
  }

  return [...fallback];
}

/**
 * Format an [r, g, b] tuple into an rgba() CSS string.
 * @param {[number, number, number]} rgb
 * @param {number} alpha
 * @returns {string}
 */
function rgba(rgb, alpha = 1) {
  return `rgba(${Math.round(rgb[0])}, ${Math.round(rgb[1])}, ${Math.round(rgb[2])}, ${Math.max(0, Math.min(1, alpha))})`;
}

/**
 * Linearly interpolate between two RGB tuples.
 * @param {[number, number, number]} a
 * @param {[number, number, number]} b
 * @param {number} t
 * @returns {[number, number, number]}
 */
function lerpRgb(a, b, t) {
  const clamped = Math.max(0, Math.min(1, t));
  return [
    a[0] + (b[0] - a[0]) * clamped,
    a[1] + (b[1] - a[1]) * clamped,
    a[2] + (b[2] - a[2]) * clamped,
  ];
}

/**
 * Draw a rounded rectangle path compatible across all browsers.
 */
function drawRoundedRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, radius);
  } else {
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }
}

export class AudioVisualizer {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{ getFrequencyData?: () => Uint8Array|null, getTimeDomainData?: () => Uint8Array|null, isPlaying?: boolean|(() => boolean) }} audioEngine
   */
  constructor(canvas, audioEngine) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d', { alpha: true }) : null;
    this.audioEngine = audioEngine || null;

    this.mode = 'harmony';
    this.width = 0;
    this.height = 0;
    this.dpr = 1;

    // Color state (current smoothly interpolates toward target)
    this._targetColors = {
      primary: parseColorToRgb(DEFAULT_COLORS.primary),
      secondary: parseColorToRgb(DEFAULT_COLORS.secondary),
      accent: parseColorToRgb(DEFAULT_COLORS.accent),
    };
    this._colors = {
      primary: [...this._targetColors.primary],
      secondary: [...this._targetColors.secondary],
      accent: [...this._targetColors.accent],
    };

    // Animation loop state
    this._running = false;
    this._rafId = null;
    this._lastTime = 0;
    this._phase = 0;
    this._activity = 0; // 0 = idle breathing, 1 = active audio
    this._bassSmooth = 0;
    this._midSmooth = 0;
    this._trebleSmooth = 0;
    this._prevBass = 0;
    this._beatPulse = 0;

    // Smoothed frequency spectrum (64 perceptual bands)
    this._bandCount = 64;
    this._smoothBands = new Float32Array(this._bandCount);

    // Bounce peak-hold state
    this._peaks = new Float32Array(this._bandCount);
    this._peakVelocities = new Float32Array(this._bandCount);
    this._peakHoldFrames = new Uint8Array(this._bandCount);

    // Harmony harmonic particles
    this._particles = Array.from({ length: 38 }, (_, i) => this._createParticle(i, 38));

    // Rise floating embers
    this._embers = Array.from({ length: 22 }, () => this._createEmber());

    // Reduced motion awareness
    this._reducedMotion = false;
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
      this._reducedMotion = mql.matches;
      this._onMotionChange = (e) => {
        this._reducedMotion = e.matches;
      };
      mql.addEventListener?.('change', this._onMotionChange);
      this._motionMql = mql;
    }

    // Automatic resize tracking
    this._resizeObserver = null;
    if (typeof ResizeObserver !== 'undefined' && this.canvas) {
      this._resizeObserver = new ResizeObserver(() => this.resize());
      this._resizeObserver.observe(this.canvas);
    }

    this._boundFrame = this._frame.bind(this);
    this.resize();
  }

  /**
   * Switch visualizer rendering mode.
   * @param {'harmony'|'bounce'|'rise'|'flow'} mode
   */
  setMode(mode) {
    if (VISUALIZER_MODES.includes(mode)) {
      this.mode = mode;
    }
  }

  /**
   * Get the active visualizer mode.
   * @returns {string}
   */
  getMode() {
    return this.mode;
  }

  /**
   * Update theme colors smoothly.
   * @param {{ primary?: string, secondary?: string, accent?: string }} colors
   */
  setColors({ primary, secondary, accent } = {}) {
    if (primary) {
      this._targetColors.primary = parseColorToRgb(primary, this._targetColors.primary);
    }
    if (secondary) {
      this._targetColors.secondary = parseColorToRgb(secondary, this._targetColors.secondary);
    }
    if (accent) {
      this._targetColors.accent = parseColorToRgb(accent, this._targetColors.accent);
    } else if (primary && secondary) {
      // Synthesize a luminous cyan-tinted third accent when only primary/secondary are provided
      const mixed = lerpRgb(this._targetColors.primary, this._targetColors.secondary, 0.5);
      this._targetColors.accent = [
        Math.min(255, Math.round(mixed[0] * 0.75 + 75)),
        Math.min(255, Math.round(mixed[1] * 0.85 + 95)),
        Math.min(255, Math.round(mixed[2] * 0.9 + 110)),
      ];
    }
  }

  /**
   * Resize canvas backing store to match CSS layout size and devicePixelRatio.
   */
  resize() {
    if (!this.canvas || !this.ctx) return;

    const rect = this.canvas.getBoundingClientRect();
    const cssWidth = Math.max(1, Math.round(rect.width || this.canvas.clientWidth || 320));
    const cssHeight = Math.max(1, Math.round(rect.height || this.canvas.clientHeight || 180));
    const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);

    if (
      this.width === cssWidth &&
      this.height === cssHeight &&
      this.dpr === dpr &&
      this.canvas.width === Math.round(cssWidth * dpr) &&
      this.canvas.height === Math.round(cssHeight * dpr)
    ) {
      return;
    }

    this.width = cssWidth;
    this.height = cssHeight;
    this.dpr = dpr;

    this.canvas.width = Math.round(cssWidth * dpr);
    this.canvas.height = Math.round(cssHeight * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /**
   * Start the 60fps render loop.
   */
  start() {
    if (this._running || !this.canvas || !this.ctx) return;
    this._running = true;
    this._lastTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.resize();
    this._rafId = requestAnimationFrame(this._boundFrame);
  }

  /**
   * Stop the render loop.
   */
  stop() {
    this._running = false;
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
  }

  /**
   * Clean up observers and animation frames.
   */
  destroy() {
    this.stop();
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
    if (this._motionMql && this._onMotionChange) {
      this._motionMql.removeEventListener?.('change', this._onMotionChange);
    }
  }

  _createParticle(index, total) {
    const baseAngle = (index / total) * Math.PI * 2;
    return {
      angle: baseAngle + (Math.random() - 0.5) * 0.2,
      radiusOffset: 0.96 + Math.random() * 0.45,
      speed: (0.004 + Math.random() * 0.008) * (index % 2 === 0 ? 1 : -1),
      radialVel: 0,
      size: 1.5 + Math.random() * 2.6,
      alpha: 0.35 + Math.random() * 0.55,
      colorSlot: index % 3,
    };
  }

  _createEmber() {
    return {
      x: Math.random(),
      y: 0.55 + Math.random() * 0.45,
      vy: 0.0012 + Math.random() * 0.0025,
      drift: (Math.random() - 0.5) * 0.001,
      size: 1.2 + Math.random() * 2.2,
      alpha: Math.random() * 0.65,
      colorSlot: Math.floor(Math.random() * 3),
    };
  }

  _getColorBySlot(slot) {
    if (slot === 0) return this._colors.primary;
    if (slot === 1) return this._colors.secondary;
    return this._colors.accent;
  }

  /**
   * Pull frequency & time-domain data from audioEngine and compute smooth metrics.
   */
  _sampleAudio(dt) {
    const freqData = this.audioEngine?.getFrequencyData?.() || null;
    const timeData = this.audioEngine?.getTimeDomainData?.() || null;

    let enginePlaying = null;
    if (this.audioEngine) {
      if (typeof this.audioEngine.isPlaying === 'function') {
        enginePlaying = Boolean(this.audioEngine.isPlaying());
      } else if (typeof this.audioEngine.isPlaying === 'boolean') {
        enginePlaying = this.audioEngine.isPlaying;
      }
    }

    let hasSignal = false;
    let rawBass = 0;
    let rawMid = 0;
    let rawTreble = 0;

    if (freqData && freqData.length > 0) {
      const len = freqData.length;
      // Only use up to ~75% of FFT spectrum where audible music lives
      const usableLen = Math.max(8, Math.floor(len * 0.78));

      // Compute logarithmic-ish perceptual mapping into _bandCount bands
      for (let i = 0; i < this._bandCount; i++) {
        const t0 = i / this._bandCount;
        const t1 = (i + 1) / this._bandCount;
        const start = Math.floor(Math.pow(t0, 1.55) * usableLen);
        const end = Math.max(start + 1, Math.floor(Math.pow(t1, 1.55) * usableLen));

        let sum = 0;
        let count = 0;
        for (let j = start; j < end && j < len; j++) {
          sum += freqData[j];
          count++;
        }
        const val = count > 0 ? sum / (count * 255) : 0;
        if (val > 0.015) hasSignal = true;

        const prev = this._smoothBands[i];
        const coeff = val > prev ? 0.42 : 0.16;
        this._smoothBands[i] = prev + (val - prev) * Math.min(1, coeff * dt * 60);
      }

      // Compute energy bands
      const bassEnd = Math.max(2, Math.floor(this._bandCount * 0.14));
      const midEnd = Math.max(bassEnd + 2, Math.floor(this._bandCount * 0.48));

      for (let i = 0; i < bassEnd; i++) rawBass += this._smoothBands[i];
      rawBass /= bassEnd;

      for (let i = bassEnd; i < midEnd; i++) rawMid += this._smoothBands[i];
      rawMid /= midEnd - bassEnd;

      for (let i = midEnd; i < this._bandCount; i++) rawTreble += this._smoothBands[i];
      rawTreble /= this._bandCount - midEnd;
    } else {
      // Smoothly decay bands if no frequency data
      for (let i = 0; i < this._bandCount; i++) {
        this._smoothBands[i] *= Math.pow(0.86, dt * 60);
      }
    }

    if (!hasSignal && timeData && timeData.length > 0) {
      for (let i = 0; i < timeData.length; i += 8) {
        if (Math.abs(timeData[i] - 128) > 2) {
          hasSignal = true;
          break;
        }
      }
    }

    const isActive = enginePlaying === false ? false : hasSignal;
    const targetActivity = isActive ? 1 : 0;
    this._activity += (targetActivity - this._activity) * Math.min(1, 0.07 * dt * 60);

    // Smooth energy trackers
    const smoothRate = Math.min(1, 0.2 * dt * 60);
    this._bassSmooth += (rawBass - this._bassSmooth) * smoothRate;
    this._midSmooth += (rawMid - this._midSmooth) * smoothRate;
    this._trebleSmooth += (rawTreble - this._trebleSmooth) * smoothRate;

    // Beat pulse detection on rising bass transients
    const bassDelta = rawBass - this._prevBass;
    if (isActive && bassDelta > 0.065 && rawBass > 0.34) {
      this._beatPulse = Math.min(1, this._beatPulse + bassDelta * 3.2);
    }
    this._beatPulse *= Math.pow(0.88, dt * 60);
    this._prevBass = rawBass;

    return { freqData, timeData };
  }

  _frame(now) {
    if (!this._running) return;
    this._rafId = requestAnimationFrame(this._boundFrame);

    const rawDt = (now - this._lastTime) / 1000;
    this._lastTime = now;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));

    const motionScale = this._reducedMotion ? 0.35 : 1;
    this._phase += dt * (1.25 + this._bassSmooth * 1.4) * motionScale;

    // Smoothly interpolate theme colors
    const colorStep = Math.min(1, 0.08 * dt * 60);
    this._colors.primary = lerpRgb(this._colors.primary, this._targetColors.primary, colorStep);
    this._colors.secondary = lerpRgb(this._colors.secondary, this._targetColors.secondary, colorStep);
    this._colors.accent = lerpRgb(this._colors.accent, this._targetColors.accent, colorStep);

    // Ensure canvas has valid dimensions (e.g. if shown from display:none)
    if (this.width <= 1 || this.height <= 1) {
      this.resize();
      if (this.width <= 1 || this.height <= 1) return;
    }

    const { timeData } = this._sampleAudio(dt);

    const ctx = this.ctx;
    ctx.save();
    ctx.clearRect(0, 0, this.width, this.height);

    switch (this.mode) {
      case 'bounce':
        this._renderBounce(ctx, dt);
        break;
      case 'rise':
        this._renderRise(ctx, dt);
        break;
      case 'flow':
        this._renderFlow(ctx, dt, timeData);
        break;
      case 'harmony':
      default:
        this._renderHarmony(ctx, dt);
        break;
    }

    ctx.restore();
  }

  /**
   * Compute idle-blended band magnitude in [0, 1] so paused states breathe gracefully.
   */
  _getBlendedBand(index, total, waveSpeed = 1) {
    const t = index / Math.max(1, total - 1);
    const live = this._smoothBands[Math.min(this._bandCount - 1, Math.floor(t * this._bandCount))];
    const idleWave =
      0.08 +
      0.065 * Math.sin(this._phase * 1.4 * waveSpeed + t * Math.PI * 3.5) +
      0.04 * Math.cos(this._phase * 0.9 * waveSpeed - t * Math.PI * 5.0);
    const idle = Math.max(0.02, idleWave);
    return idle * (1 - this._activity) + Math.max(live, idle * 0.35) * this._activity;
  }

  // =========================================================================
  // Mode 1: HARMONY — Concentric radial spectrum ring + harmonic particles
  // =========================================================================
  _renderHarmony(ctx, dt) {
    const w = this.width;
    const h = this.height;
    const cx = w / 2;
    const cy = h / 2;
    const minDim = Math.min(w, h);

    const breath = Math.sin(this._phase * 1.3) * 0.035;
    const bassLift = this._bassSmooth * 0.14 * this._activity + this._beatPulse * 0.06;
    const baseRadius = minDim * (0.24 + breath + bassLift);
    const maxBarLen = minDim * 0.21;

    // 1. Ambient radial halo glow
    const glowRadius = baseRadius * (1.85 + this._bassSmooth * 0.55);
    const halo = ctx.createRadialGradient(cx, cy, baseRadius * 0.25, cx, cy, glowRadius);
    halo.addColorStop(0, rgba(this._colors.primary, 0.22 + this._bassSmooth * 0.22));
    halo.addColorStop(0.55, rgba(this._colors.secondary, 0.11 + this._midSmooth * 0.12));
    halo.addColorStop(1, rgba(this._colors.accent, 0));
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, glowRadius, 0, Math.PI * 2);
    ctx.fill();

    // 2. Inner rotating harmonic guide rings
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this._phase * 0.22);
    ctx.strokeStyle = rgba(this._colors.secondary, 0.28 + this._midSmooth * 0.25);
    ctx.lineWidth = 1.25;
    ctx.setLineDash([6, 10]);
    ctx.beginPath();
    ctx.arc(0, 0, baseRadius * 0.72, 0, Math.PI * 2);
    ctx.stroke();

    ctx.rotate(-this._phase * 0.48);
    ctx.strokeStyle = rgba(this._colors.accent, 0.22 + this._trebleSmooth * 0.3);
    ctx.setLineDash([3, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, baseRadius * 0.86, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // 3. Mirrored radial spectrum bars around the circle
    const barCount = 72;
    const halfBars = barCount / 2;
    ctx.lineCap = 'round';

    for (let i = 0; i < barCount; i++) {
      const mirrorIdx = i < halfBars ? i : barCount - 1 - i;
      const t = mirrorIdx / Math.max(1, halfBars - 1);
      const mag = this._getBlendedBand(mirrorIdx, halfBars, 1.15);

      const angle = (i / barCount) * Math.PI * 2 - Math.PI / 2;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);

      const outward = 4 + mag * maxBarLen;
      const inward = 2 + mag * maxBarLen * 0.22;

      const x1 = cx + cos * (baseRadius - inward);
      const y1 = cy + sin * (baseRadius - inward);
      const x2 = cx + cos * (baseRadius + outward);
      const y2 = cy + sin * (baseRadius + outward);

      const barColor =
        t < 0.5
          ? lerpRgb(this._colors.primary, this._colors.secondary, t * 2)
          : lerpRgb(this._colors.secondary, this._colors.accent, (t - 0.5) * 2);

      const grad = ctx.createLinearGradient(x1, y1, x2, y2);
      grad.addColorStop(0, rgba(barColor, 0.35 + mag * 0.35));
      grad.addColorStop(1, rgba(barColor, 0.78 + mag * 0.22));

      ctx.strokeStyle = grad;
      ctx.lineWidth = Math.max(2, (minDim / 120) * (0.85 + mag * 0.55));
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }

    // 4. Crisp core pulsing ring
    const ringGrad = ctx.createLinearGradient(cx - baseRadius, cy - baseRadius, cx + baseRadius, cy + baseRadius);
    ringGrad.addColorStop(0, rgba(this._colors.primary, 0.85));
    ringGrad.addColorStop(0.5, rgba(this._colors.secondary, 0.85));
    ringGrad.addColorStop(1, rgba(this._colors.accent, 0.85));

    ctx.save();
    ctx.strokeStyle = ringGrad;
    ctx.lineWidth = 2.2 + this._beatPulse * 1.8;
    ctx.shadowColor = rgba(this._colors.primary, 0.65);
    ctx.shadowBlur = 14 + this._bassSmooth * 16;
    ctx.beginPath();
    ctx.arc(cx, cy, baseRadius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // 5. Bass-reactive glowing harmonic particles
    const motionScale = this._reducedMotion ? 0.35 : 1;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const p of this._particles) {
      p.angle += p.speed * (1 + this._midSmooth * 2.2) * dt * 60 * motionScale;

      if (this._beatPulse > 0.28) {
        p.radialVel += this._beatPulse * 0.018 * motionScale;
      }
      p.radiusOffset += p.radialVel * dt * 60;
      p.radialVel *= Math.pow(0.9, dt * 60);
      // Spring back toward orbit band
      p.radiusOffset += (1.18 - p.radiusOffset) * 0.03 * dt * 60;
      if (p.radiusOffset > 2.05) {
        p.radiusOffset = 1.02;
        p.radialVel = 0;
      }

      const r = baseRadius * p.radiusOffset + this._bassSmooth * minDim * 0.05;
      const px = cx + Math.cos(p.angle) * r;
      const py = cy + Math.sin(p.angle) * r;
      const rgb = this._getColorBySlot(p.colorSlot);
      const radius = p.size * (0.9 + this._beatPulse * 0.65 + this._activity * 0.25);

      const pGrad = ctx.createRadialGradient(px, py, 0, px, py, radius * 3.2);
      pGrad.addColorStop(0, rgba(rgb, Math.min(1, p.alpha + this._beatPulse * 0.35)));
      pGrad.addColorStop(0.45, rgba(rgb, p.alpha * 0.45));
      pGrad.addColorStop(1, rgba(rgb, 0));

      ctx.fillStyle = pGrad;
      ctx.beginPath();
      ctx.arc(px, py, radius * 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // =========================================================================
  // Mode 2: BOUNCE — Mirrored/grounded rounded vertical bars + peak-hold caps
  // =========================================================================
  _renderBounce(ctx, dt) {
    const w = this.width;
    const h = this.height;
    const padX = Math.max(12, w * 0.04);
    const usableW = w - padX * 2;

    const barCount = Math.max(24, Math.min(this._bandCount, Math.floor(usableW / 9)));
    const slotW = usableW / barCount;
    const gap = Math.max(2, slotW * 0.28);
    const barW = Math.max(3, slotW - gap);
    const radius = Math.min(barW / 2, 6);

    const baselineY = h * 0.77;
    const maxBarH = h * 0.64;
    const reflectionMaxH = h * 0.18;
    const capH = Math.max(3, Math.min(5, barW * 0.45));

    // Subtle glowing ground horizon line
    const lineGrad = ctx.createLinearGradient(padX, baselineY, w - padX, baselineY);
    lineGrad.addColorStop(0, rgba(this._colors.primary, 0.05));
    lineGrad.addColorStop(0.5, rgba(this._colors.secondary, 0.35 + this._bassSmooth * 0.25));
    lineGrad.addColorStop(1, rgba(this._colors.accent, 0.05));
    ctx.strokeStyle = lineGrad;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padX, baselineY + 1);
    ctx.lineTo(w - padX, baselineY + 1);
    ctx.stroke();

    // Shared vertical vibrant gradient for rising bars
    const barGrad = ctx.createLinearGradient(0, baselineY - maxBarH, 0, baselineY);
    barGrad.addColorStop(0, rgba(this._colors.accent, 0.98));
    barGrad.addColorStop(0.48, rgba(this._colors.secondary, 0.95));
    barGrad.addColorStop(1, rgba(this._colors.primary, 0.92));

    // Subtle mirrored reflection gradient below baseline
    const refGrad = ctx.createLinearGradient(0, baselineY + 3, 0, baselineY + 3 + reflectionMaxH);
    refGrad.addColorStop(0, rgba(this._colors.primary, 0.32));
    refGrad.addColorStop(0.55, rgba(this._colors.secondary, 0.12));
    refGrad.addColorStop(1, rgba(this._colors.accent, 0));

    const frameScale = dt * 60;

    for (let i = 0; i < barCount; i++) {
      const mag = this._getBlendedBand(i, barCount, 1.0);
      const barH = Math.max(4, mag * maxBarH);
      const x = padX + i * slotW + gap / 2;
      const y = baselineY - barH;

      // Update peak-hold cap physics
      if (barH >= this._peaks[i]) {
        this._peaks[i] = barH;
        this._peakVelocities[i] = 0;
        this._peakHoldFrames[i] = 10;
      } else if (this._peakHoldFrames[i] > 0) {
        this._peakHoldFrames[i] = Math.max(0, this._peakHoldFrames[i] - frameScale);
      } else {
        this._peakVelocities[i] += 0.24 * frameScale;
        this._peaks[i] = Math.max(barH, this._peaks[i] - this._peakVelocities[i] * frameScale);
      }

      // Main rounded vertical bar
      ctx.fillStyle = barGrad;
      drawRoundedRectPath(ctx, x, y, barW, barH, radius);
      ctx.fill();

      // Mirrored reflection underneath baseline
      const refH = Math.min(reflectionMaxH, barH * 0.34);
      ctx.fillStyle = refGrad;
      drawRoundedRectPath(ctx, x, baselineY + 3, barW, refH, radius * 0.7);
      ctx.fill();

      // Peak-hold glowing cap
      const capY = baselineY - this._peaks[i] - capH - 3;
      const t = i / Math.max(1, barCount - 1);
      const capRgb =
        t < 0.5
          ? lerpRgb(this._colors.primary, this._colors.secondary, t * 2)
          : lerpRgb(this._colors.secondary, this._colors.accent, (t - 0.5) * 2);

      ctx.fillStyle = rgba(capRgb, 0.95);
      drawRoundedRectPath(ctx, x, Math.max(4, capY), barW, capH, capH / 2);
      ctx.fill();
    }
  }

  // =========================================================================
  // Mode 3: RISE — Multi-layered smooth Bezier mountain spectrum waves
  // =========================================================================
  _renderRise(ctx, dt) {
    const w = this.width;
    const h = this.height;
    const baseY = h * 0.92;
    const pointsCount = 26;

    const layers = [
      {
        color: this._colors.secondary,
        alphaTop: 0.42,
        alphaStroke: 0.72,
        amp: 0.62,
        phaseShift: 1.4,
        bandOffset: 8,
        yLift: h * 0.08,
      },
      {
        color: this._colors.accent,
        alphaTop: 0.46,
        alphaStroke: 0.8,
        amp: 0.52,
        phaseShift: 2.8,
        bandOffset: 16,
        yLift: h * 0.04,
      },
      {
        color: this._colors.primary,
        alphaTop: 0.56,
        alphaStroke: 0.96,
        amp: 0.74,
        phaseShift: 0,
        bandOffset: 0,
        yLift: 0,
      },
    ];

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    for (const layer of layers) {
      const pts = [];
      for (let i = 0; i <= pointsCount; i++) {
        const t = i / pointsCount;
        const x = t * w;

        // Symmetric bell envelope so mountain rises dramatically toward center
        const envelope = Math.sin(t * Math.PI);
        const mirroredT = 1 - Math.abs(t * 2 - 1);
        const bandIdx = Math.min(
          this._bandCount - 1,
          Math.floor(mirroredT * (this._bandCount * 0.55)) + layer.bandOffset
        );
        const liveVal = this._smoothBands[bandIdx] || 0;
        const idleVal =
          0.1 +
          0.07 * Math.sin(this._phase * 1.1 + t * Math.PI * 3 + layer.phaseShift) +
          0.04 * Math.cos(this._phase * 0.75 - t * Math.PI * 5 + layer.phaseShift);

        const mag =
          (idleVal * (1 - this._activity) + Math.max(liveVal, idleVal * 0.35) * this._activity) *
          (0.25 + 0.75 * envelope);

        const y = baseY - layer.yLift - mag * h * layer.amp;
        pts.push({ x, y });
      }

      // Build smooth quadratic Bezier mountain path
      ctx.beginPath();
      ctx.moveTo(0, h);
      ctx.lineTo(pts[0].x, pts[0].y);
      for (let i = 0; i < pts.length - 1; i++) {
        const midX = (pts[i].x + pts[i + 1].x) / 2;
        const midY = (pts[i].y + pts[i + 1].y) / 2;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last.x, last.y);
      ctx.lineTo(w, h);
      ctx.closePath();

      const fillGrad = ctx.createLinearGradient(0, h * 0.12, 0, h);
      fillGrad.addColorStop(0, rgba(layer.color, layer.alphaTop + this._bassSmooth * 0.18));
      fillGrad.addColorStop(0.65, rgba(layer.color, layer.alphaTop * 0.35));
      fillGrad.addColorStop(1, rgba(layer.color, 0.02));
      ctx.fillStyle = fillGrad;
      ctx.fill();

      // Glowing mountain ridge stroke
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 0; i < pts.length - 1; i++) {
        const midX = (pts[i].x + pts[i + 1].x) / 2;
        const midY = (pts[i].y + pts[i + 1].y) / 2;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
      }
      ctx.lineTo(last.x, last.y);

      ctx.strokeStyle = rgba(layer.color, layer.alphaStroke);
      ctx.lineWidth = 2.2;
      ctx.shadowColor = rgba(layer.color, 0.75);
      ctx.shadowBlur = 12;
      ctx.stroke();
      ctx.shadowBlur = 0;
    }

    // Subtle rising light embers
    const motionScale = this._reducedMotion ? 0.3 : 1;
    const speedBoost = 1 + this._bassSmooth * 2.8 * this._activity;
    for (const e of this._embers) {
      e.y -= e.vy * speedBoost * dt * 60 * motionScale;
      e.x += (e.drift + Math.sin(this._phase + e.y * 8) * 0.0005) * dt * 60 * motionScale;
      if (e.y < 0.08 || e.x < 0 || e.x > 1) {
        e.x = 0.1 + Math.random() * 0.8;
        e.y = 0.88 + Math.random() * 0.1;
        e.alpha = 0.25 + Math.random() * 0.55;
      }
      const ex = e.x * w;
      const ey = e.y * h;
      const fade = Math.sin(Math.max(0, Math.min(1, e.y)) * Math.PI);
      const rgb = this._getColorBySlot(e.colorSlot);
      ctx.fillStyle = rgba(rgb, e.alpha * fade * (0.45 + this._activity * 0.55));
      ctx.beginPath();
      ctx.arc(ex, ey, e.size, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  // =========================================================================
  // Mode 4: FLOW — Fluid oscillating waveform aurora ribbons
  // =========================================================================
  _renderFlow(ctx, dt, timeData) {
    const w = this.width;
    const h = this.height;
    const cy = h * 0.52;
    const segments = 76;

    const ribbons = [
      { color: this._colors.secondary, offset: -0.09, freq: 2.1, amp: 0.24, speed: 0.85, thickness: 2.2, curtain: 0.24 },
      { color: this._colors.accent, offset: 0.08, freq: 2.9, amp: 0.2, speed: 1.15, thickness: 2.0, curtain: 0.2 },
      { color: this._colors.primary, offset: 0, freq: 1.7, amp: 0.3, speed: 1.0, thickness: 3.0, curtain: 0.3 },
      {
        color: lerpRgb(this._colors.primary, this._colors.accent, 0.5),
        offset: -0.03,
        freq: 3.6,
        amp: 0.14,
        speed: 1.45,
        thickness: 1.5,
        curtain: 0.12,
      },
    ];

    const hasTime = Boolean(timeData && timeData.length > 0 && this._activity > 0.02);
    const bassAmp = 1 + this._bassSmooth * 1.15 * this._activity;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    for (const r of ribbons) {
      const pts = [];
      for (let i = 0; i <= segments; i++) {
        const t = i / segments;
        const x = t * w;
        const edgeFade = Math.sin(t * Math.PI); // Smoothly anchor ribbon ends

        // Organic multi-harmonic aurora carrier wave
        const wave1 = Math.sin(t * Math.PI * r.freq + this._phase * r.speed);
        const wave2 = Math.cos(t * Math.PI * (r.freq * 1.65) - this._phase * r.speed * 0.72) * 0.45;
        const idleY = (wave1 + wave2) * h * r.amp * 0.42 * edgeFade;

        // Live time-domain displacement
        let waveformY = 0;
        if (hasTime) {
          const sampleIdx = Math.min(timeData.length - 1, Math.floor(t * (timeData.length - 1)));
          const normalized = (timeData[sampleIdx] - 128) / 128; // [-1, 1]
          waveformY = normalized * h * r.amp * 1.18 * bassAmp * (0.25 + 0.75 * edgeFade);
        }

        const y = cy + r.offset * h + idleY * (0.65 + 0.35 * bassAmp) + waveformY * this._activity;
        pts.push({ x, y });
      }

      // Translucent aurora veil curtain radiating softly from the ribbon
      const curtainHeight = h * (0.26 + this._bassSmooth * 0.16);
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 0; i < pts.length - 1; i++) {
        const mx = (pts[i].x + pts[i + 1].x) / 2;
        const my = (pts[i].y + pts[i + 1].y) / 2;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last.x, last.y);
      ctx.lineTo(last.x, Math.min(h, last.y + curtainHeight));
      for (let i = pts.length - 1; i >= 0; i--) {
        ctx.lineTo(pts[i].x, Math.min(h, pts[i].y + curtainHeight));
      }
      ctx.closePath();

      const veilGrad = ctx.createLinearGradient(0, cy - h * 0.32, 0, cy + h * 0.42);
      veilGrad.addColorStop(0, rgba(r.color, r.curtain + this._bassSmooth * 0.12));
      veilGrad.addColorStop(0.55, rgba(r.color, r.curtain * 0.35));
      veilGrad.addColorStop(1, rgba(r.color, 0));
      ctx.fillStyle = veilGrad;
      ctx.fill();

      // Luminous silk core ribbon stroke
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 0; i < pts.length - 1; i++) {
        const mx = (pts[i].x + pts[i + 1].x) / 2;
        const my = (pts[i].y + pts[i + 1].y) / 2;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
      }
      ctx.lineTo(last.x, last.y);

      const strokeGrad = ctx.createLinearGradient(0, 0, w, 0);
      strokeGrad.addColorStop(0, rgba(r.color, 0.15));
      strokeGrad.addColorStop(0.2, rgba(r.color, 0.92));
      strokeGrad.addColorStop(0.8, rgba(r.color, 0.92));
      strokeGrad.addColorStop(1, rgba(r.color, 0.15));

      ctx.strokeStyle = strokeGrad;
      ctx.lineWidth = r.thickness + this._beatPulse * 1.4;
      ctx.shadowColor = rgba(r.color, 0.8);
      ctx.shadowBlur = 14 + this._bassSmooth * 10;
      ctx.stroke();
      ctx.shadowBlur = 0;
    }

    ctx.restore();
  }
}
