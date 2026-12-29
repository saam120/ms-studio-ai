/**
 * LarkPulse Synced Lyrics Engine
 * Parses and serializes standard LRC lyrics, performs fast binary search for active
 * line synchronization, renders clickable centered lyrics with user-scroll protection,
 * and supports clean .lrc file export.
 */

const TIMESTAMP_GLOBAL_RE = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const OFFSET_TAG_RE = /^\[offset:\s*([+-]?\d+)\s*\]$/i;
const METADATA_TAG_RE = /^\[[a-z]{1,10}:[^\]]*\]$/i;
const INLINE_WORD_TIME_RE = /<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g;

/**
 * Parse LRC formatted text into a sorted list of timed lyric lines.
 * Supports [mm:ss.xx], [mm:ss.xxx], [mm:ss], [mm:ss:xx], multiple timestamps per line,
 * and optional [offset:±ms] metadata tags.
 *
 * @param {string} lrcText
 * @returns {Array<{ time: number, text: string }>}
 */
export function parseLRC(lrcText) {
  if (typeof lrcText !== 'string' || !lrcText.trim()) {
    return [];
  }

  const rawLines = lrcText.replace(/\r\n?/g, '\n').split('\n');
  let offsetSec = 0;
  const parsed = [];

  for (let lineIdx = 0; lineIdx < rawLines.length; lineIdx++) {
    const rawLine = rawLines[lineIdx].trim();
    if (!rawLine) continue;

    // Handle global [offset:±ms] tag (positive offset shifts lyrics earlier per LRC spec)
    const offsetMatch = rawLine.match(OFFSET_TAG_RE);
    if (offsetMatch) {
      const ms = Number(offsetMatch[1]);
      if (Number.isFinite(ms)) {
        offsetSec = ms / 1000;
      }
      continue;
    }

    TIMESTAMP_GLOBAL_RE.lastIndex = 0;
    const timestamps = [];
    let match;
    while ((match = TIMESTAMP_GLOBAL_RE.exec(rawLine)) !== null) {
      const minutes = parseInt(match[1], 10);
      const seconds = parseInt(match[2], 10);
      const fraction = match[3] ? parseFloat(`0.${match[3]}`) : 0;
      if (Number.isFinite(minutes) && Number.isFinite(seconds) && Number.isFinite(fraction)) {
        timestamps.push(minutes * 60 + seconds + fraction);
      }
    }

    if (timestamps.length === 0) {
      // Skip metadata tags ([ti:], [ar:], etc.) and untimed comments
      continue;
    }

    const cleanText = rawLine
      .replace(TIMESTAMP_GLOBAL_RE, '')
      .replace(INLINE_WORD_TIME_RE, '')
      .trim();

    for (const ts of timestamps) {
      parsed.push({
        time: Math.max(0, Number((ts - offsetSec).toFixed(3))),
        text: cleanText,
        _order: parsed.length,
      });
    }
  }

  parsed.sort((a, b) => (a.time !== b.time ? a.time - b.time : a._order - b._order));

  return parsed.map(({ time, text }) => ({ time, text }));
}

/**
 * Format seconds as standard LRC timestamp [mm:ss.xx].
 * @param {number} seconds
 * @returns {string}
 */
function formatLRCTimestamp(seconds) {
  const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  const totalCentiseconds = Math.round(safe * 100);
  const cs = totalCentiseconds % 100;
  const totalSeconds = Math.floor(totalCentiseconds / 100);
  const secs = totalSeconds % 60;
  const mins = Math.floor(totalSeconds / 60);

  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  const xx = String(cs).padStart(2, '0');
  return `[${mm}:${ss}.${xx}]`;
}

/**
 * Convert an array of lyric lines back into standard LRC text (`[mm:ss.xx] text`).
 *
 * @param {Array<{ time: number, text: string }>} lines
 * @returns {string}
 */
export function serializeLRC(lines) {
  if (!Array.isArray(lines) || lines.length === 0) {
    return '';
  }

  return lines
    .filter((line) => line && Number.isFinite(Number(line.time)))
    .slice()
    .sort((a, b) => Number(a.time) - Number(b.time))
    .map((line) => {
      const tag = formatLRCTimestamp(Number(line.time));
      const text = typeof line.text === 'string' ? line.text.trim() : '';
      return text ? `${tag} ${text}` : tag;
    })
    .join('\n');
}

/**
 * Binary search for the active lyric line index at `currentTime`.
 * Returns the highest index with `lines[i].time <= currentTime`, or `-1` if none.
 *
 * @param {Array<{ time: number, text: string }>} lines
 * @param {number} currentTime
 * @returns {number}
 */
export function getActiveLineIndex(lines, currentTime) {
  if (!Array.isArray(lines) || lines.length === 0 || !Number.isFinite(currentTime)) {
    return -1;
  }

  if (currentTime < lines[0].time) {
    return -1;
  }

  let lo = 0;
  let hi = lines.length - 1;
  let result = -1;

  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (lines[mid].time <= currentTime) {
      result = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  return result;
}

export class LyricsRenderer {
  /**
   * @param {HTMLElement} containerEl
   * @param {{ onSeek?: (timeSeconds: number) => void }} [options]
   */
  constructor(containerEl, { onSeek } = {}) {
    this.containerEl = containerEl;
    this.onSeek = typeof onSeek === 'function' ? onSeek : null;

    this._rawLrc = '';
    this._lines = [];
    this._lineEls = [];
    this._activeIndex = -1;
    this._userScrollCooldownMs = 3000;
    this._userScrollingUntil = 0;

    this._onUserScrollInteract = () => {
      this._userScrollingUntil = (typeof performance !== 'undefined' ? performance.now() : Date.now()) + this._userScrollCooldownMs;
    };

    this._onClick = (event) => {
      const btn = event.target?.closest?.('button.lyric-line');
      if (!btn || !this.containerEl?.contains(btn)) return;
      const time = Number(btn.dataset.time);
      if (Number.isFinite(time) && this.onSeek) {
        // Clicking a lyric line explicitly re-enables immediate auto-centering
        this._userScrollingUntil = 0;
        this.onSeek(time);
      }
    };

    if (this.containerEl) {
      this.containerEl.addEventListener('wheel', this._onUserScrollInteract, { passive: true });
      this.containerEl.addEventListener('touchstart', this._onUserScrollInteract, { passive: true });
      this.containerEl.addEventListener('touchmove', this._onUserScrollInteract, { passive: true });
      this.containerEl.addEventListener('click', this._onClick);
    }
  }

  /**
   * Parse LRC text and render clickable lyric lines (or clean empty state).
   * @param {string} lrcText
   */
  setLyrics(lrcText) {
    this._rawLrc = typeof lrcText === 'string' ? lrcText : '';
    this._lines = parseLRC(this._rawLrc);
    this._lineEls = [];
    this._activeIndex = -1;
    this._userScrollingUntil = 0;

    if (!this.containerEl) return;
    this.containerEl.replaceChildren();

    if (this._lines.length === 0) {
      // Check if non-LRC plain text lyrics were supplied
      const plainLines = this._rawLrc
        .replace(/\r\n?/g, '\n')
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !METADATA_TAG_RE.test(l));

      if (plainLines.length > 0) {
        const list = document.createElement('div');
        list.className = 'lyrics-list lyrics-unsynced';
        for (const text of plainLines) {
          const lineEl = document.createElement('p');
          lineEl.className = 'lyric-line lyric-plain';
          lineEl.textContent = text;
          list.appendChild(lineEl);
        }
        this.containerEl.appendChild(list);
        this.containerEl.scrollTop = 0;
        return;
      }

      this._renderEmptyState();
      return;
    }

    const fragment = document.createDocumentFragment();
    const listEl = document.createElement('div');
    listEl.className = 'lyrics-list';

    for (let i = 0; i < this._lines.length; i++) {
      const { time, text } = this._lines[i];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'lyric-line upcoming';
      btn.dir = 'auto';
      btn.dataset.index = String(i);
      btn.dataset.time = String(time);

      if (text) {
        btn.textContent = text;
      } else {
        btn.textContent = '♪';
        btn.classList.add('lyric-interlude');
        btn.setAttribute('aria-label', `Instrumental interlude at ${formatLRCTimestamp(time)}`);
      }

      listEl.appendChild(btn);
      this._lineEls.push(btn);
    }

    fragment.appendChild(listEl);
    this.containerEl.appendChild(fragment);
    this.containerEl.scrollTop = 0;
  }

  /**
   * Update active/past/upcoming lyric classes and smoothly center the active line.
   * Only performs DOM mutations and scrolling when the active index changes, and
   * respects manual user scrolling for 3 seconds.
   *
   * @param {number} currentTime
   */
  updateTime(currentTime) {
    if (this._lines.length === 0 || this._lineEls.length === 0) return;

    const nextIndex = getActiveLineIndex(this._lines, currentTime);
    if (nextIndex === this._activeIndex) return;

    this._activeIndex = nextIndex;

    for (let i = 0; i < this._lineEls.length; i++) {
      const el = this._lineEls[i];
      if (i === nextIndex) {
        el.classList.add('active', 'is-active');
        el.classList.remove('past', 'is-past', 'upcoming');
        el.setAttribute('aria-current', 'true');
      } else if (i < nextIndex) {
        el.classList.add('past', 'is-past');
        el.classList.remove('active', 'is-active', 'upcoming');
        el.removeAttribute('aria-current');
      } else {
        el.classList.add('upcoming');
        el.classList.remove('active', 'is-active', 'past', 'is-past');
        el.removeAttribute('aria-current');
      }
    }

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (nextIndex >= 0 && now >= this._userScrollingUntil) {
      this._scrollLineToCenter(this._lineEls[nextIndex]);
    }
  }

  /**
   * Return the current raw LRC text.
   * @returns {string}
   */
  getRawLrc() {
    return this._rawLrc;
  }

  /**
   * Export the current lyrics as a downloadable `.lrc` file.
   * @param {string} [filename='lyrics.lrc']
   */
  exportLrcFile(filename = 'lyrics.lrc') {
    const content = this._rawLrc.trim() ? this._rawLrc : serializeLRC(this._lines);
    if (!content) return false;

    const baseName = String(filename || 'lyrics')
      .trim()
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
      .replace(/\.lrc$/i, '');
    const safeFilename = `${baseName || 'lyrics'}.lrc`;

    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);

    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = safeFilename;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  }

  /**
   * Detach event listeners.
   */
  destroy() {
    if (!this.containerEl) return;
    this.containerEl.removeEventListener('wheel', this._onUserScrollInteract);
    this.containerEl.removeEventListener('touchstart', this._onUserScrollInteract);
    this.containerEl.removeEventListener('touchmove', this._onUserScrollInteract);
    this.containerEl.removeEventListener('click', this._onClick);
  }

  _scrollLineToCenter(lineEl) {
    if (!this.containerEl || !lineEl) return;

    const containerRect = this.containerEl.getBoundingClientRect();
    const lineRect = lineEl.getBoundingClientRect();
    if (containerRect.height <= 0) return;

    const relativeTop = lineRect.top - containerRect.top + this.containerEl.scrollTop;
    const targetTop = relativeTop - containerRect.height / 2 + lineRect.height / 2;

    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.containerEl.scrollTo({
      top: Math.max(0, targetTop),
      behavior: reducedMotion ? 'auto' : 'smooth',
    });
  }

  _renderEmptyState() {
    const empty = document.createElement('div');
    empty.className = 'lyrics-empty';
    empty.setAttribute('role', 'status');

    const icon = document.createElement('div');
    icon.className = 'lyrics-empty-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = '♪';

    const title = document.createElement('p');
    title.className = 'lyrics-empty-title';
    title.textContent = 'No synced lyrics yet';

    const subtitle = document.createElement('p');
    subtitle.className = 'lyrics-empty-subtitle';
    subtitle.textContent = 'Load an .lrc file or open the lyrics editor to add timestamps.';

    empty.append(icon, title, subtitle);
    this.containerEl.appendChild(empty);
  }
}
