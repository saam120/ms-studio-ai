/**
 * SleepTimer — Countdown & End-of-Track sleep timer for LarkPulse.
 *
 * Smoothly fades playback volume factor from 1.0 down to 0.05 during the
 * final 10 seconds before triggering pause (`onFinish`), then restores
 * the volume factor to 1.0 after pause.
 */

const FADE_DURATION_MS = 10_000;
const MIN_FADE_VOLUME = 0.05;
const TICK_INTERVAL_MS = 100;

export class SleepTimer {
  /**
   * @param {object} [callbacks]
   * @param {(state: { active: boolean, mode: 'off' | 'countdown' | 'end-of-track', remainingSec: number }) => void} [callbacks.onTick]
   * @param {() => (void | Promise<void>)} [callbacks.onFinish]
   * @param {(factor: number) => void} [callbacks.onFadeVolume]
   */
  constructor({ onTick, onFinish, onFadeVolume } = {}) {
    this._onTick = typeof onTick === 'function' ? onTick : () => {};
    this._onFinish = typeof onFinish === 'function' ? onFinish : () => {};
    this._onFadeVolume = typeof onFadeVolume === 'function' ? onFadeVolume : () => {};

    this._active = false;
    this._mode = 'off';
    this._remainingSec = 0;
    this._totalMs = 0;
    this._endTimeMs = 0;
    this._intervalId = null;
    this._lastVolumeFactor = 1.0;
    this._lastReportedSec = -1;
  }

  /**
   * Starts a countdown sleep timer for any positive number of minutes
   * (e.g. 15, 30, 45, 60, or a custom fractional/integer value).
   *
   * @param {number} minutes
   * @returns {boolean}
   */
  startMinutes(minutes) {
    const mins = Number(minutes);
    if (!Number.isFinite(mins) || mins <= 0) {
      this.cancel();
      return false;
    }

    this._clearTimer();
    this._setFadeVolume(1.0);

    const totalMs = Math.round(mins * 60 * 1000);
    this._active = true;
    this._mode = 'countdown';
    this._totalMs = totalMs;
    this._endTimeMs = Date.now() + totalMs;
    this._remainingSec = Math.ceil(totalMs / 1000);
    this._lastReportedSec = this._remainingSec;

    this._emitTick();

    this._intervalId = setInterval(() => {
      this._handleTick();
    }, TICK_INTERVAL_MS);

    return true;
  }

  /**
   * Activates End-of-Track mode: playback will pause when `notifyTrackEnded()` is called.
   *
   * @returns {boolean}
   */
  startEndOfTrack() {
    this._clearTimer();
    this._setFadeVolume(1.0);

    this._active = true;
    this._mode = 'end-of-track';
    this._remainingSec = 0;
    this._totalMs = 0;
    this._endTimeMs = 0;
    this._lastReportedSec = 0;

    this._emitTick();
    return true;
  }

  /**
   * Should be called by the player when the current track finishes playing.
   * Returns `true` if the sleep timer was in 'end-of-track' mode and triggered pause.
   *
   * @returns {boolean}
   */
  notifyTrackEnded() {
    if (!this._active || this._mode !== 'end-of-track') {
      return false;
    }

    this._resetState();
    this._emitTick();
    this._triggerFinishAndRestore();
    return true;
  }

  /**
   * Cancels any active timer and restores the volume fade factor to 1.0.
   */
  cancel() {
    const wasActive = this._active;
    const wasFaded = this._lastVolumeFactor !== 1.0;

    this._clearTimer();
    this._resetState();

    if (wasFaded) {
      this._setFadeVolume(1.0);
    }
    if (wasActive || wasFaded) {
      this._emitTick();
    }
  }

  /**
   * Returns a snapshot of the current sleep timer state.
   * @returns {{ active: boolean, mode: 'off' | 'countdown' | 'end-of-track', remainingSec: number }}
   */
  getState() {
    return {
      active: this._active,
      mode: this._mode,
      remainingSec: this._remainingSec,
    };
  }

  /**
   * Formats remaining seconds as MM:SS or H:MM:SS.
   * @param {number} seconds
   * @returns {string}
   */
  static formatRemaining(seconds) {
    const total = Math.max(0, Math.ceil(Number(seconds) || 0));
    const hrs = Math.floor(total / 3600);
    const mins = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
  }

  /* ------------------------------------------------------------------------ */
  /* Internal helpers                                                         */
  /* ------------------------------------------------------------------------ */

  _handleTick() {
    if (!this._active || this._mode !== 'countdown') {
      this._clearTimer();
      return;
    }

    const remainingMs = Math.max(0, this._endTimeMs - Date.now());
    const remainingSec = Math.ceil(remainingMs / 1000);
    this._remainingSec = remainingSec;

    // Smoothly fade volume from 1.0 down to 0.05 during the final 10 seconds
    const fadeWindowMs = Math.min(FADE_DURATION_MS, this._totalMs);
    if (remainingMs <= fadeWindowMs && fadeWindowMs > 0) {
      const progress = Math.min(1, Math.max(0, 1 - remainingMs / fadeWindowMs));
      // Smooth cosine ease for natural-sounding volume fade-out
      const eased = 0.5 - 0.5 * Math.cos(progress * Math.PI);
      const factor = 1.0 - eased * (1.0 - MIN_FADE_VOLUME);
      const clamped = Math.max(MIN_FADE_VOLUME, Math.min(1.0, Math.round(factor * 1000) / 1000));
      this._setFadeVolume(clamped);
    }

    if (remainingMs <= 0) {
      this._clearTimer();
      this._setFadeVolume(MIN_FADE_VOLUME);
      this._resetState();
      this._emitTick();
      this._triggerFinishAndRestore();
      return;
    }

    if (remainingSec !== this._lastReportedSec) {
      this._lastReportedSec = remainingSec;
      this._emitTick();
    }
  }

  _triggerFinishAndRestore() {
    let result;
    try {
      result = this._onFinish();
    } catch {
      this._setFadeVolume(1.0);
      return;
    }

    if (result && typeof result.then === 'function') {
      result.then(
        () => {
          if (!this._active) this._setFadeVolume(1.0);
        },
        () => {
          if (!this._active) this._setFadeVolume(1.0);
        }
      );
    } else {
      this._setFadeVolume(1.0);
    }
  }

  _setFadeVolume(factor) {
    if (factor !== this._lastVolumeFactor) {
      this._lastVolumeFactor = factor;
      try {
        this._onFadeVolume(factor);
      } catch {
        // Ignore callback errors so timer lifecycle stays intact
      }
    }
  }

  _emitTick() {
    try {
      this._onTick(this.getState());
    } catch {
      // Ignore callback errors
    }
  }

  _clearTimer() {
    if (this._intervalId !== null) {
      clearInterval(this._intervalId);
      this._intervalId = null;
    }
  }

  _resetState() {
    this._active = false;
    this._mode = 'off';
    this._remainingSec = 0;
    this._totalMs = 0;
    this._endTimeMs = 0;
    this._lastReportedSec = -1;
  }
}

export default SleepTimer;
