/**
 * LarkPulse Ringtone Cutter & Waveform Studio
 * Decodes audio into 140 normalized waveform peaks, renders crisp HiDPI selection canvas,
 * previews trimmed slices via Web Audio API, and exports valid stereo 16-bit PCM WAV Blobs.
 */

const NUM_PEAKS = 140;

function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

function hexToRgba(color, alpha) {
  if (typeof color !== 'string') return `rgba(139, 92, 246, ${alpha})`;
  const trimmed = color.trim();
  if (trimmed.startsWith('#')) {
    let hex = trimmed.slice(1);
    if (hex.length === 3) {
      hex = hex
        .split('')
        .map((c) => c + c)
        .join('');
    }
    if (hex.length === 6) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        return `rgba(${r}, ${g}, ${b}, ${alpha})`;
      }
    }
  }
  return `rgba(139, 92, 246, ${alpha})`;
}

export class RingtoneCutter {
  constructor() {
    this._previewCtx = null;
    this._activePreview = null;
  }

  _getPlaybackContext() {
    const AudioCtx =
      typeof window !== 'undefined'
        ? window.AudioContext || window.webkitAudioContext
        : null;
    if (!AudioCtx) {
      throw new Error('Web Audio API is not supported in this browser.');
    }
    if (!this._previewCtx || this._previewCtx.state === 'closed') {
      this._previewCtx = new AudioCtx();
    }
    return this._previewCtx;
  }

  /**
   * Fetches and decodes an audio URL into an AudioBuffer and 140 normalized peaks.
   * @param {string} url
   * @returns {Promise<{ audioBuffer: AudioBuffer, peaks: Float32Array, duration: number }>}
   */
  async decodeAudio(url) {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to fetch audio (${response.status})`);
    }
    const arrayBuffer = await response.arrayBuffer();

    let audioBuffer;
    const OfflineCtx =
      typeof window !== 'undefined'
        ? window.OfflineAudioContext || window.webkitOfflineAudioContext
        : null;

    if (OfflineCtx) {
      const offline = new OfflineCtx(2, 1, 44100);
      audioBuffer = await offline.decodeAudioData(arrayBuffer.slice(0));
    } else {
      const ctx = this._getPlaybackContext();
      audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
    }

    const peaks = this._computePeaks(audioBuffer, NUM_PEAKS);
    return {
      audioBuffer,
      peaks,
      duration: audioBuffer.duration,
    };
  }

  /**
   * Computes `count` normalized waveform peaks across all channels using a peak/RMS blend.
   */
  _computePeaks(audioBuffer, count = NUM_PEAKS) {
    const peaks = new Float32Array(count);
    const totalSamples = audioBuffer.length;
    const numChannels = audioBuffer.numberOfChannels;
    if (totalSamples === 0 || numChannels === 0) return peaks;

    const channels = [];
    for (let ch = 0; ch < numChannels; ch++) {
      channels.push(audioBuffer.getChannelData(ch));
    }

    const blockSize = Math.max(1, Math.floor(totalSamples / count));
    // Stride to keep decoding instantaneous even for long 10-minute tracks
    const stride = Math.max(1, Math.floor(blockSize / 256));
    let maxVal = 0.0001;

    for (let i = 0; i < count; i++) {
      const start = i * blockSize;
      const end = Math.min(totalSamples, start + blockSize);
      let blockPeak = 0;
      let sumSq = 0;
      let samplesRead = 0;

      for (let s = start; s < end; s += stride) {
        let val = 0;
        for (let ch = 0; ch < numChannels; ch++) {
          const abs = Math.abs(channels[ch][s]);
          if (abs > val) val = abs;
        }
        if (val > blockPeak) blockPeak = val;
        sumSq += val * val;
        samplesRead++;
      }

      const rms = samplesRead > 0 ? Math.sqrt(sumSq / samplesRead) : 0;
      const blended = blockPeak * 0.6 + rms * 0.4;
      peaks[i] = blended;
      if (blended > maxVal) maxVal = blended;
    }

    for (let i = 0; i < count; i++) {
      peaks[i] = clamp(peaks[i] / maxVal, 0.06, 1.0);
    }

    return peaks;
  }

  /**
   * Renders crisp HiDPI waveform with dim outer bars, glowing accent selection,
   * draggable start/end handles, and live playhead indicator.
   */
  drawWaveform(
    canvas,
    peaks,
    startRatio = 0,
    endRatio = 1,
    playheadRatio = null,
    accentColor = '#8b5cf6'
  ) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    const cssWidth = canvas.clientWidth || canvas.width || 600;
    const cssHeight = canvas.clientHeight || canvas.height || 140;
    const targetW = Math.round(cssWidth * dpr);
    const targetH = Math.round(cssHeight * dpr);

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, cssWidth, cssHeight);

    const padX = 12;
    const drawW = Math.max(1, cssWidth - padX * 2);
    const centerY = cssHeight / 2;
    const maxBarH = cssHeight * 0.72;

    const sRatio = clamp(Math.min(startRatio, endRatio), 0, 1);
    const eRatio = clamp(Math.max(startRatio, endRatio), 0, 1);
    const startX = padX + sRatio * drawW;
    const endX = padX + eRatio * drawW;

    // Shaded selection backdrop
    const selGrad = ctx.createLinearGradient(0, 0, 0, cssHeight);
    selGrad.addColorStop(0, hexToRgba(accentColor, 0.24));
    selGrad.addColorStop(0.5, hexToRgba(accentColor, 0.1));
    selGrad.addColorStop(1, hexToRgba(accentColor, 0.24));
    ctx.fillStyle = selGrad;
    ctx.fillRect(startX, 4, Math.max(0, endX - startX), cssHeight - 8);

    // Subtle center baseline
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padX, centerY);
    ctx.lineTo(padX + drawW, centerY);
    ctx.stroke();

    // Waveform bars
    const count = peaks && peaks.length ? peaks.length : NUM_PEAKS;
    const step = drawW / count;
    const barW = Math.max(1.8, step * 0.62);

    const activeGrad = ctx.createLinearGradient(0, centerY - maxBarH / 2, 0, centerY + maxBarH / 2);
    activeGrad.addColorStop(0, '#ffffff');
    activeGrad.addColorStop(0.28, accentColor);
    activeGrad.addColorStop(0.72, accentColor);
    activeGrad.addColorStop(1, hexToRgba(accentColor, 0.72));

    for (let i = 0; i < count; i++) {
      const ratio = (i + 0.5) / count;
      const amp = peaks && peaks.length ? peaks[i] : 0.15;
      const barH = Math.max(4, amp * maxBarH);
      const x = padX + i * step + (step - barW) * 0.5;
      const y = centerY - barH * 0.5;
      const inSelection = ratio >= sRatio && ratio <= eRatio;

      ctx.save();
      if (inSelection) {
        ctx.fillStyle = activeGrad;
        ctx.shadowColor = hexToRgba(accentColor, 0.65);
        ctx.shadowBlur = 8;
      } else {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
      }

      const r = Math.min(barW * 0.5, barH * 0.5);
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(x, y, barW, barH, r);
      } else {
        ctx.rect(x, y, barW, barH);
      }
      ctx.fill();
      ctx.restore();
    }

    // Selection top/bottom accent borders
    ctx.strokeStyle = hexToRgba(accentColor, 0.85);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(startX, 4);
    ctx.lineTo(endX, 4);
    ctx.moveTo(startX, cssHeight - 4);
    ctx.lineTo(endX, cssHeight - 4);
    ctx.stroke();

    // Draw draggable Start & End handles
    const drawHandle = (x, label) => {
      ctx.save();
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = 2.5;
      ctx.shadowColor = hexToRgba(accentColor, 0.85);
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.moveTo(x, 4);
      ctx.lineTo(x, cssHeight - 4);
      ctx.stroke();

      // Top pill grip
      const pillW = 16;
      const pillH = 22;
      const pillX = x - pillW / 2;
      const pillY = 2;

      ctx.fillStyle = accentColor;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(pillX, pillY, pillW, pillH, 6);
      } else {
        ctx.rect(pillX, pillY, pillW, pillH);
      }
      ctx.fill();

      // Label inside pill ('A' / 'B')
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#09090b';
      ctx.font = '700 10px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x, pillY + pillH / 2 + 0.5);

      // Bottom anchor dot
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(x, cssHeight - 7, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    drawHandle(startX, 'A');
    drawHandle(endX, 'B');

    // Live playhead indicator
    if (
      playheadRatio !== null &&
      playheadRatio !== undefined &&
      Number.isFinite(playheadRatio) &&
      playheadRatio >= 0 &&
      playheadRatio <= 1
    ) {
      const px = padX + playheadRatio * drawW;
      ctx.save();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.shadowColor = 'rgba(255, 255, 255, 0.9)';
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.moveTo(px, 6);
      ctx.lineTo(px, cssHeight - 6);
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(px, centerY, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }

  /**
   * Previews the selected audio slice via Web Audio API and reports progress.
   * @returns {{ stop: () => void }}
   */
  previewSlice(audioBuffer, startSec, endSec, onProgress, onEnd) {
    if (this._activePreview) {
      this._activePreview.stop();
      this._activePreview = null;
    }

    if (!audioBuffer) {
      if (typeof onEnd === 'function') onEnd();
      return { stop() {} };
    }

    const duration = audioBuffer.duration || 0;
    const clampedStart = clamp(Number(startSec) || 0, 0, duration);
    const clampedEnd = clamp(Number(endSec) || duration, clampedStart, duration);
    const sliceDur = clampedEnd - clampedStart;

    if (sliceDur <= 0.02) {
      if (typeof onEnd === 'function') onEnd();
      return { stop() {} };
    }

    const ctx = this._getPlaybackContext();
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;

    // Click-free micro fade-in/out envelope
    const envGain = ctx.createGain();
    const now = ctx.currentTime;
    const fadeSec = Math.min(0.012, sliceDur * 0.2);
    envGain.gain.setValueAtTime(0.001, now);
    envGain.gain.linearRampToValueAtTime(1.0, now + fadeSec);
    envGain.gain.setValueAtTime(1.0, now + Math.max(fadeSec, sliceDur - fadeSec));
    envGain.gain.linearRampToValueAtTime(0.001, now + sliceDur);

    source.connect(envGain);
    envGain.connect(ctx.destination);

    let stopped = false;
    let rafId = null;
    const startedAt = ctx.currentTime;

    const cleanup = (triggerEnd) => {
      if (stopped) return;
      stopped = true;
      if (rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
      }
      try {
        source.onended = null;
        source.stop();
      } catch {
        // Source may already be stopped
      }
      try {
        source.disconnect();
        envGain.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      if (this._activePreview === handle) {
        this._activePreview = null;
      }
      if (triggerEnd && typeof onEnd === 'function') {
        onEnd();
      }
    };

    const tick = () => {
      if (stopped) return;
      const elapsed = ctx.currentTime - startedAt;
      const currentSec = clamp(clampedStart + elapsed, clampedStart, clampedEnd);
      const ratio = duration > 0 ? currentSec / duration : 0;

      if (typeof onProgress === 'function') {
        onProgress(currentSec, ratio);
      }

      if (elapsed < sliceDur && typeof requestAnimationFrame === 'function') {
        rafId = requestAnimationFrame(tick);
      }
    };

    source.onended = () => cleanup(true);
    source.start(now, clampedStart, sliceDur);

    if (typeof requestAnimationFrame === 'function') {
      rafId = requestAnimationFrame(tick);
    }

    const handle = {
      stop: () => cleanup(false),
    };
    this._activePreview = handle;
    return handle;
  }

  /**
   * Encodes the trimmed AudioBuffer region into a valid stereo 16-bit PCM WAV Blob.
   * @returns {Blob}
   */
  exportTrimmedWav(audioBuffer, startSec, endSec) {
    if (!audioBuffer) {
      throw new Error('Cannot export WAV: AudioBuffer is required.');
    }

    const sampleRate = audioBuffer.sampleRate || 44100;
    const totalFrames = audioBuffer.length;
    const startFrame = clamp(Math.floor((Number(startSec) || 0) * sampleRate), 0, Math.max(0, totalFrames - 1));
    const endFrame = clamp(Math.ceil((Number(endSec) || audioBuffer.duration) * sampleRate), startFrame + 1, totalFrames);
    const frameCount = Math.max(1, endFrame - startFrame);

    const chL = audioBuffer.getChannelData(0);
    const chR = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : chL;

    const numChannels = 2;
    const bytesPerSample = 2;
    const dataSize = frameCount * numChannels * bytesPerSample;
    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);

    const writeAscii = (offset, str) => {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    };

    writeAscii(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeAscii(8, 'WAVE');
    writeAscii(12, 'fmt ');
    view.setUint32(16, 16, true); // PCM subchunk size
    view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
    view.setUint16(32, numChannels * bytesPerSample, true);
    view.setUint16(34, 16, true); // BitsPerSample
    writeAscii(36, 'data');
    view.setUint32(40, dataSize, true);

    // Smooth 5ms edge fades to avoid clicks in exported ringtone
    const fadeFrames = Math.min(Math.floor(sampleRate * 0.005), Math.floor(frameCount / 4));

    let offset = 44;
    for (let i = 0; i < frameCount; i++) {
      let env = 1.0;
      if (fadeFrames > 0) {
        if (i < fadeFrames) env = i / fadeFrames;
        else if (i >= frameCount - fadeFrames) env = (frameCount - i) / fadeFrames;
      }

      const sL = clamp(chL[startFrame + i] * env, -1, 1);
      const sR = clamp(chR[startFrame + i] * env, -1, 1);
      view.setInt16(offset, sL < 0 ? Math.round(sL * 32768) : Math.round(sL * 32767), true);
      view.setInt16(offset + 2, sR < 0 ? Math.round(sR * 32768) : Math.round(sR * 32767), true);
      offset += 4;
    }

    return new Blob([buffer], { type: 'audio/wav' });
  }

  /**
   * Triggers a clean browser download for a Blob.
   */
  downloadBlob(blob, filename = 'larkpulse-ringtone.wav') {
    if (!blob || typeof document === 'undefined') return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename || 'larkpulse-ringtone.wav';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
}
