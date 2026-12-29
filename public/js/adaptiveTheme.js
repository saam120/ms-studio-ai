/**
 * LarkPulse Adaptive Theme & Color Scheme Manager
 * - Extracts vibrant dominant primary/secondary colors from album artwork (SVG or raster)
 * - Strictly follows Modern Web Guidance (`dark-mode-toggle`):
 *   - Updates `<meta name="color-scheme">` to `'light dark'` (system), `'dark'`, or `'light'`
 *   - Stores `'dark'` or `'light'` in localStorage key `'color-scheme'`; removes key for `'system'`
 *   - Syncs across tabs via `window.addEventListener('storage', ...)`
 *   - Never clears the stored scheme when `matchMedia` changes
 */

const COLOR_SCHEME_STORAGE_KEY = 'color-scheme';
const ADAPTIVE_ENABLED_KEY = 'larkpulse-adaptive-enabled';
const MANUAL_ACCENT_KEY = 'larkpulse-manual-accent';
const CUSTOM_BG_URL_KEY = 'larkpulse-custom-bg-url';
const CUSTOM_BG_BLUR_KEY = 'larkpulse-custom-bg-blur';

const FALLBACK_COLORS = Object.freeze({
  primary: '#ff6b35',
  secondary: '#8b5cf6',
  rgb: '255, 107, 53',
  secondaryRgb: '139, 92, 246',
});

// =========================================================================
// Color Space Helpers
// =========================================================================

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function rgbToHex(r, g, b) {
  const toHex = (n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function hexToRgb(hex) {
  if (typeof hex !== 'string') return null;
  let cleaned = hex.trim().replace(/^#/, '');
  if (cleaned.length === 3) {
    cleaned = cleaned[0] + cleaned[0] + cleaned[1] + cleaned[1] + cleaned[2] + cleaned[2];
  }
  if (!/^[0-9a-f]{6}$/i.test(cleaned)) return null;
  return [
    parseInt(cleaned.slice(0, 2), 16),
    parseInt(cleaned.slice(2, 4), 16),
    parseInt(cleaned.slice(4, 6), 16),
  ];
}

function rgbToHsl(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;
  const l = (max + min) / 2;

  let h = 0;
  let s = 0;
  if (delta !== 0) {
    s = delta / (1 - Math.abs(2 * l - 1));
    if (max === rn) {
      h = ((gn - bn) / delta) % 6;
    } else if (max === gn) {
      h = (bn - rn) / delta + 2;
    } else {
      h = (rn - gn) / delta + 4;
    }
    h = (h * 60 + 360) % 360;
  }
  return [h, s, l];
}

function hslToRgb(h, s, l) {
  const hue = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;

  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (hue < 60) [r1, g1, b1] = [c, x, 0];
  else if (hue < 120) [r1, g1, b1] = [x, c, 0];
  else if (hue < 180) [r1, g1, b1] = [0, c, x];
  else if (hue < 240) [r1, g1, b1] = [0, x, c];
  else if (hue < 300) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];

  return [
    Math.round((r1 + m) * 255),
    Math.round((g1 + m) * 255),
    Math.round((b1 + m) * 255),
  ];
}

function hueDistance(h1, h2) {
  const diff = Math.abs(h1 - h2) % 360;
  return diff > 180 ? 360 - diff : diff;
}

/**
 * Normalize an RGB triplet into a vibrant, readable UI accent color.
 */
function enhanceAccentRgb([r, g, b]) {
  const [h, s, l] = rgbToHsl(r, g, b);
  const boostedS = clamp(Math.max(s, 0.56), 0.52, 0.94);
  const balancedL = clamp(l, 0.44, 0.64);
  return hslToRgb(h, boostedS, balancedL);
}

/**
 * Derive a harmonious secondary RGB accent from a primary RGB color.
 */
function deriveHarmoniousSecondary([r, g, b]) {
  const [h, s, l] = rgbToHsl(r, g, b);
  const shiftedH = (h + 44) % 360;
  const nextS = clamp(Math.max(s * 0.95, 0.58), 0.52, 0.92);
  const nextL = clamp(l > 0.55 ? l - 0.06 : l + 0.06, 0.44, 0.66);
  return hslToRgb(shiftedH, nextS, nextL);
}

function formatPalette(primaryRgb, secondaryRgb) {
  return {
    primary: rgbToHex(primaryRgb[0], primaryRgb[1], primaryRgb[2]),
    secondary: rgbToHex(secondaryRgb[0], secondaryRgb[1], secondaryRgb[2]),
    rgb: `${primaryRgb[0]}, ${primaryRgb[1]}, ${primaryRgb[2]}`,
    secondaryRgb: `${secondaryRgb[0]}, ${secondaryRgb[1]}, ${secondaryRgb[2]}`,
  };
}

// =========================================================================
// Safe localStorage helpers (never throws when site data is restricted)
// =========================================================================

function safeStorageGet(key) {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeStorageSet(key, value) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
    }
  } catch {
    // Ignore storage quota or blocked storage errors; still apply in memory.
  }
}

function safeStorageRemove(key) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore blocked storage errors.
  }
}

// =========================================================================
// Dominant Color Extraction
// =========================================================================

/**
 * Load an image (SVG data URI or raster URL) with CORS support and a timeout guard.
 * @param {string} src
 * @param {number} [timeoutMs=5000]
 * @returns {Promise<HTMLImageElement>}
 */
function loadImage(src, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    if (typeof Image === 'undefined') {
      reject(new Error('Image API unavailable'));
      return;
    }

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';

    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error('Image load timeout'));
      }
    }, timeoutMs);

    img.onload = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(img);
    };

    img.onerror = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error('Failed to load image'));
    };

    img.src = src;
  });
}

/**
 * Extract vibrant primary and secondary colors from an image source (SVG data URI or raster).
 * Draws onto a 32x32 offscreen canvas and clusters saturated pixels by hue bucket.
 *
 * @param {string} imageSrc
 * @returns {Promise<{ primary: string, secondary: string, rgb: string, secondaryRgb: string }>}
 */
export async function extractDominantColors(imageSrc) {
  if (!imageSrc || typeof imageSrc !== 'string' || typeof document === 'undefined') {
    return { ...FALLBACK_COLORS };
  }

  try {
    const img = await loadImage(imageSrc);

    const size = 32;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return { ...FALLBACK_COLORS };

    ctx.drawImage(img, 0, 0, size, size);

    let data;
    try {
      data = ctx.getImageData(0, 0, size, size).data;
    } catch {
      // Canvas tainted by CORS
      return { ...FALLBACK_COLORS };
    }

    // Cluster vibrant pixels into 24 hue buckets (15 degrees each)
    const numBuckets = 24;
    const buckets = Array.from({ length: numBuckets }, () => ({
      count: 0,
      weightSum: 0,
      rSum: 0,
      gSum: 0,
      bSum: 0,
    }));

    let vibrantPixels = 0;

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const a = data[i + 3];

      if (a < 128) continue;

      const [h, s, l] = rgbToHsl(r, g, b);
      // Skip near-black, near-white, and desaturated/monochrome pixels
      if (s < 0.22 || l < 0.14 || l > 0.88) continue;

      vibrantPixels++;
      const bucketIdx = Math.floor(h / (360 / numBuckets)) % numBuckets;
      const bucket = buckets[bucketIdx];

      // Favor saturated mid-tone pixels
      const lightnessScore = 1 - Math.abs(l - 0.52) * 1.15;
      const weight = (0.35 + s * 1.65) * Math.max(0.2, lightnessScore);

      bucket.count++;
      bucket.weightSum += weight;
      bucket.rSum += r * weight;
      bucket.gSum += g * weight;
      bucket.bSum += b * weight;
    }

    // Monochrome or empty artwork -> return vibrant fallback
    if (vibrantPixels < 4) {
      return { ...FALLBACK_COLORS };
    }

    const candidates = buckets
      .filter((b) => b.count > 0 && b.weightSum > 0)
      .map((b) => {
        const avgRgb = [
          Math.round(b.rSum / b.weightSum),
          Math.round(b.gSum / b.weightSum),
          Math.round(b.bSum / b.weightSum),
        ];
        const [h, s, l] = rgbToHsl(avgRgb[0], avgRgb[1], avgRgb[2]);
        const score = b.weightSum * (0.65 + s * 0.75);
        return { rgb: avgRgb, h, s, l, score };
      })
      .sort((a, b) => b.score - a.score);

    if (candidates.length === 0) {
      return { ...FALLBACK_COLORS };
    }

    const primaryCandidate = candidates[0];
    const primaryRgb = enhanceAccentRgb(primaryCandidate.rgb);

    // Find a visually distinct secondary cluster (hue separation >= 35 deg)
    const secondaryCandidate = candidates.find(
      (c, idx) => idx > 0 && hueDistance(c.h, primaryCandidate.h) >= 35
    );

    const secondaryRgb = secondaryCandidate
      ? enhanceAccentRgb(secondaryCandidate.rgb)
      : deriveHarmoniousSecondary(primaryRgb);

    return formatPalette(primaryRgb, secondaryRgb);
  } catch {
    return { ...FALLBACK_COLORS };
  }
}

// =========================================================================
// ThemeManager (Modern Web Guidance `dark-mode-toggle` compliant)
// =========================================================================

export class ThemeManager {
  constructor() {
    this._scheme = 'system'; // 'system' | 'dark' | 'light'
    this._adaptiveEnabled = true;
    this._manualAccent = null;
    this._lastAdaptiveColors = null;
    this._customBgUrl = null;
    this._customBgBlur = 18;
    this._initialized = false;

    this._onStorage = this._handleStorageEvent.bind(this);
    this._onSystemMediaChange = this._handleSystemMediaChange.bind(this);
    this._darkMql = null;
  }

  /**
   * Initialize color-scheme meta tag, restore persisted preferences, apply CSS vars,
   * and register cross-tab `storage` synchronization.
   */
  init() {
    if (typeof document === 'undefined') return;

    // 1. Read stored color-scheme strictly from localStorage key 'color-scheme'
    const storedScheme = safeStorageGet(COLOR_SCHEME_STORAGE_KEY);
    if (storedScheme === 'dark' || storedScheme === 'light') {
      this._scheme = storedScheme;
    } else {
      this._scheme = 'system';
    }
    this._applyColorSchemeMeta();

    // 2. Restore adaptive toggle & manual accent
    const storedAdaptive = safeStorageGet(ADAPTIVE_ENABLED_KEY);
    this._adaptiveEnabled = storedAdaptive === null ? true : storedAdaptive !== 'false';

    const storedManualAccent = safeStorageGet(MANUAL_ACCENT_KEY);
    this._manualAccent = storedManualAccent && hexToRgb(storedManualAccent) ? storedManualAccent : null;

    if (!this._adaptiveEnabled && this._manualAccent) {
      this._applyHexAccent(this._manualAccent);
    } else if (this._manualAccent && !this._lastAdaptiveColors) {
      this._applyHexAccent(this._manualAccent);
    } else {
      this._applyAccentVars(this._lastAdaptiveColors || FALLBACK_COLORS);
    }

    // 3. Restore custom background
    const storedBgUrl = safeStorageGet(CUSTOM_BG_URL_KEY);
    const storedBgBlur = Number(safeStorageGet(CUSTOM_BG_BLUR_KEY));
    this._customBgBlur = Number.isFinite(storedBgBlur) ? clamp(storedBgBlur, 0, 60) : 18;
    this._customBgUrl = storedBgUrl || null;
    this._applyCustomBgVars();

    // 4. Attach listeners once
    if (!this._initialized && typeof window !== 'undefined') {
      window.addEventListener('storage', this._onStorage);
      if (typeof window.matchMedia === 'function') {
        this._darkMql = window.matchMedia('(prefers-color-scheme: dark)');
        // IMPORTANT (Modern Web Guidance): NEVER remove stored color-scheme on matchMedia change.
        // We only emit a notification event for UI controls displaying the resolved system scheme.
        this._darkMql.addEventListener?.('change', this._onSystemMediaChange);
      }
      this._initialized = true;
    }
  }

  /**
   * Set the color scheme: `'system'`, `'dark'`, or `'light'`.
   * Follows Modern Web Guidance (`dark-mode-toggle`):
   * - `'dark'` / `'light'` -> stored in localStorage `'color-scheme'`, `<meta>` set to value.
   * - `'system'` -> key removed from localStorage, `<meta>` set to `'light dark'`.
   *
   * @param {'system'|'dark'|'light'} scheme
   */
  setScheme(scheme) {
    if (scheme === 'dark' || scheme === 'light') {
      this._scheme = scheme;
      safeStorageSet(COLOR_SCHEME_STORAGE_KEY, scheme);
    } else {
      this._scheme = 'system';
      safeStorageRemove(COLOR_SCHEME_STORAGE_KEY);
    }

    this._applyColorSchemeMeta();
    this._emitThemeChange();
  }

  /**
   * Return current preference: `'system' | 'dark' | 'light'`.
   * @returns {'system'|'dark'|'light'}
   */
  getScheme() {
    return this._scheme;
  }

  /**
   * Return the resolved active color scheme: `'dark' | 'light'`.
   * @returns {'dark'|'light'}
   */
  getResolvedScheme() {
    if (this._scheme === 'dark' || this._scheme === 'light') {
      return this._scheme;
    }
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    return 'dark';
  }

  /**
   * Enable or disable adaptive artwork-based accent colors.
   * @param {boolean} enabled
   */
  setAdaptiveEnabled(enabled) {
    this._adaptiveEnabled = Boolean(enabled);
    safeStorageSet(ADAPTIVE_ENABLED_KEY, String(this._adaptiveEnabled));

    if (this._adaptiveEnabled) {
      this._applyAccentVars(this._lastAdaptiveColors || FALLBACK_COLORS);
    } else if (this._manualAccent) {
      this._applyHexAccent(this._manualAccent);
    } else {
      this._applyAccentVars(FALLBACK_COLORS);
    }

    this._emitThemeChange();
  }

  /**
   * Whether adaptive artwork theming is enabled.
   * @returns {boolean}
   */
  isAdaptiveEnabled() {
    return this._adaptiveEnabled;
  }

  /**
   * Apply extracted dominant artwork colors when adaptive theming is enabled.
   * Always caches the latest colors so re-enabling adaptive mode applies them immediately.
   *
   * @param {{ primary?: string, secondary?: string, rgb?: string, secondaryRgb?: string }} colors
   */
  applyAdaptiveColors({ primary, secondary, rgb, secondaryRgb } = {}) {
    const normalized = this._normalizeColorPayload({ primary, secondary, rgb, secondaryRgb });
    this._lastAdaptiveColors = normalized;

    if (this._adaptiveEnabled) {
      this._applyAccentVars(normalized);
      this._emitThemeChange();
    }

    return normalized;
  }

  /**
   * Apply and persist a user-selected manual accent hex color.
   * @param {string} hex
   */
  setManualAccent(hex) {
    const parsed = hexToRgb(hex);
    if (!parsed) return null;

    const cleanHex = rgbToHex(parsed[0], parsed[1], parsed[2]);
    this._manualAccent = cleanHex;
    safeStorageSet(MANUAL_ACCENT_KEY, cleanHex);

    const palette = this._applyHexAccent(cleanHex);
    this._emitThemeChange();
    return palette;
  }

  /**
   * Set or clear a custom background image with configurable blur radius.
   * @param {string|null} dataUrlOrNull
   * @param {number} [blurPx=18]
   */
  setCustomBackground(dataUrlOrNull, blurPx = 18) {
    const safeBlur = Number.isFinite(Number(blurPx)) ? clamp(Number(blurPx), 0, 60) : 18;
    this._customBgBlur = safeBlur;

    if (typeof dataUrlOrNull === 'string' && dataUrlOrNull.trim()) {
      this._customBgUrl = dataUrlOrNull.trim();
      safeStorageSet(CUSTOM_BG_URL_KEY, this._customBgUrl);
      safeStorageSet(CUSTOM_BG_BLUR_KEY, String(safeBlur));
    } else {
      this._customBgUrl = null;
      safeStorageRemove(CUSTOM_BG_URL_KEY);
      safeStorageSet(CUSTOM_BG_BLUR_KEY, String(safeBlur));
    }

    this._applyCustomBgVars();
    this._emitThemeChange();
  }

  /**
   * Get the current custom background configuration.
   * @returns {{ url: string|null, blurPx: number }}
   */
  getCustomBackground() {
    return {
      url: this._customBgUrl,
      blurPx: this._customBgBlur,
    };
  }

  /**
   * Reset all theme settings back to defaults (system scheme, adaptive colors on, no custom bg).
   */
  resetTheme() {
    this._scheme = 'system';
    this._adaptiveEnabled = true;
    this._manualAccent = null;
    this._lastAdaptiveColors = null;
    this._customBgUrl = null;
    this._customBgBlur = 18;

    safeStorageRemove(COLOR_SCHEME_STORAGE_KEY);
    safeStorageRemove(ADAPTIVE_ENABLED_KEY);
    safeStorageRemove(MANUAL_ACCENT_KEY);
    safeStorageRemove(CUSTOM_BG_URL_KEY);
    safeStorageRemove(CUSTOM_BG_BLUR_KEY);

    this._applyColorSchemeMeta();
    this._applyAccentVars(FALLBACK_COLORS);
    this._applyCustomBgVars();
    this._emitThemeChange();
  }

  /**
   * Clean up event listeners.
   */
  destroy() {
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', this._onStorage);
    }
    if (this._darkMql) {
      this._darkMql.removeEventListener?.('change', this._onSystemMediaChange);
    }
    this._initialized = false;
  }

  // -------------------------------------------------------------------------
  // Internal helpers
  // -------------------------------------------------------------------------

  _ensureColorSchemeMeta() {
    if (typeof document === 'undefined') return null;
    let meta = document.querySelector('meta[name="color-scheme"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'color-scheme';
      meta.content = 'light dark';
      (document.head || document.documentElement).appendChild(meta);
    }
    return meta;
  }

  _applyColorSchemeMeta() {
    const meta = this._ensureColorSchemeMeta();
    if (!meta) return;
    meta.content = this._scheme === 'system' ? 'light dark' : this._scheme;
  }

  _normalizeColorPayload({ primary, secondary, rgb, secondaryRgb } = {}) {
    const primaryRgb = hexToRgb(primary) || hexToRgb(FALLBACK_COLORS.primary);
    const secRgb = hexToRgb(secondary) || deriveHarmoniousSecondary(primaryRgb);

    return {
      primary: primary && hexToRgb(primary) ? rgbToHex(...primaryRgb) : FALLBACK_COLORS.primary,
      secondary: secondary && hexToRgb(secondary) ? rgbToHex(...secRgb) : rgbToHex(...secRgb),
      rgb: typeof rgb === 'string' && rgb.trim() ? rgb.trim() : `${primaryRgb[0]}, ${primaryRgb[1]}, ${primaryRgb[2]}`,
      secondaryRgb:
        typeof secondaryRgb === 'string' && secondaryRgb.trim()
          ? secondaryRgb.trim()
          : `${secRgb[0]}, ${secRgb[1]}, ${secRgb[2]}`,
    };
  }

  _applyHexAccent(hex) {
    const primaryRgb = hexToRgb(hex) || hexToRgb(FALLBACK_COLORS.primary);
    const secondaryRgb = deriveHarmoniousSecondary(primaryRgb);
    const palette = formatPalette(primaryRgb, secondaryRgb);
    this._applyAccentVars(palette);
    return palette;
  }

  _applyAccentVars(palette) {
    if (typeof document === 'undefined') return;
    const rootStyle = document.documentElement.style;
    rootStyle.setProperty('--accent-primary', palette.primary);
    rootStyle.setProperty('--accent-secondary', palette.secondary);
    rootStyle.setProperty('--accent-rgb', palette.rgb);
    rootStyle.setProperty('--accent-secondary-rgb', palette.secondaryRgb);
  }

  _applyCustomBgVars() {
    if (typeof document === 'undefined') return;
    const rootStyle = document.documentElement.style;
    if (this._customBgUrl) {
      const escaped = this._customBgUrl.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      rootStyle.setProperty('--custom-bg-image', `url("${escaped}")`);
      rootStyle.setProperty('--custom-bg-blur', `${this._customBgBlur}px`);
      document.documentElement.dataset.hasCustomBg = 'true';
    } else {
      rootStyle.setProperty('--custom-bg-image', 'none');
      rootStyle.setProperty('--custom-bg-blur', `${this._customBgBlur}px`);
      delete document.documentElement.dataset.hasCustomBg;
    }
  }

  _handleStorageEvent(event) {
    if (!event) return;

    if (event.key === COLOR_SCHEME_STORAGE_KEY || event.key === null) {
      const next = event.key === null ? safeStorageGet(COLOR_SCHEME_STORAGE_KEY) : event.newValue;
      this._scheme = next === 'dark' || next === 'light' ? next : 'system';
      this._applyColorSchemeMeta();
      this._emitThemeChange();
    }

    if (event.key === ADAPTIVE_ENABLED_KEY) {
      this._adaptiveEnabled = event.newValue === null ? true : event.newValue !== 'false';
      if (this._adaptiveEnabled) {
        this._applyAccentVars(this._lastAdaptiveColors || FALLBACK_COLORS);
      } else if (this._manualAccent) {
        this._applyHexAccent(this._manualAccent);
      }
      this._emitThemeChange();
    }

    if (event.key === MANUAL_ACCENT_KEY) {
      this._manualAccent = event.newValue && hexToRgb(event.newValue) ? event.newValue : null;
      if (!this._adaptiveEnabled) {
        if (this._manualAccent) this._applyHexAccent(this._manualAccent);
        else this._applyAccentVars(FALLBACK_COLORS);
      }
      this._emitThemeChange();
    }

    if (event.key === CUSTOM_BG_URL_KEY || event.key === CUSTOM_BG_BLUR_KEY) {
      this._customBgUrl = safeStorageGet(CUSTOM_BG_URL_KEY) || null;
      const blur = Number(safeStorageGet(CUSTOM_BG_BLUR_KEY));
      this._customBgBlur = Number.isFinite(blur) ? clamp(blur, 0, 60) : 18;
      this._applyCustomBgVars();
      this._emitThemeChange();
    }
  }

  _handleSystemMediaChange() {
    // Strictly never removes or alters the stored 'color-scheme' override.
    // Only notifies listeners if currently following system preference.
    if (this._scheme === 'system') {
      this._emitThemeChange();
    }
  }

  _emitThemeChange() {
    if (typeof window === 'undefined' || typeof CustomEvent === 'undefined') return;
    window.dispatchEvent(
      new CustomEvent('larkpulse:theme-change', {
        detail: {
          scheme: this._scheme,
          resolvedScheme: this.getResolvedScheme(),
          adaptiveEnabled: this._adaptiveEnabled,
          customBackground: this.getCustomBackground(),
        },
      })
    );
  }
}
