/**
 * MediaDB — IndexedDB persistence layer & local media importer for LarkPulse.
 *
 * Database: LarkPulseDB (v1)
 * Object stores:
 *  - tracks    (keyPath: 'id')
 *  - playlists (keyPath: 'id')
 *  - settings  (keyPath: 'key')
 */

export const DB_NAME = 'LarkPulseDB';
export const DB_VERSION = 1;

export const AUDIO_EXTENSIONS = new Set([
  'mp3',
  'flac',
  'wav',
  'm4a',
  'opus',
  'aac',
  'ogg',
]);

export const VIDEO_EXTENSIONS = new Set([
  'mp4',
  'webm',
  'mov',
  'mkv',
]);

export const LYRIC_EXTENSIONS = new Set(['lrc']);

const MIME_BY_EXT = {
  mp3: 'audio/mpeg',
  flac: 'audio/flac',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  opus: 'audio/opus',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  mkv: 'video/x-matroska',
};

function generateId(prefix = 'id') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

function getExtension(fileName = '') {
  const idx = fileName.lastIndexOf('.');
  if (idx <= 0 || idx === fileName.length - 1) return '';
  return fileName.slice(idx + 1).toLowerCase();
}

function getBaseName(fileName = '') {
  const idx = fileName.lastIndexOf('.');
  return idx > 0 ? fileName.slice(0, idx) : fileName;
}

function normalizeMatchKey(name = '') {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

function extractFolder(file) {
  const rel = file?.webkitRelativePath || '';
  if (!rel || !rel.includes('/')) {
    return 'Local Files';
  }
  const parts = rel.split('/').filter(Boolean);
  if (parts.length <= 1) {
    return 'Local Files';
  }
  return parts.slice(0, -1).join('/');
}

/**
 * Parses basic "Artist - Title" metadata from a filename (without extension).
 * Handles optional leading track numbers like "01 - Artist - Title" or "02. Song Name".
 */
function parseArtistAndTitle(baseName) {
  let cleaned = (baseName || '').trim();
  if (!cleaned) {
    return { artist: 'Unknown Artist', title: 'Untitled' };
  }

  // Normalize underscores only when the filename contains no spaces
  if (!cleaned.includes(' ') && cleaned.includes('_')) {
    cleaned = cleaned.replace(/_/g, ' ').trim();
  }

  // Strip leading track numbers such as "01 - ", "01. ", "1) "
  const trackNumMatch = cleaned.match(/^\d{1,3}\s*(?:[.)]|[-–—])\s*(.+)$/);
  if (trackNumMatch && trackNumMatch[1]) {
    cleaned = trackNumMatch[1].trim();
  }

  // Split on " - ", " – ", or " — "
  const sepMatch = cleaned.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (sepMatch) {
    const artist = sepMatch[1].trim();
    const title = sepMatch[2].trim();
    if (artist && title) {
      return { artist, title };
    }
  }

  return {
    artist: 'Unknown Artist',
    title: cleaned,
  };
}

/**
 * Probes real media duration (and dimensions for video) using a temporary
 * <audio> or <video> element. Resolves safely on timeout or error.
 */
function probeMediaMetadata(file, isVideo, timeoutMs = 6000) {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) {
    return Promise.resolve({ duration: 0, width: 0, height: 0 });
  }

  return new Promise((resolve) => {
    const el = document.createElement(isVideo ? 'video' : 'audio');
    el.preload = 'metadata';
    el.muted = true;
    if (isVideo) {
      el.playsInline = true;
    }

    const objectUrl = URL.createObjectURL(file);
    let settled = false;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      el.removeEventListener('loadedmetadata', onLoaded);
      el.removeEventListener('durationchange', onDurationChange);
      el.removeEventListener('error', onError);
      try {
        el.pause();
        el.removeAttribute('src');
        el.load();
      } catch {
        // Ignore cleanup errors on detached media elements
      }
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // Ignore revoke errors
      }
      resolve(result);
    };

    const readMeta = () => {
      const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
      const width = isVideo ? (el.videoWidth || 0) : 0;
      const height = isVideo ? (el.videoHeight || 0) : 0;
      return { duration: dur, width, height };
    };

    const onLoaded = () => {
      const meta = readMeta();
      if (meta.duration > 0) {
        finish(meta);
      } else {
        // Some WebM/OGG files resolve duration slightly after loadedmetadata
        setTimeout(() => finish(readMeta()), 250);
      }
    };

    const onDurationChange = () => {
      const meta = readMeta();
      if (meta.duration > 0) {
        finish(meta);
      }
    };

    const onError = () => {
      finish({ duration: 0, width: 0, height: 0 });
    };

    const timer = setTimeout(() => {
      finish(readMeta());
    }, timeoutMs);

    el.addEventListener('loadedmetadata', onLoaded);
    el.addEventListener('durationchange', onDurationChange);
    el.addEventListener('error', onError);
    el.src = objectUrl;
  });
}

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB request failed'));
  });
}

function transactionToPromise(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
  });
}

export class MediaDB {
  constructor() {
    this.db = null;
    this._openPromise = null;
    this._objectUrls = new Map();
    this._anonymousUrls = new Set();
  }

  /**
   * Opens (or reuses) the LarkPulseDB IndexedDB database.
   * @returns {Promise<IDBDatabase>}
   */
  async open() {
    if (this.db) {
      return this.db;
    }
    if (this._openPromise) {
      return this._openPromise;
    }

    if (typeof indexedDB === 'undefined') {
      throw new Error('IndexedDB is not available in this environment.');
    }

    this._openPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = event.target.result;

        if (!db.objectStoreNames.contains('tracks')) {
          const trackStore = db.createObjectStore('tracks', { keyPath: 'id' });
          trackStore.createIndex('folder', 'folder', { unique: false });
          trackStore.createIndex('mediaType', 'mediaType', { unique: false });
          trackStore.createIndex('addedAt', 'addedAt', { unique: false });
        }

        if (!db.objectStoreNames.contains('playlists')) {
          const playlistStore = db.createObjectStore('playlists', { keyPath: 'id' });
          playlistStore.createIndex('updatedAt', 'updatedAt', { unique: false });
        }

        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings', { keyPath: 'key' });
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          if (this.db === db) {
            this.db = null;
            this._openPromise = null;
          }
        };
        this.db = db;
        resolve(db);
      };

      request.onerror = () => {
        this._openPromise = null;
        reject(request.error || new Error('Failed to open LarkPulseDB'));
      };

      request.onblocked = () => {
        this._openPromise = null;
        reject(new Error('Opening LarkPulseDB was blocked by another connection'));
      };
    });

    return this._openPromise;
  }

  async _getDB() {
    return this.db || this.open();
  }

  /* ------------------------------------------------------------------------ */
  /* Tracks                                                                   */
  /* ------------------------------------------------------------------------ */

  async getAllTracks() {
    const db = await this._getDB();
    const tx = db.transaction('tracks', 'readonly');
    const store = tx.objectStore('tracks');
    const tracks = await requestToPromise(store.getAll());
    await transactionToPromise(tx);
    return tracks || [];
  }

  async saveTrack(track) {
    if (!track || typeof track !== 'object') {
      throw new TypeError('saveTrack requires a track object');
    }
    const db = await this._getDB();
    const now = Date.now();
    const lyricsText =
      typeof track.lyrics === 'string'
        ? track.lyrics
        : typeof track.lrc === 'string'
          ? track.lrc
          : '';

    const record = {
      ...track,
      id: track.id || generateId('trk'),
      lyrics: lyricsText,
      lrc: lyricsText,
      addedAt: track.addedAt ?? now,
      updatedAt: now,
    };

    const tx = db.transaction('tracks', 'readwrite');
    const store = tx.objectStore('tracks');
    await requestToPromise(store.put(record));
    await transactionToPromise(tx);
    return record;
  }

  async updateTrack(id, patch = {}) {
    if (!id) return null;
    const db = await this._getDB();
    const tx = db.transaction('tracks', 'readwrite');
    const store = tx.objectStore('tracks');
    const existing = await requestToPromise(store.get(id));

    if (!existing) {
      await transactionToPromise(tx);
      return null;
    }

    const syncedPatch = { ...patch };
    if (typeof patch.lyrics === 'string' && patch.lrc === undefined) {
      syncedPatch.lrc = patch.lyrics;
    } else if (typeof patch.lrc === 'string' && patch.lyrics === undefined) {
      syncedPatch.lyrics = patch.lrc;
    }

    const updated = {
      ...existing,
      ...syncedPatch,
      id: existing.id,
      updatedAt: Date.now(),
    };

    await requestToPromise(store.put(updated));
    await transactionToPromise(tx);

    // If blob changed, invalidate cached object URL so a fresh URL is created on next access
    if (patch.blob && patch.blob !== existing.blob && this._objectUrls.has(id)) {
      this._revokeSingleUrl(id);
    }

    return updated;
  }

  async deleteTrack(id) {
    if (!id) return false;
    const db = await this._getDB();
    const tx = db.transaction('tracks', 'readwrite');
    const store = tx.objectStore('tracks');
    await requestToPromise(store.delete(id));
    await transactionToPromise(tx);
    this._revokeSingleUrl(id);
    return true;
  }

  /* ------------------------------------------------------------------------ */
  /* Playlists                                                                */
  /* ------------------------------------------------------------------------ */

  async getAllPlaylists() {
    const db = await this._getDB();
    const tx = db.transaction('playlists', 'readonly');
    const store = tx.objectStore('playlists');
    const playlists = await requestToPromise(store.getAll());
    await transactionToPromise(tx);
    return playlists || [];
  }

  async savePlaylist(playlist) {
    if (!playlist || typeof playlist !== 'object') {
      throw new TypeError('savePlaylist requires a playlist object');
    }
    const db = await this._getDB();
    const now = Date.now();
    const record = {
      ...playlist,
      id: playlist.id || generateId('pl'),
      name: (playlist.name || 'Untitled Playlist').trim(),
      trackIds: Array.isArray(playlist.trackIds) ? [...playlist.trackIds] : [],
      createdAt: playlist.createdAt ?? now,
      updatedAt: now,
    };

    const tx = db.transaction('playlists', 'readwrite');
    const store = tx.objectStore('playlists');
    await requestToPromise(store.put(record));
    await transactionToPromise(tx);
    return record;
  }

  async deletePlaylist(id) {
    if (!id) return false;
    const db = await this._getDB();
    const tx = db.transaction('playlists', 'readwrite');
    const store = tx.objectStore('playlists');
    await requestToPromise(store.delete(id));
    await transactionToPromise(tx);
    return true;
  }

  async reorderPlaylistTracks(playlistId, orderedTrackIds) {
    if (!playlistId) return null;
    const db = await this._getDB();
    const tx = db.transaction('playlists', 'readwrite');
    const store = tx.objectStore('playlists');
    const existing = await requestToPromise(store.get(playlistId));

    if (!existing) {
      await transactionToPromise(tx);
      return null;
    }

    const updated = {
      ...existing,
      trackIds: Array.isArray(orderedTrackIds) ? [...orderedTrackIds] : [],
      updatedAt: Date.now(),
    };

    await requestToPromise(store.put(updated));
    await transactionToPromise(tx);
    return updated;
  }

  /* ------------------------------------------------------------------------ */
  /* Settings                                                                 */
  /* ------------------------------------------------------------------------ */

  async getSetting(key, fallback = null) {
    if (!key) return fallback;
    const db = await this._getDB();
    const tx = db.transaction('settings', 'readonly');
    const store = tx.objectStore('settings');
    const entry = await requestToPromise(store.get(key));
    await transactionToPromise(tx);
    if (!entry || entry.value === undefined) {
      return fallback;
    }
    return entry.value;
  }

  async setSetting(key, value) {
    if (!key) {
      throw new TypeError('setSetting requires a key');
    }
    const db = await this._getDB();
    const tx = db.transaction('settings', 'readwrite');
    const store = tx.objectStore('settings');
    await requestToPromise(store.put({ key, value, updatedAt: Date.now() }));
    await transactionToPromise(tx);
    return value;
  }

  /* ------------------------------------------------------------------------ */
  /* File & Folder Importer (Audio, Video, .lrc Lyrics)                       */
  /* ------------------------------------------------------------------------ */

  /**
   * Imports a mixed FileList or Array<File> containing audio, video, and .lrc files.
   * Automatically pairs .lrc files to both newly imported and existing tracks by base filename,
   * extracts folder names from webkitRelativePath, parses "Artist - Title", probes real
   * media duration, and persists Blobs into IndexedDB.
   *
   * @param {FileList | File[]} fileList
   * @returns {Promise<{ addedTracks: Array<object>, matchedLyrics: Array<object> }>}
   */
  async importFiles(fileList) {
    const files = Array.from(fileList || []).filter(Boolean);
    const addedTracks = [];
    const matchedLyrics = [];

    if (files.length === 0) {
      return { addedTracks, matchedLyrics };
    }

    await this._getDB();

    const mediaFiles = [];
    const lrcFiles = [];

    for (const file of files) {
      const ext = getExtension(file.name);
      if (LYRIC_EXTENSIONS.has(ext)) {
        lrcFiles.push(file);
      } else if (
        AUDIO_EXTENSIONS.has(ext) ||
        VIDEO_EXTENSIONS.has(ext) ||
        (file.type && (file.type.startsWith('audio/') || file.type.startsWith('video/')))
      ) {
        mediaFiles.push(file);
      }
    }

    // Read all incoming .lrc files into lookup maps (folder+baseName and baseName)
    const lrcByFolderAndBase = new Map();
    const lrcByBase = new Map();
    const usedLrcFiles = new Set();

    for (const lrcFile of lrcFiles) {
      try {
        const text = await lrcFile.text();
        const baseKey = normalizeMatchKey(getBaseName(lrcFile.name));
        const folder = extractFolder(lrcFile);
        const entry = {
          fileName: lrcFile.name,
          baseKey,
          folder,
          text,
        };
        lrcByFolderAndBase.set(`${folder.toLowerCase()}::${baseKey}`, entry);
        if (!lrcByBase.has(baseKey)) {
          lrcByBase.set(baseKey, entry);
        }
      } catch {
        // Skip unreadable .lrc files gracefully
      }
    }

    const findMatchingLrc = (folder, baseName) => {
      const baseKey = normalizeMatchKey(baseName);
      const exactKey = `${(folder || 'Local Files').toLowerCase()}::${baseKey}`;
      return lrcByFolderAndBase.get(exactKey) || lrcByBase.get(baseKey) || null;
    };

    // Process each audio/video file
    for (const file of mediaFiles) {
      const ext = getExtension(file.name);
      const isVideo =
        VIDEO_EXTENSIONS.has(ext) ||
        (!AUDIO_EXTENSIONS.has(ext) && Boolean(file.type && file.type.startsWith('video/')));
      const baseName = getBaseName(file.name);
      const folder = extractFolder(file);
      const { artist, title } = parseArtistAndTitle(baseName);
      const mimeType = file.type || MIME_BY_EXT[ext] || (isVideo ? 'video/mp4' : 'audio/mpeg');

      const meta = await probeMediaMetadata(file, isVideo);
      const lrcMatch = findMatchingLrc(folder, baseName);

      const now = Date.now();
      const track = {
        id: generateId(isVideo ? 'vid' : 'trk'),
        title,
        artist,
        album: folder !== 'Local Files' ? folder.split('/').pop() : 'Local Files',
        genre: '',
        year: '',
        folder,
        fileName: file.name,
        baseName,
        ext,
        mimeType,
        mediaType: isVideo ? 'video' : 'audio',
        isVideo,
        duration: meta.duration,
        width: meta.width,
        height: meta.height,
        size: file.size || 0,
        cover: null,
        favorite: false,
        playCount: 0,
        lyrics: lrcMatch ? lrcMatch.text : '',
        lrc: lrcMatch ? lrcMatch.text : '',
        blob: file,
        source: 'local',
        addedAt: now,
        updatedAt: now,
      };

      const saved = await this.saveTrack(track);
      addedTracks.push(saved);

      if (lrcMatch) {
        usedLrcFiles.add(lrcMatch.fileName);
        matchedLyrics.push({
          trackId: saved.id,
          trackTitle: saved.title,
          lrcFileName: lrcMatch.fileName,
          lyrics: lrcMatch.text,
          isExistingTrack: false,
        });
      }
    }

    // Pair any remaining (or standalone) .lrc files against existing tracks in IndexedDB
    if (lrcFiles.length > 0) {
      const existingTracks = await this.getAllTracks();
      const addedIds = new Set(addedTracks.map((t) => t.id));

      for (const existing of existingTracks) {
        if (addedIds.has(existing.id)) continue;

        const existingBase =
          existing.baseName ||
          (existing.fileName ? getBaseName(existing.fileName) : existing.title || '');
        if (!existingBase) continue;

        const lrcMatch = findMatchingLrc(existing.folder, existingBase);
        if (lrcMatch) {
          await this.updateTrack(existing.id, {
            lyrics: lrcMatch.text,
            lrc: lrcMatch.text,
          });
          matchedLyrics.push({
            trackId: existing.id,
            trackTitle: existing.title,
            lrcFileName: lrcMatch.fileName,
            lyrics: lrcMatch.text,
            isExistingTrack: true,
          });
        }
      }
    }

    return { addedTracks, matchedLyrics };
  }

  /* ------------------------------------------------------------------------ */
  /* Object URL Lifecycle Helpers                                             */
  /* ------------------------------------------------------------------------ */

  /**
   * Turns a persisted track (containing a Blob) into a cached playable object URL,
   * or returns track.url/track.src for non-Blob tracks.
   *
   * @param {object} track
   * @returns {string | null}
   */
  createTrackObjectUrl(track) {
    if (!track) return null;

    if (typeof Blob !== 'undefined' && track.blob instanceof Blob) {
      if (track.id && this._objectUrls.has(track.id)) {
        return this._objectUrls.get(track.id);
      }

      const url = URL.createObjectURL(track.blob);
      if (track.id) {
        this._objectUrls.set(track.id, url);
      } else {
        this._anonymousUrls.add(url);
      }
      return url;
    }

    return track.url || track.src || null;
  }

  _revokeSingleUrl(trackId) {
    const url = this._objectUrls.get(trackId);
    if (url) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore revoke errors
      }
      this._objectUrls.delete(trackId);
    }
  }

  /**
   * Revokes all object URLs created by this MediaDB instance to prevent memory leaks.
   */
  revokeTrackUrls() {
    for (const url of this._objectUrls.values()) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore revoke errors
      }
    }
    this._objectUrls.clear();

    for (const url of this._anonymousUrls) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore revoke errors
      }
    }
    this._anonymousUrls.clear();
  }
}

export default MediaDB;
