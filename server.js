import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import multer from 'multer';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PUBLIC_DIR = path.join(__dirname, 'public');
const UPLOADS_DIR = path.join(__dirname, 'uploads');
const APP_VERSION = '1.0.0';
const MAX_FILE_SIZE_BYTES = 100 * 1024 * 1024; // 100 MB
const MAX_FILES_PER_REQUEST = 20;

// Ensure uploads directory exists on startup
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const AUDIO_EXTENSIONS = new Set([
  '.mp3', '.wav', '.flac', '.ogg', '.oga', '.m4a', '.aac',
  '.opus', '.wma', '.aif', '.aiff', '.alac', '.mid', '.midi', '.weba',
]);

const VIDEO_EXTENSIONS = new Set([
  '.mp4', '.mkv', '.webm', '.mov', '.m4v', '.avi', '.ogv', '.3gp',
]);

const LYRICS_EXTENSIONS = new Set([
  '.lrc', '.srt', '.vtt', '.txt',
]);

const IMAGE_EXTENSIONS = new Set([
  '.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.svg',
]);

const ALLOWED_EXTENSIONS = new Set([
  ...AUDIO_EXTENSIONS,
  ...VIDEO_EXTENSIONS,
  ...LYRICS_EXTENSIONS,
  ...IMAGE_EXTENSIONS,
]);

const EXT_TO_MIME = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.opus': 'audio/opus',
  '.wma': 'audio/x-ms-wma',
  '.aif': 'audio/aiff',
  '.aiff': 'audio/aiff',
  '.alac': 'audio/mp4',
  '.mid': 'audio/midi',
  '.midi': 'audio/midi',
  '.weba': 'audio/webm',
  '.mp4': 'video/mp4',
  '.mkv': 'video/x-matroska',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.m4v': 'video/x-m4v',
  '.avi': 'video/x-msvideo',
  '.ogv': 'video/ogg',
  '.3gp': 'video/3gpp',
  '.lrc': 'text/plain; charset=utf-8',
  '.srt': 'text/plain; charset=utf-8',
  '.vtt': 'text/vtt; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
};

const ID_PATTERN = /^[a-fA-F0-9_-]{8,64}$/;
const STORED_PREFIX_PATTERN = /^([a-fA-F0-9]{16})--(.+)$/;

/**
 * In-memory registry of uploaded files keyed by file ID.
 * Each entry stores { id, name, storedName, size, mimeType, isVideo, isLyrics, uploadedAt, url }.
 */
const transferRegistry = new Map();

/**
 * Multer/busboy may decode UTF-8 multipart filenames (such as Arabic track titles) as latin1.
 * Recover clean UTF-8 when high-byte latin1 artifacts are detected.
 */
function decodeOriginalFilename(rawName) {
  if (typeof rawName !== 'string' || !rawName) return 'untitled';
  try {
    const looksLikeLatin1Utf8 = /[\u00c0-\u00ff][\u0080-\u00bf]/.test(rawName);
    if (looksLikeLatin1Utf8) {
      const recovered = Buffer.from(rawName, 'latin1').toString('utf8');
      if (!recovered.includes('\uFFFD')) {
        return recovered;
      }
    }
  } catch {
    // Fall through to rawName
  }
  return rawName;
}

/**
 * Sanitize a filename safely while preserving Unicode letters (including Arabic).
 */
function sanitizeFilename(rawName) {
  const decoded = decodeOriginalFilename(rawName);
  const base = path.basename(decoded).normalize('NFC');
  const ext = path.extname(base).toLowerCase();
  const stem = base.slice(0, base.length - ext.length);

  const cleanStem = stem
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*]+/g, ' ')
    .replace(/\.{2,}/g, '.')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 110);

  const safeStem = cleanStem || 'media-file';
  const safeExt = ext.replace(/[^a-z0-9.]/g, '').slice(0, 10);
  return `${safeStem}${safeExt}`;
}

function resolveMimeType(filename, providedMime) {
  const ext = path.extname(filename).toLowerCase();
  const mapped = EXT_TO_MIME[ext];
  if (mapped) return mapped;
  if (providedMime && providedMime !== 'application/octet-stream') {
    return providedMime;
  }
  return 'application/octet-stream';
}

function buildFileDescriptor({ id, name, storedName, size, mimeType, uploadedAt }) {
  const ext = path.extname(name).toLowerCase();
  const resolvedMime = resolveMimeType(name, mimeType);
  const isVideo = VIDEO_EXTENSIONS.has(ext) || resolvedMime.startsWith('video/');
  const isLyrics = LYRICS_EXTENSIONS.has(ext);
  return {
    id,
    name,
    storedName,
    size,
    mimeType: resolvedMime,
    isVideo,
    isLyrics,
    uploadedAt,
    url: `/api/transfer/file/${encodeURIComponent(id)}`,
  };
}

function toPublicDescriptor(entry) {
  return {
    id: entry.id,
    name: entry.name,
    size: entry.size,
    mimeType: entry.mimeType,
    isVideo: entry.isVideo,
    isLyrics: entry.isLyrics,
    uploadedAt: entry.uploadedAt,
    url: entry.url,
  };
}

function isInsideUploadsDir(targetPath) {
  const resolvedBase = path.resolve(UPLOADS_DIR);
  const resolvedTarget = path.resolve(targetPath);
  return resolvedTarget.startsWith(`${resolvedBase}${path.sep}`);
}

/**
 * Scan ./uploads on startup and reconcile registry with disk state.
 */
function syncRegistryFromDisk() {
  let entries;
  try {
    entries = fs.readdirSync(UPLOADS_DIR, { withFileTypes: true });
  } catch {
    return;
  }

  const seenIds = new Set();

  for (const dirent of entries) {
    if (!dirent.isFile()) continue;
    const storedName = dirent.name;
    const fullPath = path.join(UPLOADS_DIR, storedName);
    if (!isInsideUploadsDir(fullPath)) continue;

    let stat;
    try {
      stat = fs.statSync(fullPath);
    } catch {
      continue;
    }

    const match = STORED_PREFIX_PATTERN.exec(storedName);
    let id;
    let displayName;
    if (match) {
      id = match[1];
      displayName = match[2];
    } else {
      id = crypto.createHash('sha256').update(storedName).digest('hex').slice(0, 16);
      displayName = storedName;
    }

    const ext = path.extname(displayName).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) continue;

    seenIds.add(id);
    const existing = transferRegistry.get(id);
    if (!existing || existing.size !== stat.size || existing.storedName !== storedName) {
      transferRegistry.set(
        id,
        buildFileDescriptor({
          id,
          name: displayName,
          storedName,
          size: stat.size,
          mimeType: existing?.mimeType,
          uploadedAt: existing?.uploadedAt || stat.mtime.toISOString(),
        }),
      );
    }
  }

  // Prune entries that no longer exist on disk
  for (const id of transferRegistry.keys()) {
    if (!seenIds.has(id)) {
      transferRegistry.delete(id);
    }
  }
}

function getLocalIPv4Addresses() {
  const interfaces = os.networkInterfaces();
  const ips = [];
  for (const list of Object.values(interfaces)) {
    if (!Array.isArray(list)) continue;
    for (const iface of list) {
      const isIPv4 = iface.family === 'IPv4' || iface.family === 4;
      if (isIPv4 && !iface.internal && iface.address) {
        ips.push(iface.address);
      }
    }
  }
  return [...new Set(ips)];
}

// Initial startup disk scan
syncRegistryFromDisk();

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const id = crypto.randomBytes(8).toString('hex');
    const safeName = sanitizeFilename(file.originalname);
    file.larkId = id;
    file.larkDisplayName = safeName;
    cb(null, `${id}--${safeName}`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: MAX_FILES_PER_REQUEST,
  },
  fileFilter: (_req, file, cb) => {
    const safeName = sanitizeFilename(file.originalname);
    const ext = path.extname(safeName).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      const err = new Error(`Unsupported file type: ${ext || 'unknown'}`);
      err.status = 400;
      err.code = 'UNSUPPORTED_FILE_TYPE';
      return cb(err);
    }
    return cb(null, true);
  },
});

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));

// Static assets
app.use(
  express.static(PUBLIC_DIR, {
    etag: true,
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('sw.js')) {
        res.setHeader('Cache-Control', 'no-cache');
      }
    },
  }),
);

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

// Network & server info for Wi-Fi Transfer Hub
app.get('/api/info', (req, res) => {
  const port = Number(process.env.PORT) || 8080;
  const ips = getLocalIPv4Addresses();
  const hostHeader = req.get('host');
  const protocol = req.protocol || 'http';
  const transferUrl = ips.length > 0
    ? `http://${ips[0]}:${port}`
    : (hostHeader ? `${protocol}://${hostHeader}` : `http://localhost:${port}`);

  res.json({
    port,
    ips,
    transferUrl,
    version: APP_VERSION,
  });
});

// List shared Wi-Fi transfer files
app.get('/api/transfer/files', (_req, res) => {
  syncRegistryFromDisk();
  const files = Array.from(transferRegistry.values())
    .sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime())
    .map(toPublicDescriptor);

  res.json(files);
});

// Upload files via Wi-Fi Transfer Hub (accepts 'files' or 'file' form fields, up to 20 files, 100MB each)
app.post('/api/transfer/upload', upload.any(), (req, res) => {
  const uploadedFiles = Array.isArray(req.files) ? req.files : [];
  if (uploadedFiles.length === 0) {
    return res.status(400).json({ error: 'No files uploaded.' });
  }

  const uploadedAt = new Date().toISOString();
  const descriptors = [];

  for (const file of uploadedFiles) {
    const id = file.larkId || crypto.randomBytes(8).toString('hex');
    const displayName = file.larkDisplayName || sanitizeFilename(file.originalname);
    const entry = buildFileDescriptor({
      id,
      name: displayName,
      storedName: file.filename,
      size: file.size,
      mimeType: file.mimetype,
      uploadedAt,
    });
    transferRegistry.set(id, entry);
    descriptors.push(toPublicDescriptor(entry));
  }

  return res.status(201).json({
    ok: true,
    count: descriptors.length,
    files: descriptors,
  });
});

// Stream a transferred file with full HTTP Range support (206 Partial Content)
app.get('/api/transfer/file/:id', (req, res) => {
  const { id } = req.params;
  if (!ID_PATTERN.test(id)) {
    return res.status(400).json({ error: 'Invalid file ID.' });
  }

  let entry = transferRegistry.get(id);
  if (!entry) {
    syncRegistryFromDisk();
    entry = transferRegistry.get(id);
  }
  if (!entry) {
    return res.status(404).json({ error: 'File not found.' });
  }

  const filePath = path.join(UPLOADS_DIR, entry.storedName);
  if (!isInsideUploadsDir(filePath)) {
    return res.status(403).json({ error: 'Forbidden file path.' });
  }

  let stat;
  try {
    stat = fs.statSync(filePath);
    if (!stat.isFile()) {
      return res.status(404).json({ error: 'File not found.' });
    }
  } catch {
    transferRegistry.delete(id);
    return res.status(404).json({ error: 'File not found.' });
  }

  const totalSize = stat.size;
  const encodedName = encodeURIComponent(entry.name);
  res.setHeader('Content-Type', entry.mimeType);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodedName}`);
  res.setHeader('Cache-Control', 'private, max-age=3600');

  const rangeHeader = req.headers.range;
  if (rangeHeader) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
    if (!match) {
      res.setHeader('Content-Range', `bytes */${totalSize}`);
      return res.status(416).end();
    }

    let start;
    let end;
    const [, startStr, endStr] = match;

    if (startStr === '' && endStr === '') {
      res.setHeader('Content-Range', `bytes */${totalSize}`);
      return res.status(416).end();
    }

    if (startStr === '') {
      // Suffix byte range: last N bytes
      const suffixLength = Number.parseInt(endStr, 10);
      if (Number.isNaN(suffixLength) || suffixLength <= 0) {
        res.setHeader('Content-Range', `bytes */${totalSize}`);
        return res.status(416).end();
      }
      start = Math.max(0, totalSize - suffixLength);
      end = totalSize - 1;
    } else {
      start = Number.parseInt(startStr, 10);
      end = endStr ? Number.parseInt(endStr, 10) : totalSize - 1;
    }

    if (
      Number.isNaN(start) ||
      Number.isNaN(end) ||
      start < 0 ||
      start >= totalSize ||
      end < start
    ) {
      res.setHeader('Content-Range', `bytes */${totalSize}`);
      return res.status(416).end();
    }

    end = Math.min(end, totalSize - 1);
    const chunkSize = end - start + 1;

    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
    res.setHeader('Content-Length', chunkSize);

    const stream = fs.createReadStream(filePath, { start, end });
    stream.on('error', () => {
      if (!res.headersSent) res.status(500).end();
      else res.end();
    });
    return stream.pipe(res);
  }

  res.status(200);
  res.setHeader('Content-Length', totalSize);
  const stream = fs.createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) res.status(500).end();
    else res.end();
  });
  return stream.pipe(res);
});

// Delete a transferred file safely
app.delete('/api/transfer/file/:id', (req, res) => {
  const { id } = req.params;
  if (!ID_PATTERN.test(id)) {
    return res.status(400).json({ error: 'Invalid file ID.' });
  }

  let entry = transferRegistry.get(id);
  if (!entry) {
    syncRegistryFromDisk();
    entry = transferRegistry.get(id);
  }
  if (!entry) {
    return res.status(404).json({ error: 'File not found.' });
  }

  const filePath = path.join(UPLOADS_DIR, entry.storedName);
  if (!isInsideUploadsDir(filePath)) {
    return res.status(403).json({ error: 'Forbidden file path.' });
  }

  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch (err) {
    return res.status(500).json({ error: 'Failed to delete file.', detail: err.message });
  }

  transferRegistry.delete(id);
  return res.json({ ok: true, id });
});

// =========================================================================
// Hybrid AI Studio API (Gemini Helium when GEMINI_API_KEY is set + local fallback)
// =========================================================================

app.use('/api/ai', express.json({ limit: '1mb' }));

async function callGeminiHelium(promptText) {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) return null;

  const response = await fetch('https://generativelanguage.googleapis.com/v1/interactions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      model: 'gemini-helium',
      input: promptText,
      store: false,
    }),
  });

  if (!response.ok) return null;
  const data = await response.json();
  if (typeof data.output_text === 'string' && data.output_text.trim()) {
    return data.output_text.trim();
  }
  const steps = Array.isArray(data.steps) ? data.steps : [];
  const texts = [];
  for (const step of steps) {
    if (step?.type === 'model_output' && Array.isArray(step.content)) {
      for (const item of step.content) {
        if (item?.type === 'text' && item.text) texts.push(item.text);
      }
    }
  }
  return texts.join('\n').trim() || null;
}

app.get('/api/ai/status', (_req, res) => {
  const cloudGemini = Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);
  res.json({
    hybridReady: true,
    cloudGemini,
    model: cloudGemini ? 'gemini-helium' : 'on-device-dsp-ai',
  });
});

app.post('/api/ai/dj', async (req, res) => {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) {
    return res.json({ fallback: true, mode: 'local' });
  }
  try {
    const { prompt, lang = 'ar', currentTrack, tracks = [] } = req.body || {};
    const sysPrompt = `You are LarkPulse AI Music DJ. Reply strictly as compact JSON with keys:
{"reply": "<short helpful reply in ${lang === 'ar' ? 'Arabic' : 'English'}>", "actions": []}
Allowed action objects in actions array:
- {"type":"playSmartPlaylist","name":"...","trackIds":["id1","id2"]}
- {"type":"applyMaster","profile":"auto|headphones|car|club|night|vocal|studio"}
- {"type":"setVocalMode","mode":"normal|karaoke|vocal","intensity":90}
- {"type":"setSleepTimer","minutes":20}
- {"type":"setVisualizer","mode":"harmony|bounce|rise|flow"}
- {"type":"setCrossfade","seconds":6}
- {"type":"harmonicQueue"}
- {"type":"openVinyl"}
Available tracks: ${JSON.stringify(tracks.slice(0, 30))}
Current track: ${JSON.stringify(currentTrack)}
User request: ${String(prompt || '').slice(0, 400)}`;

    const raw = await callGeminiHelium(sysPrompt);
    if (!raw) return res.json({ fallback: true, mode: 'local' });
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return res.json({ fallback: true, mode: 'local' });
    const parsed = JSON.parse(jsonMatch[0]);
    return res.json({
      fallback: false,
      reply: String(parsed.reply || ''),
      actions: Array.isArray(parsed.actions) ? parsed.actions : [],
    });
  } catch {
    return res.json({ fallback: true, mode: 'local' });
  }
});

app.post('/api/ai/lyrics', async (req, res) => {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) {
    return res.json({ fallback: true, mode: 'local' });
  }
  try {
    const { mode, lrcText, targetLang, title, artist, mood, duration, lang } = req.body || {};
    const promptText =
      mode === 'translate'
        ? `Translate each timestamped LRC line into bilingual "Original · Translation" format (target language: ${targetLang === 'en' ? 'English' : 'Arabic'}), keeping every [mm:ss.xx] timestamp verbatim. Output ONLY raw LRC lines:\n${String(lrcText || '').slice(0, 4000)}`
        : `Write 8 poetic synced LRC lyric lines in ${lang === 'ar' ? 'Arabic' : 'English'} for a ${Math.round(duration || 30)}s song titled "${title || 'Song'}" by "${artist || 'Artist'}" (mood: ${mood || 'ambient'}). Output ONLY valid [mm:ss.xx] LRC lines.`;

    const raw = await callGeminiHelium(promptText);
    if (!raw) return res.json({ fallback: true, mode: 'local' });
    const clean = raw.replace(/^```[a-z]*\n?/i, '').replace(/```$/i, '').trim();
    return res.json({ fallback: false, lrc: clean });
  } catch {
    return res.json({ fallback: true, mode: 'local' });
  }
});

// =========================================================================
// Studio FFmpeg Audio & Video Format Converter API
// =========================================================================

const CONVERT_TMP_DIR = path.join(os.tmpdir(), 'ms-studio-ai-convert');
fs.mkdirSync(CONVERT_TMP_DIR, { recursive: true });

let ffmpegAvailable = false;
execFile('ffmpeg', ['-version'], { timeout: 3000 }, (err) => {
  ffmpegAvailable = !err;
});

const convertUpload = multer({
  dest: CONVERT_TMP_DIR,
  limits: { fileSize: 150 * 1024 * 1024, files: 1 },
});

const CONVERT_FORMATS = {
  mp3:  { type: 'audio', mime: 'audio/mpeg',        args: (br, sr, ch) => ['-vn', '-c:a', 'libmp3lame', '-b:a', br, '-ar', sr, '-ac', ch] },
  wav:  { type: 'audio', mime: 'audio/wav',         args: (_b, sr, ch) => ['-vn', '-c:a', 'pcm_s16le', '-ar', sr, '-ac', ch] },
  flac: { type: 'audio', mime: 'audio/flac',        args: (_b, sr, ch) => ['-vn', '-c:a', 'flac', '-ar', sr, '-ac', ch] },
  m4a:  { type: 'audio', mime: 'audio/mp4',         args: (br, sr, ch) => ['-vn', '-c:a', 'aac', '-b:a', br, '-ar', sr, '-ac', ch] },
  ogg:  { type: 'audio', mime: 'audio/ogg',         args: (br, sr, ch) => ['-vn', '-c:a', 'libvorbis', '-b:a', br, '-ar', sr, '-ac', ch] },
  opus: { type: 'audio', mime: 'audio/opus',        args: (br, sr, ch) => ['-vn', '-c:a', 'libopus', '-b:a', br, '-ar', '48000', '-ac', ch] },
  mp4:  { type: 'video', mime: 'video/mp4',         args: (br, sr, ch) => ['-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', br, '-ar', sr, '-ac', ch, '-movflags', '+faststart'] },
  webm: { type: 'video', mime: 'video/webm',        args: (br, _s, ch) => ['-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '5', '-c:a', 'libopus', '-b:a', br, '-ac', ch] },
  mkv:  { type: 'video', mime: 'video/x-matroska',  args: (br, sr, ch) => ['-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', br, '-ar', sr, '-ac', ch] },
  mov:  { type: 'video', mime: 'video/quicktime',   args: (br, sr, ch) => ['-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', br, '-ar', sr, '-ac', ch] },
  gif:  { type: 'video', mime: 'image/gif',         args: () => ['-t', '10', '-vf', 'fps=12,scale=480:-1:flags=lanczos'] },
};

const ALLOWED_BITRATES = new Set(['128k', '192k', '256k', '320k']);
const ALLOWED_SAMPLE_RATES = new Set(['22050', '44100', '48000']);
const ALLOWED_CHANNELS = new Set(['1', '2']);
const ALLOWED_RES = new Set(['original', '1080', '720', '480']);

function runExecFile(cmd, args, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(stderr || err.message));
      resolve({ stdout, stderr });
    });
  });
}

async function probeHasVideoStream(inputPath) {
  try {
    const { stdout } = await runExecFile('ffprobe', [
      '-v', 'error',
      '-select_streams', 'v:0',
      '-show_entries', 'stream=codec_type',
      '-of', 'csv=p=0',
      inputPath,
    ], 10000);
    return stdout.trim().includes('video');
  } catch {
    return false;
  }
}

app.get('/api/convert/capabilities', (_req, res) => {
  res.json({
    ffmpeg: ffmpegAvailable,
    audioFormats: Object.keys(CONVERT_FORMATS).filter((k) => CONVERT_FORMATS[k].type === 'audio'),
    videoFormats: Object.keys(CONVERT_FORMATS).filter((k) => CONVERT_FORMATS[k].type === 'video'),
  });
});

app.post('/api/convert', convertUpload.single('file'), async (req, res) => {
  const inputPath = req.file?.path;
  const format = String(req.body?.format || 'mp3').toLowerCase().trim();
  const bitrate = ALLOWED_BITRATES.has(req.body?.bitrate) ? req.body.bitrate : '192k';
  const sampleRate = ALLOWED_SAMPLE_RATES.has(String(req.body?.sampleRate)) ? String(req.body.sampleRate) : '44100';
  const channels = ALLOWED_CHANNELS.has(String(req.body?.channels)) ? String(req.body.channels) : '2';
  const resolution = ALLOWED_RES.has(String(req.body?.resolution)) ? String(req.body.resolution) : 'original';

  const cleanup = (paths) => {
    for (const p of paths) {
      if (p) fs.unlink(p, () => {});
    }
  };

  if (!ffmpegAvailable) {
    cleanup([inputPath]);
    return res.status(503).json({ error: 'FFmpeg is not installed on server.' });
  }
  if (!inputPath) {
    return res.status(400).json({ error: 'No media file uploaded.' });
  }
  const spec = CONVERT_FORMATS[format];
  if (!spec) {
    cleanup([inputPath]);
    return res.status(400).json({ error: `Unsupported target format: ${format}` });
  }

  const outPath = path.join(CONVERT_TMP_DIR, `out-${crypto.randomBytes(8).toString('hex')}.${format}`);

  try {
    const args = ['-y'];
    let isAudioToVideo = false;

    if (spec.type === 'video') {
      const hasVideo = await probeHasVideoStream(inputPath);
      if (!hasVideo) {
        // Turn Audio track into a Music Video using MS Studio AI cover artwork!
        isAudioToVideo = true;
        const logoPath = path.join(PUBLIC_DIR, 'icons', 'ms-logo.png');
        if (fs.existsSync(logoPath)) {
          args.push('-loop', '1', '-framerate', '2', '-i', logoPath, '-i', inputPath, '-shortest');
        } else {
          args.push('-f', 'lavfi', '-i', 'color=c=0x0b0d14:s=720x720:r=2', '-i', inputPath, '-shortest');
        }
      } else {
        args.push('-i', inputPath);
      }
    } else {
      args.push('-i', inputPath);
    }

    const codecArgs = spec.args(bitrate, sampleRate, channels);
    if (spec.type === 'video' && format !== 'gif' && resolution !== 'original') {
      args.push('-vf', `scale=-2:${resolution}`);
    } else if (isAudioToVideo && format !== 'gif') {
      args.push('-vf', 'scale=720:720:force_original_aspect_ratio=decrease,pad=720:720:(ow-iw)/2:(oh-ih)/2:color=0x0b0d14');
    }

    args.push(...codecArgs, outPath);

    await runExecFile('ffmpeg', args, 120000);

    const safeOutBase = sanitizeFilename(req.file.originalname || 'media').replace(/\.[^.]+$/, '') || 'media';
    res.setHeader('Content-Type', spec.mime);
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(safeOutBase)}.${format}"`);

    const stream = fs.createReadStream(outPath);
    stream.on('close', () => cleanup([inputPath, outPath]));
    stream.on('error', () => {
      cleanup([inputPath, outPath]);
      if (!res.headersSent) res.status(500).json({ error: 'Failed to stream converted file.' });
    });
    return stream.pipe(res);
  } catch (err) {
    cleanup([inputPath, outPath]);
    return res.status(500).json({ error: 'Format conversion failed.', detail: String(err.message || '').slice(0, 300) });
  }
});

// Download compiled native Android APK directly from the app
app.get('/api/android/apk', (_req, res) => {
  const apkPath = path.join(PUBLIC_DIR, 'downloads', 'MS-Studio-AI.apk');
  if (!fs.existsSync(apkPath)) {
    return res.status(404).json({ error: 'Android APK is not built yet.' });
  }
  res.setHeader('Content-Type', 'application/vnd.android.package-archive');
  res.setHeader('Content-Disposition', 'attachment; filename="MS-Studio-AI.apk"');
  return res.sendFile(apkPath);
});

// Download Google Play signed release Android App Bundle (.aab)
app.get('/api/android/aab', (_req, res) => {
  const aabPath = path.join(__dirname, 'google-play-release', 'MS-Studio-AI-release.aab');
  if (!fs.existsSync(aabPath)) {
    return res.status(404).json({ error: 'Android App Bundle (.aab) is not built yet.' });
  }
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Disposition', 'attachment; filename="MS-Studio-AI-release.aab"');
  return res.sendFile(aabPath);
});

// Public Privacy Policy route for Google Play Console
app.get('/privacy-policy', (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'privacy-policy.html'));
});

// Return 404 JSON for unmatched /api/* routes
app.all('/api/*', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// SPA fallback for all non-API GET routes
app.get('*', (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

// Error handler (including Multer upload limit/type errors)
app.use((err, req, res, _next) => {
  if (err instanceof multer.MulterError) {
    const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    return res.status(status).json({ error: err.message, code: err.code });
  }
  const status = err.status || 500;
  if (req.path.startsWith('/api/')) {
    return res.status(status).json({ error: err.message || 'Internal server error.' });
  }
  return res.status(status).send(err.message || 'Internal server error.');
});

const port = Number(process.env.PORT) || 8080;
const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

app.listen(port, host, () => {
  console.log(`MS Studio AI server running at http://localhost:${port}`);
});
