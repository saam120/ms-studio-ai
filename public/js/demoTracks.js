/**
 * LarkPulse Demo Track Catalog & Fast Procedural Stereo WAV Synthesizer
 * Generates 6 distinct, genuinely musical 30-second stereo 44.1kHz 16-bit PCM WAV tracks
 * in <100ms per track using wavetable oscillators, chord progressions, rhythms, and stereo delay.
 */

const SAMPLE_RATE = 44100;
const TRACK_DURATION_SEC = 30;
const TOTAL_FRAMES = SAMPLE_RATE * TRACK_DURATION_SEC;

// Precomputed 4096-sample wavetables for blazing-fast synthesis (<50ms per 30s stereo track)
const TABLE_SIZE = 4096;
const TABLE_MASK = TABLE_SIZE - 1;
const SIN_TABLE = new Float32Array(TABLE_SIZE);
const WARM_SAW_TABLE = new Float32Array(TABLE_SIZE); // Band-limited 5-harmonic warm analog saw
const RHODES_TABLE = new Float32Array(TABLE_SIZE); // Fundamental + soft bell harmonics
const OUD_TABLE = new Float32Array(TABLE_SIZE); // Rich woody plucked string harmonics
const TRI_TABLE = new Float32Array(TABLE_SIZE); // Soft breathy triangle/flute wave

(function initWavetables() {
  for (let i = 0; i < TABLE_SIZE; i++) {
    const ph = (i / TABLE_SIZE) * Math.PI * 2;
    SIN_TABLE[i] = Math.sin(ph);

    WARM_SAW_TABLE[i] =
      (Math.sin(ph) * 0.52 +
        Math.sin(ph * 2) * 0.26 +
        Math.sin(ph * 3) * 0.14 +
        Math.sin(ph * 4) * 0.08 +
        Math.sin(ph * 5) * 0.04) *
      0.92;

    RHODES_TABLE[i] =
      Math.sin(ph) * 0.72 +
      Math.sin(ph * 2) * 0.19 +
      Math.sin(ph * 3) * 0.06 +
      Math.sin(ph * 4) * 0.03;

    OUD_TABLE[i] =
      Math.sin(ph) * 0.54 +
      Math.sin(ph * 2) * 0.28 +
      Math.sin(ph * 3) * 0.16 +
      Math.sin(ph * 4) * 0.09 +
      Math.sin(ph * 5) * 0.05;

    TRI_TABLE[i] =
      Math.sin(ph) * 0.84 -
      Math.sin(ph * 3) * 0.11 +
      Math.sin(ph * 5) * 0.04;
  }
})();

const wavUrlCache = new Map();

function svgToDataUri(svg) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`;
}

function createCovers() {
  const layali = svgToDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#1e1135"/>
          <stop offset="52%" stop-color="#5c2142"/>
          <stop offset="100%" stop-color="#f59e0b"/>
        </linearGradient>
        <radialGradient id="glow" cx="70%" cy="28%" r="48%">
          <stop offset="0%" stop-color="#fde68a" stop-opacity="0.95"/>
          <stop offset="55%" stop-color="#f59e0b" stop-opacity="0.25"/>
          <stop offset="100%" stop-color="#f59e0b" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="512" height="512" fill="url(#bg)"/>
      <rect width="512" height="512" fill="url(#glow)"/>
      <circle cx="348" cy="144" r="76" fill="#fef3c7"/>
      <circle cx="378" cy="126" r="68" fill="#461b3c"/>
      <g fill="#fef3c7" opacity="0.85">
        <circle cx="110" cy="96" r="3"/><circle cx="176" cy="68" r="2.2"/>
        <circle cx="238" cy="128" r="2.8"/><circle cx="92" cy="180" r="2"/>
        <circle cx="430" cy="214" r="2.5"/><circle cx="204" cy="206" r="2"/>
      </g>
      <path d="M0 370 Q128 310 256 358 T512 342 L512 512 L0 512 Z" fill="#2b0f2a" opacity="0.72"/>
      <path d="M0 416 Q160 364 318 412 T512 396 L512 512 L0 512 Z" fill="#16071c"/>
      <path d="M196 420 C196 312 222 252 256 218 C290 252 316 312 316 420 Z" fill="none" stroke="#fbbf24" stroke-width="5" opacity="0.78"/>
      <path d="M222 420 C222 338 238 286 256 262 C274 286 290 338 290 420" fill="none" stroke="#fde68a" stroke-width="2.5" opacity="0.6"/>
      <circle cx="256" cy="340" r="22" fill="#f59e0b" opacity="0.28"/>
      <circle cx="256" cy="340" r="9" fill="#fef3c7"/>
    </svg>
  `);

  const midnight = svgToDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#0f0a2a"/>
          <stop offset="50%" stop-color="#3b1d7a"/>
          <stop offset="100%" stop-color="#a855f7"/>
        </linearGradient>
        <radialGradient id="orb" cx="50%" cy="46%" r="44%">
          <stop offset="0%" stop-color="#e9d5ff" stop-opacity="0.9"/>
          <stop offset="45%" stop-color="#8b5cf6" stop-opacity="0.45"/>
          <stop offset="100%" stop-color="#1e1b4b" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="512" height="512" fill="url(#bg)"/>
      <circle cx="256" cy="236" r="196" fill="url(#orb)"/>
      <circle cx="256" cy="236" r="134" fill="#110c2b" stroke="#c4b5fd" stroke-width="3" opacity="0.9"/>
      <circle cx="256" cy="236" r="102" fill="none" stroke="#8b5cf6" stroke-width="2" stroke-dasharray="10 8" opacity="0.65"/>
      <circle cx="256" cy="236" r="68" fill="none" stroke="#d8b4fe" stroke-width="2" opacity="0.45"/>
      <circle cx="256" cy="236" r="28" fill="#a855f7"/>
      <circle cx="256" cy="236" r="9" fill="#0f0a2a"/>
      <rect x="44" y="388" width="424" height="84" rx="22" fill="#0d0822" opacity="0.62"/>
      <g fill="#c4b5fd" opacity="0.85">
        <rect x="86" y="424" width="14" height="24" rx="7"/>
        <rect x="114" y="408" width="14" height="40" rx="7"/>
        <rect x="142" y="416" width="14" height="32" rx="7"/>
        <rect x="170" y="402" width="14" height="46" rx="7"/>
        <rect x="198" y="418" width="14" height="30" rx="7"/>
        <rect x="226" y="410" width="14" height="38" rx="7"/>
        <rect x="254" y="400" width="14" height="48" rx="7"/>
        <rect x="282" y="414" width="14" height="34" rx="7"/>
        <rect x="310" y="406" width="14" height="42" rx="7"/>
        <rect x="338" y="420" width="14" height="28" rx="7"/>
        <rect x="366" y="412" width="14" height="36" rx="7"/>
        <rect x="394" y="424" width="14" height="24" rx="7"/>
      </g>
    </svg>
  `);

  const neon = svgToDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#09041c"/>
          <stop offset="55%" stop-color="#4c0f5c"/>
          <stop offset="100%" stop-color="#ec4899"/>
        </linearGradient>
        <linearGradient id="sun" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#fde047"/>
          <stop offset="50%" stop-color="#fb7185"/>
          <stop offset="100%" stop-color="#ec4899"/>
        </linearGradient>
      </defs>
      <rect width="512" height="512" fill="url(#sky)"/>
      <circle cx="256" cy="236" r="124" fill="url(#sun)"/>
      <g fill="#2b083b">
        <rect x="120" y="238" width="272" height="9"/>
        <rect x="120" y="260" width="272" height="12"/>
        <rect x="120" y="286" width="272" height="15"/>
        <rect x="120" y="314" width="272" height="18"/>
      </g>
      <rect x="0" y="316" width="512" height="196" fill="#0d0521"/>
      <g stroke="#22d3ee" stroke-width="2.2" opacity="0.72">
        <line x1="0" y1="322" x2="512" y2="322"/>
        <line x1="0" y1="344" x2="512" y2="344"/>
        <line x1="0" y1="374" x2="512" y2="374"/>
        <line x1="0" y1="414" x2="512" y2="414"/>
        <line x1="0" y1="466" x2="512" y2="466"/>
        <line x1="256" y1="316" x2="256" y2="512"/>
        <line x1="220" y1="316" x2="110" y2="512"/>
        <line x1="184" y1="316" x2="-40" y2="512"/>
        <line x1="292" y1="316" x2="402" y2="512"/>
        <line x1="328" y1="316" x2="552" y2="512"/>
      </g>
      <line x1="0" y1="316" x2="512" y2="316" stroke="#f472b6" stroke-width="4"/>
    </svg>
  `);

  const naseem = svgToDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#052e2b"/>
          <stop offset="52%" stop-color="#0d7a5f"/>
          <stop offset="100%" stop-color="#6ee7b7"/>
        </linearGradient>
        <radialGradient id="sun" cx="32%" cy="30%" r="48%">
          <stop offset="0%" stop-color="#fef9c3" stop-opacity="0.95"/>
          <stop offset="50%" stop-color="#34d399" stop-opacity="0.35"/>
          <stop offset="100%" stop-color="#064e3b" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="512" height="512" fill="url(#bg)"/>
      <rect width="512" height="512" fill="url(#sun)"/>
      <circle cx="164" cy="152" r="64" fill="#fefce8" opacity="0.92"/>
      <path d="M0 320 Q120 262 246 314 T512 290 L512 512 L0 512 Z" fill="#065f46" opacity="0.78"/>
      <path d="M0 382 Q152 332 308 386 T512 362 L512 512 L0 512 Z" fill="#043f32"/>
      <g fill="none" stroke="#a7f3d0" stroke-width="3" opacity="0.7">
        <path d="M40 246 Q170 202 300 246 T500 228"/>
        <path d="M20 278 Q168 232 316 278 T506 258" opacity="0.5"/>
      </g>
    </svg>
  `);

  const starlight = svgToDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#061630"/>
          <stop offset="48%" stop-color="#0c4a6e"/>
          <stop offset="100%" stop-color="#06b6d4"/>
        </linearGradient>
        <radialGradient id="star" cx="50%" cy="48%" r="48%">
          <stop offset="0%" stop-color="#e0f2fe"/>
          <stop offset="35%" stop-color="#22d3ee" stop-opacity="0.65"/>
          <stop offset="100%" stop-color="#082f49" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="512" height="512" fill="url(#bg)"/>
      <circle cx="256" cy="246" r="210" fill="url(#star)"/>
      <circle cx="256" cy="246" r="154" fill="none" stroke="#67e8f9" stroke-width="2.5" opacity="0.45"/>
      <circle cx="256" cy="246" r="108" fill="none" stroke="#bae6fd" stroke-width="3" stroke-dasharray="18 10" opacity="0.72"/>
      <polygon points="256,120 282,216 378,246 282,276 256,372 230,276 134,246 230,216" fill="#e0f2fe" opacity="0.92"/>
      <circle cx="256" cy="246" r="24" fill="#06b6d4"/>
      <g fill="#bae6fd" opacity="0.9">
        <circle cx="96" cy="112" r="4"/><circle cx="418" cy="126" r="3.5"/>
        <circle cx="116" cy="396" r="3"/><circle cx="398" cy="382" r="4"/>
      </g>
    </svg>
  `);

  const hams = svgToDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="0.9" y2="1">
          <stop offset="0%" stop-color="#09132b"/>
          <stop offset="55%" stop-color="#1d3a7a"/>
          <stop offset="100%" stop-color="#3b82f6"/>
        </linearGradient>
        <radialGradient id="mist" cx="55%" cy="38%" r="50%">
          <stop offset="0%" stop-color="#bfdbfe" stop-opacity="0.52"/>
          <stop offset="100%" stop-color="#1e3a8a" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="512" height="512" fill="url(#bg)"/>
      <rect width="512" height="512" fill="url(#mist)"/>
      <g stroke="#93c5fd" stroke-width="4" stroke-linecap="round" opacity="0.7">
        <line x1="112" y1="74" x2="88" y2="152"/>
        <line x1="196" y1="48" x2="168" y2="138"/>
        <line x1="296" y1="86" x2="270" y2="168"/>
        <line x1="388" y1="64" x2="362" y2="154"/>
        <line x1="154" y1="196" x2="128" y2="274"/>
        <line x1="344" y1="206" x2="318" y2="288"/>
        <line x1="428" y1="190" x2="404" y2="262"/>
      </g>
      <g fill="none" stroke="#dbeafe" stroke-width="2.5" opacity="0.62">
        <ellipse cx="256" cy="398" rx="164" ry="38"/>
        <ellipse cx="256" cy="398" rx="108" ry="24"/>
        <ellipse cx="256" cy="398" rx="52" ry="11"/>
      </g>
      <circle cx="256" cy="242" r="42" fill="#dbeafe" opacity="0.22"/>
      <circle cx="256" cy="242" r="18" fill="#eff6ff" opacity="0.88"/>
    </svg>
  `);

  return { layali, midnight, neon, naseem, starlight, hams };
}

const COVERS = createCovers();

const DEMO_CATALOG = [
  {
    id: 'demo-layali-al-sharq',
    title: 'ليالي الشرق',
    artist: 'سليم العود • Salim Oud',
    album: 'ألحان القمر • Moonlit Maqam',
    folder: 'Arabic Classics',
    duration: TRACK_DURATION_SEC,
    bpm: 98,
    mood: 'Oriental',
    isVideo: false,
    hasMvVisual: true,
    cover: COVERS.layali,
    accentColor: '#f59e0b',
    favorite: true,
    isDemo: true,
    lrc: `[00:00.50] في سكونِ الليلِ يهمسُ الوترْ
[00:04.20] يا ليالي الشرقِ يا ضوءَ القمرْ
[00:08.10] نغمُ العودِ يطوفُ في المدى
[00:12.00] يملأُ الأرواحَ شوقاً وسهرْ
[00:16.20] بينَ نجمٍ لامعٍ فوقَ الرمالْ
[00:20.10] تحكي الألحانُ أسرارَ الجمالْ
[00:24.00] عيشي يا ألحانَنا طولَ الزمانْ
[00:27.40] في قلوبٍ نبضُها دفءُ الأمانْ`,
  },
  {
    id: 'demo-midnight-echoes',
    title: 'Midnight Echoes',
    artist: 'Velvet Horizon',
    album: 'Late Night Lo-Fi',
    folder: 'Chill & Lo-Fi',
    duration: TRACK_DURATION_SEC,
    bpm: 82,
    mood: 'Lo-Fi Chill',
    isVideo: false,
    hasMvVisual: true,
    cover: COVERS.midnight,
    accentColor: '#8b5cf6',
    favorite: true,
    isDemo: true,
    lrc: `[00:00.60] City lights dissolve in violet haze
[00:04.40] Soft electric chords slow down the days
[00:08.50] Midnight echoes floating through the room
[00:12.60] Turning quiet shadows into bloom
[00:16.80] Tape hiss humming warm against the glass
[00:20.70] Watching every silver minute pass
[00:24.60] Drift away inside the velvet glow
[00:27.80] Where the late-night melodies still flow`,
  },
  {
    id: 'demo-neon-rain',
    title: 'Neon Rain',
    artist: 'Kuro Synth',
    album: 'Cyberdrive 1988',
    folder: 'Synthwave',
    duration: TRACK_DURATION_SEC,
    bpm: 118,
    mood: 'Synthwave',
    isVideo: false,
    hasMvVisual: true,
    cover: COVERS.neon,
    accentColor: '#ec4899',
    favorite: false,
    isDemo: true,
    lrc: `[00:00.50] Chrome reflections dancing on the street
[00:04.10] Analog horizon keeps the beat
[00:08.00] Neon rain is falling from the sky
[00:11.90] Chasing electric dreams as we fly by
[00:15.90] Lasers cut across the velvet night
[00:19.80] Stereo pulse is burning ultra bright
[00:23.70] Hold the wheel until the morning glow
[00:27.20] Lost inside the synthwave undertow`,
  },
  {
    id: 'demo-naseem-al-fajr',
    title: 'نسيم الفجر',
    artist: 'نور الوتار • Nour Al-Watar',
    album: 'إشراقة الصباح • Dawn Breeze',
    folder: 'Arabic Acoustic',
    duration: TRACK_DURATION_SEC,
    bpm: 92,
    mood: 'Acoustic',
    isVideo: false,
    hasMvVisual: true,
    cover: COVERS.naseem,
    accentColor: '#10b981',
    favorite: false,
    isDemo: true,
    lrc: `[00:00.60] هبّتْ نسماتُ الفجرِ بالندى
[00:04.40] وتغنى الطيرُ عذباً بالصدى
[00:08.30] يشرقُ النورُ على دربِ الأملْ
[00:12.40] يمسحُ الغيمَ ويُحيي ما اكتملْ
[00:16.50] أوتارُ الصبحِ تعزفُ السلامْ
[00:20.40] تنثرُ الوردَ وتوقظُ الحمامْ
[00:24.30] يا نسيمَ الفجرِ خُذنا للضياءْ
[00:27.60] حيثُ يصفو القلبُ في رحبِ السماءْ`,
  },
  {
    id: 'demo-starlight-drive',
    title: 'Starlight Drive',
    artist: 'Nova Pulse',
    album: 'Solaris MV Edition',
    folder: 'Pop & Electronic',
    duration: TRACK_DURATION_SEC,
    bpm: 122,
    mood: 'Electronic Pop',
    isVideo: false,
    hasMvVisual: true,
    cover: COVERS.starlight,
    accentColor: '#06b6d4',
    favorite: true,
    isDemo: true,
    lrc: `[00:00.50] Turn the volume up and feel the spark
[00:04.00] Shooting like a comet through the dark
[00:07.80] Starlight drive we never slow it down
[00:11.60] Lifting every heartbeat off the ground
[00:15.60] Silver waves are crashing in the air
[00:19.40] Catch the rhythm glowing everywhere
[00:23.30] Hands up high beneath the cosmic sky
[00:27.00] Dancing on the pulse of starlight high`,
  },
  {
    id: 'demo-hams-al-matar',
    title: 'همس المطر',
    artist: 'ليلى بيانو • Layla Piano',
    album: 'سكون الشتاء • Winter Stillness',
    folder: 'Ambient & Piano',
    duration: TRACK_DURATION_SEC,
    bpm: 72,
    mood: 'Ambient',
    isVideo: false,
    hasMvVisual: true,
    cover: COVERS.hams,
    accentColor: '#3b82f6',
    favorite: false,
    isDemo: true,
    lrc: `[00:00.80] قطراتُ الغيثِ تهمسُ للزجاجْ
[00:04.90] تنسجُ الأحلامَ في ليلٍ ساجْ
[00:09.20] نغمةُ البيانو تنسابُ بهدوءْ
[00:13.40] تبعثُ الدفءَ وتطوي كلّ سوءْ
[00:17.60] في سكونِ الغيمِ يرتاحُ الفؤادْ
[00:21.70] يغسلُ الأمطارُ آثارَ البعادْ
[00:25.40] همسُ هذا الغيثِ لحنٌ لا يغيبْ
[00:28.10] يحملُ السلوى إلى قلبٍ قريبْ`,
  },
];

export function getDemoTrackCatalog() {
  return DEMO_CATALOG.map((track) => ({ ...track }));
}

// MIDI note number to Hz
function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// Fast deterministic PRNG for percussion & rain ambience
function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s / 0xffffffff) * 2 - 1;
  };
}

/**
 * Adds a wavetable note with branchless attack/sustain/release envelope and stereo panning.
 * Uses 16.16 fixed-point phase stepping for ultra-fast, artifact-free synthesis.
 */
function addVoice(bufL, bufR, startSec, durSec, freq, amp, table, pan = 0, attackSec = 0.015, decayRate = 2.4) {
  const startIdx = Math.max(0, (startSec * SAMPLE_RATE) | 0);
  const len = (durSec * SAMPLE_RATE) | 0;
  const endIdx = Math.min(TOTAL_FRAMES, startIdx + len);
  if (endIdx <= startIdx) return;

  const panL = Math.cos(((pan + 1) * Math.PI) / 4) * amp;
  const panR = Math.sin(((pan + 1) * Math.PI) / 4) * amp;
  // 12-bit table index + 16-bit fractional accumulator
  const phaseStep = ((freq * TABLE_SIZE * 65536) / SAMPLE_RATE) | 0;
  const attackSamples = Math.max(1, (attackSec * SAMPLE_RATE) | 0);
  const releaseSamples = Math.max(1, (Math.min(0.14, durSec * 0.25) * SAMPLE_RATE) | 0);
  const decayFactor = Math.exp(-decayRate / SAMPLE_RATE);

  const attackEnd = Math.min(endIdx, startIdx + attackSamples);
  const releaseStart = Math.max(attackEnd, endIdx - releaseSamples);

  let phase = 0;
  let env = 1.0;
  let i = startIdx;

  // Attack segment
  const invAtk = 1 / attackSamples;
  for (; i < attackEnd; i++) {
    const gain = env * ((i - startIdx) * invAtk);
    const sample = table[(phase >>> 16) & TABLE_MASK] * gain;
    bufL[i] += sample * panL;
    bufR[i] += sample * panR;
    phase = (phase + phaseStep) & 0x0fffffff;
    env *= decayFactor;
  }

  // Sustain / exponential decay segment (branch-free hot loop)
  for (; i < releaseStart; i++) {
    const sample = table[(phase >>> 16) & TABLE_MASK] * env;
    bufL[i] += sample * panL;
    bufR[i] += sample * panR;
    phase = (phase + phaseStep) & 0x0fffffff;
    env *= decayFactor;
  }

  // Release segment
  const invRel = 1 / releaseSamples;
  for (; i < endIdx; i++) {
    const gain = env * ((endIdx - i) * invRel);
    const sample = table[(phase >>> 16) & TABLE_MASK] * gain;
    bufL[i] += sample * panL;
    bufR[i] += sample * panR;
    phase = (phase + phaseStep) & 0x0fffffff;
    env *= decayFactor;
  }
}

/**
 * Adds a warm lush stereo pad chord spread smoothly across the stereo field.
 */
function addChordPad(bufL, bufR, startSec, durSec, midiNotes, amp, table = SIN_TABLE, attackSec = 0.25) {
  const count = midiNotes.length;
  const perVoice = (amp * 0.92) / Math.sqrt(count);
  const denom = Math.max(1, count - 1);
  for (let n = 0; n < count; n++) {
    const f = midiToFreq(midiNotes[n]);
    const pan = (n / denom) * 0.76 - 0.38;
    addVoice(bufL, bufR, startSec, durSec, f, perVoice, table, pan, attackSec, 0.58);
  }
}

/**
 * Synthesizes a clean, punchy kick drum hit.
 */
function addKick(bufL, bufR, startSec, amp = 0.42, startHz = 135, endHz = 46, durSec = 0.22) {
  const startIdx = Math.max(0, Math.floor(startSec * SAMPLE_RATE));
  const endIdx = Math.min(TOTAL_FRAMES, startIdx + Math.floor(durSec * SAMPLE_RATE));
  let phase = 0;
  const invSr = 1 / SAMPLE_RATE;

  for (let i = startIdx; i < endIdx; i++) {
    const t = (i - startIdx) * invSr;
    const freq = endHz + (startHz - endHz) * Math.exp(-t * 28);
    const env = Math.exp(-t * 15);
    const s = SIN_TABLE[phase & TABLE_MASK] * env * amp;
    bufL[i] += s;
    bufR[i] += s;
    phase += (freq * TABLE_SIZE) * invSr;
  }
}

/**
 * Synthesizes a warm snare / clap hit.
 */
function addSnare(bufL, bufR, startSec, amp = 0.2, rng, durSec = 0.16, toneHz = 185) {
  const startIdx = Math.max(0, Math.floor(startSec * SAMPLE_RATE));
  const endIdx = Math.min(TOTAL_FRAMES, startIdx + Math.floor(durSec * SAMPLE_RATE));
  let phase = 0;
  let lp = 0;
  const invSr = 1 / SAMPLE_RATE;
  const phaseStep = (toneHz * TABLE_SIZE) * invSr;

  for (let i = startIdx; i < endIdx; i++) {
    const t = (i - startIdx) * invSr;
    const noiseEnv = Math.exp(-t * 24);
    const bodyEnv = Math.exp(-t * 36);
    const raw = rng();
    lp += 0.38 * (raw - lp);
    const s = (lp * 0.72 * noiseEnv + SIN_TABLE[phase & TABLE_MASK] * 0.45 * bodyEnv) * amp;
    bufL[i] += s * 0.98;
    bufR[i] += s * 1.02;
    phase += phaseStep;
  }
}

/**
 * Synthesizes a crisp soft hi-hat / shaker tick.
 */
function addHiHat(bufL, bufR, startSec, amp = 0.08, rng, durSec = 0.055, pan = 0.15) {
  const startIdx = Math.max(0, Math.floor(startSec * SAMPLE_RATE));
  const endIdx = Math.min(TOTAL_FRAMES, startIdx + Math.floor(durSec * SAMPLE_RATE));
  const invSr = 1 / SAMPLE_RATE;
  const panL = Math.cos(((pan + 1) * Math.PI) / 4) * amp;
  const panR = Math.sin(((pan + 1) * Math.PI) / 4) * amp;
  let prev = 0;

  for (let i = startIdx; i < endIdx; i++) {
    const t = (i - startIdx) * invSr;
    const env = Math.exp(-t * 68);
    const n = rng();
    const hp = (n - prev) * 0.65;
    prev = n;
    const s = hp * env;
    bufL[i] += s * panL;
    bufR[i] += s * panR;
  }
}

/**
 * Synthesizes an Arabic Darbuka hit: 'dum' (deep) or 'tak' (crisp rim).
 */
function addDarbuka(bufL, bufR, startSec, type, amp, rng) {
  if (type === 'dum') {
    addKick(bufL, bufR, startSec, amp, 155, 76, 0.2);
  } else {
    // Crisp melodic rim 'tak'
    addVoice(bufL, bufR, startSec, 0.09, 430, amp * 0.55, TRI_TABLE, 0.18, 0.002, 34);
    addHiHat(bufL, bufR, startSec, amp * 0.45, rng, 0.05, 0.2);
  }
}

/**
 * Fast stereo ping-pong delay & subtle reverb tail in a single linear pass (~6ms).
 */
function applyStereoDelay(bufL, bufR, delaySecL, delaySecR, feedback = 0.24) {
  const dL = Math.floor(delaySecL * SAMPLE_RATE);
  const dR = Math.floor(delaySecR * SAMPLE_RATE);
  for (let i = Math.max(dL, dR); i < TOTAL_FRAMES; i++) {
    bufL[i] += bufR[i - dL] * feedback;
    bufR[i] += bufL[i - dR] * feedback;
  }
}

/**
 * Track 1: "ليالي الشرق" — Arabic Hijaz Oud, Darbuka Maqsum groove, warm oriental strings (98 BPM)
 */
function renderLayaliAlSharq(bufL, bufR) {
  const rng = makeRng(1001);
  const beat = 60 / 98; // ~0.612s
  const eighth = beat / 2;

  // D Hijaz scale MIDI notes: D4=62, Eb4=63, F#4=66, G4=67, A4=69, Bb4=70, C5=72, D5=74
  const chords = [
    [50, 57, 62, 66], // D major (Hijaz tonic)
    [51, 58, 63, 67], // Eb major (bII)
    [48, 55, 60, 67], // C minor / fifth
    [50, 57, 62, 66], // D major
  ];

  // Warm string pad & bass drone every 4 beats
  const barDur = beat * 4;
  for (let bar = 0; bar * barDur < TRACK_DURATION_SEC - 0.5; bar++) {
    const t0 = bar * barDur;
    const ch = chords[bar % chords.length];
    addChordPad(bufL, bufR, t0, barDur * 1.05, ch, 0.14, SIN_TABLE, 0.35);
    addVoice(bufL, bufR, t0, barDur * 0.95, midiToFreq(ch[0] - 12), 0.22, TRI_TABLE, 0, 0.04, 1.1);
    addVoice(bufL, bufR, t0 + beat * 2, barDur * 0.45, midiToFreq(ch[1] - 12), 0.16, TRI_TABLE, 0, 0.03, 1.4);

    // Classic Maqsum Darbuka pattern: Dum - Tak - - Tak Dum - Tak -
    if (bar >= 1) {
      addDarbuka(bufL, bufR, t0 + eighth * 0, 'dum', 0.32, rng);
      addDarbuka(bufL, bufR, t0 + eighth * 1.5, 'tak', 0.2, rng);
      addDarbuka(bufL, bufR, t0 + eighth * 3, 'tak', 0.16, rng);
      addDarbuka(bufL, bufR, t0 + eighth * 4, 'dum', 0.28, rng);
      addDarbuka(bufL, bufR, t0 + eighth * 6, 'tak', 0.22, rng);
      addHiHat(bufL, bufR, t0 + eighth * 7, 0.06, rng, 0.05, -0.2);
    }
  }

  // Expressive Hijaz Oud melody phrases
  const phraseA = [
    [0, 69, 1.5], [1.5, 70, 0.5], [2, 69, 1], [3, 67, 1],
    [4, 66, 1.5], [5.5, 67, 0.5], [6, 66, 1], [7, 63, 1],
    [8, 62, 2], [10, 66, 1], [11, 67, 1],
    [12, 69, 1.5], [13.5, 67, 0.5], [14, 66, 1], [15, 62, 1],
  ];
  const phraseB = [
    [0, 74, 1.5], [1.5, 72, 0.5], [2, 70, 1], [3, 69, 1],
    [4, 70, 1], [5, 69, 1], [6, 67, 1], [7, 66, 1],
    [8, 67, 1.5], [9.5, 66, 0.5], [10, 63, 1], [11, 66, 1],
    [12, 62, 3], [15, 69, 1],
  ];

  const phrases = [phraseA, phraseB, phraseA];
  for (let p = 0; p < phrases.length; p++) {
    const baseTime = p * barDur * 4;
    for (const [bOff, midi, bLen] of phrases[p]) {
      const t = baseTime + bOff * beat;
      if (t >= TRACK_DURATION_SEC - 1.2) break;
      const pan = Math.sin(bOff * 0.7) * 0.28;
      // Primary oud pluck + subtle sympathetic octave shimmer
      addVoice(bufL, bufR, t, bLen * beat * 1.15, midiToFreq(midi), 0.25, OUD_TABLE, pan, 0.006, 3.6);
      addVoice(bufL, bufR, t + 0.014, bLen * beat * 0.7, midiToFreq(midi), 0.1, SIN_TABLE, -pan * 0.5, 0.008, 4.4);
    }
  }

  applyStereoDelay(bufL, bufR, beat * 0.75, beat * 0.5, 0.24);
}

/**
 * Track 2: "Midnight Echoes" — Warm Lo-Fi Rhodes, boom-bap groove, dreamy bells (82 BPM)
 */
function renderMidnightEchoes(bufL, bufR) {
  const rng = makeRng(2002);
  const beat = 60 / 82;
  const barDur = beat * 4;

  // Fmaj7 - Em7 - Dm7 - Cmaj7
  const prog = [
    { root: 41, chord: [53, 57, 60, 64] },
    { root: 40, chord: [52, 55, 59, 62] },
    { root: 38, chord: [50, 53, 57, 60] },
    { root: 36, chord: [48, 52, 55, 59] },
  ];

  const bellNotes = [72, 76, 74, 71, 69, 72, 67, 71];

  for (let bar = 0; bar * barDur < TRACK_DURATION_SEC - 0.5; bar++) {
    const t0 = bar * barDur;
    const step = prog[bar % prog.length];

    // Warm Rhodes chord on beat 1 and gentle re-strike on beat 3.5
    addChordPad(bufL, bufR, t0, barDur * 0.92, step.chord, 0.22, RHODES_TABLE, 0.03);
    addChordPad(bufL, bufR, t0 + beat * 2.5, beat * 1.4, step.chord, 0.12, RHODES_TABLE, 0.04);

    // Sub-bass warm sine
    addVoice(bufL, bufR, t0, beat * 2.4, midiToFreq(step.root), 0.26, SIN_TABLE, 0, 0.025, 1.3);
    addVoice(bufL, bufR, t0 + beat * 2.5, beat * 1.4, midiToFreq(step.root + 7), 0.17, SIN_TABLE, 0, 0.02, 1.8);

    // Laid-back lo-fi drums
    addKick(bufL, bufR, t0, 0.34, 110, 44, 0.24);
    addKick(bufL, bufR, t0 + beat * 2.5, 0.26, 105, 44, 0.22);
    addSnare(bufL, bufR, t0 + beat * 1, 0.16, rng, 0.15, 170);
    addSnare(bufL, bufR, t0 + beat * 3, 0.17, rng, 0.16, 175);

    // Swung eighth-note hats
    for (let h = 0; h < 8; h++) {
      const swing = h % 2 === 1 ? beat * 0.07 : 0;
      addHiHat(bufL, bufR, t0 + h * (beat * 0.5) + swing, h % 2 === 0 ? 0.065 : 0.04, rng, 0.05, h % 2 === 0 ? -0.22 : 0.22);
    }

    // Dreamy upper Rhodes melody sparkle
    const m1 = bellNotes[(bar * 2) % bellNotes.length];
    const m2 = bellNotes[(bar * 2 + 1) % bellNotes.length];
    addVoice(bufL, bufR, t0 + beat * 0.5, beat * 1.6, midiToFreq(m1), 0.13, RHODES_TABLE, -0.35, 0.015, 2.2);
    addVoice(bufL, bufR, t0 + beat * 2.25, beat * 1.5, midiToFreq(m2), 0.12, RHODES_TABLE, 0.35, 0.015, 2.4);
  }

  applyStereoDelay(bufL, bufR, beat * 0.75, beat * 0.5, 0.28);
}

/**
 * Track 3: "Neon Rain" — Retro 80s Synthwave arpeggio, warm saw bass, punchy drums (118 BPM)
 */
function renderNeonRain(bufL, bufR) {
  const rng = makeRng(3003);
  const beat = 60 / 118;
  const barDur = beat * 4;

  // Am - F - C - G
  const prog = [
    { root: 45, arp: [57, 60, 64, 69, 64, 60, 64, 72] },
    { root: 41, arp: [53, 57, 60, 65, 60, 57, 60, 69] },
    { root: 48, arp: [60, 64, 67, 72, 67, 64, 67, 76] },
    { root: 43, arp: [55, 59, 62, 67, 62, 59, 62, 71] },
  ];

  const lead = [76, 74, 72, 71, 69, 72, 76, 79, 76, 74, 72, 69, 71, 74, 72, 69];

  for (let bar = 0; bar * barDur < TRACK_DURATION_SEC - 0.5; bar++) {
    const t0 = bar * barDur;
    const step = prog[bar % prog.length];

    // Driving 8th-note synth bass
    for (let e = 0; e < 8; e++) {
      const note = e % 4 === 3 ? step.root + 12 : step.root;
      addVoice(bufL, bufR, t0 + e * (beat * 0.5), beat * 0.44, midiToFreq(note), 0.21, WARM_SAW_TABLE, 0, 0.008, 4.5);
    }

    // Shimmering stereo 8th-note synthwave arpeggio
    for (let a = 0; a < 8; a++) {
      const pan = a % 2 === 0 ? -0.45 : 0.45;
      addVoice(bufL, bufR, t0 + a * (beat * 0.5), beat * 0.42, midiToFreq(step.arp[a]), 0.12, WARM_SAW_TABLE, pan, 0.006, 5.2);
    }

    // Warm polysynth pad
    addChordPad(bufL, bufR, t0, barDur, [step.arp[0], step.arp[1], step.arp[2]], 0.13, TRI_TABLE, 0.2);

    // 80s Four-on-the-floor kick + gated snare + offbeat hihat
    for (let k = 0; k < 4; k++) {
      addKick(bufL, bufR, t0 + k * beat, 0.36, 145, 48, 0.2);
      addHiHat(bufL, bufR, t0 + (k + 0.5) * beat, 0.07, rng, 0.06, k % 2 === 0 ? 0.25 : -0.25);
    }
    addSnare(bufL, bufR, t0 + beat * 1, 0.21, rng, 0.2, 200);
    addSnare(bufL, bufR, t0 + beat * 3, 0.22, rng, 0.2, 200);

    // Soaring retro synth lead from bar 4 onward
    if (bar >= 3) {
      const idx = (bar - 3) * 2;
      const n1 = lead[idx % lead.length];
      const n2 = lead[(idx + 1) % lead.length];
      addVoice(bufL, bufR, t0, beat * 1.9, midiToFreq(n1), 0.17, WARM_SAW_TABLE, -0.15, 0.03, 1.4);
      addVoice(bufL, bufR, t0 + beat * 2, beat * 1.9, midiToFreq(n2), 0.16, WARM_SAW_TABLE, 0.15, 0.03, 1.4);
    }
  }

  applyStereoDelay(bufL, bufR, beat * 0.75, beat * 0.5, 0.25);
}

/**
 * Track 4: "نسيم الفجر" — Acoustic fingerpicked harp/guitar & gentle morning flute (92 BPM)
 */
function renderNaseemAlFajr(bufL, bufR) {
  const rng = makeRng(4004);
  const beat = 60 / 92;
  const barDur = beat * 4;

  // G - D - Em - C
  const prog = [
    { bass: 43, pick: [55, 59, 62, 67, 62, 59, 67, 62] },
    { bass: 38, pick: [50, 54, 57, 62, 57, 54, 62, 57] },
    { bass: 40, pick: [52, 55, 59, 64, 59, 55, 64, 59] },
    { bass: 36, pick: [48, 52, 55, 60, 55, 52, 60, 55] },
  ];

  const fluteLine = [
    [0, 71, 2], [2, 74, 1], [3, 71, 1],
    [4, 69, 2], [6, 66, 1], [7, 69, 1],
    [8, 67, 2], [10, 71, 1], [11, 74, 1],
    [12, 72, 2], [14, 71, 1], [15, 67, 1],
  ];

  for (let bar = 0; bar * barDur < TRACK_DURATION_SEC - 0.5; bar++) {
    const t0 = bar * barDur;
    const step = prog[bar % prog.length];

    // Acoustic bass pluck
    addVoice(bufL, bufR, t0, beat * 3.2, midiToFreq(step.bass), 0.22, TRI_TABLE, -0.08, 0.015, 1.5);

    // Fingerpicked harp/guitar arpeggio
    for (let i = 0; i < 8; i++) {
      const pan = -0.35 + (i / 7) * 0.7;
      addVoice(bufL, bufR, t0 + i * (beat * 0.5), beat * 1.4, midiToFreq(step.pick[i]), 0.16, OUD_TABLE, pan, 0.008, 2.8);
    }

    // Soft dawn shaker & gentle frame-drum thump
    addKick(bufL, bufR, t0, 0.18, 95, 52, 0.18);
    for (let s = 0; s < 8; s++) {
      if (s % 2 === 1) {
        addHiHat(bufL, bufR, t0 + s * (beat * 0.5), 0.04, rng, 0.045, s % 4 === 1 ? -0.3 : 0.3);
      }
    }
  }

  // Lyrical breathy nay/flute melody
  for (let rep = 0; rep < 3; rep++) {
    const baseT = rep * barDur * 4 + beat * 4;
    for (const [bOff, midi, bLen] of fluteLine) {
      const t = baseT + bOff * beat;
      if (t >= TRACK_DURATION_SEC - 1.5) break;
      addVoice(bufL, bufR, t, bLen * beat * 0.95, midiToFreq(midi), 0.16, TRI_TABLE, 0.1, 0.08, 1.1);
    }
  }

  applyStereoDelay(bufL, bufR, beat * 0.5, beat * 0.75, 0.22);
}

/**
 * Track 5: "Starlight Drive" — Upbeat electronic pop groove & sparkling pluck hook (122 BPM)
 */
function renderStarlightDrive(bufL, bufR) {
  const rng = makeRng(5005);
  const beat = 60 / 122;
  const barDur = beat * 4;

  // F - G - Am - C
  const prog = [
    { root: 41, chord: [53, 57, 60, 65] },
    { root: 43, chord: [55, 59, 62, 67] },
    { root: 45, chord: [57, 60, 64, 69] },
    { root: 48, chord: [60, 64, 67, 72] },
  ];

  const hook = [72, 76, 79, 76, 74, 79, 76, 74, 72, 76, 79, 81, 79, 76, 74, 72];

  for (let bar = 0; bar * barDur < TRACK_DURATION_SEC - 0.5; bar++) {
    const t0 = bar * barDur;
    const step = prog[bar % prog.length];

    // Four-on-the-floor pop kick + snappy claps + offbeat hats
    for (let k = 0; k < 4; k++) {
      addKick(bufL, bufR, t0 + k * beat, 0.38, 150, 48, 0.2);
      addHiHat(bufL, bufR, t0 + (k + 0.5) * beat, 0.075, rng, 0.06, k % 2 === 0 ? -0.25 : 0.25);
    }
    addSnare(bufL, bufR, t0 + beat * 1, 0.2, rng, 0.14, 220);
    addSnare(bufL, bufR, t0 + beat * 3, 0.2, rng, 0.14, 220);

    // Bouncy octave bass
    for (let b = 0; b < 8; b++) {
      const m = b % 2 === 0 ? step.root : step.root + 12;
      addVoice(bufL, bufR, t0 + b * (beat * 0.5), beat * 0.4, midiToFreq(m), b % 2 === 0 ? 0.23 : 0.15, WARM_SAW_TABLE, 0, 0.008, 5.0);
    }

    // Rhythmic sidechained-feel chord stabs
    addChordPad(bufL, bufR, t0 + beat * 0.5, beat * 1.1, step.chord, 0.16, RHODES_TABLE, 0.02);
    addChordPad(bufL, bufR, t0 + beat * 2.5, beat * 1.1, step.chord, 0.16, RHODES_TABLE, 0.02);

    // Bright catchy pop synth hook
    for (let h = 0; h < 4; h++) {
      const note = hook[(bar * 4 + h) % hook.length];
      const offset = h === 0 ? 0 : h === 1 ? 0.75 : h === 2 ? 1.5 : 2.5;
      addVoice(bufL, bufR, t0 + offset * beat, beat * 0.65, midiToFreq(note), 0.17, RHODES_TABLE, h % 2 === 0 ? -0.3 : 0.3, 0.006, 4.2);
    }
  }

  applyStereoDelay(bufL, bufR, beat * 0.5, beat * 0.75, 0.22);
}

/**
 * Track 6: "همس المطر" — Ambient felt piano & soothing soft rain texture (72 BPM)
 */
function renderHamsAlMatar(bufL, bufR) {
  const beat = 60 / 72;
  const barDur = beat * 4;

  // Ultra-soft filtered rain texture in background (inlined PRNG for speed)
  let lpL = 0;
  let lpR = 0;
  let s1 = 6006;
  let s2 = 9187;
  const invMax = 1 / 2147483648;
  for (let i = 0; i < TOTAL_FRAMES; i++) {
    s1 = (Math.imul(s1, 1664525) + 1013904223) | 0;
    s2 = (Math.imul(s2, 1664525) + 1013904223) | 0;
    const wL = s1 * invMax;
    const wR = s2 * invMax;
    lpL += 0.045 * (wL - lpL);
    lpR += 0.045 * (wR - lpR);
    bufL[i] += lpL * 0.032;
    bufR[i] += lpR * 0.032;
  }

  // Dm9 - Bbmaj7 - Fmaj7 - Csus4
  const prog = [
    { bass: 38, chord: [50, 57, 60, 64] },
    { bass: 34, chord: [46, 53, 57, 62] },
    { bass: 41, chord: [53, 57, 60, 64] },
    { bass: 36, chord: [48, 53, 55, 60] },
  ];

  const pianoMelody = [
    [0.5, 69], [2.0, 72], [3.0, 69],
    [4.5, 65], [6.0, 69], [7.0, 67],
    [8.5, 64], [10.0, 69], [11.0, 67],
    [12.5, 62], [14.0, 64], [15.0, 60],
  ];

  for (let bar = 0; bar * barDur < TRACK_DURATION_SEC - 0.5; bar++) {
    const t0 = bar * barDur;
    const step = prog[bar % prog.length];

    // Deep warm cello-like drone pad
    addVoice(bufL, bufR, t0, barDur * 1.15, midiToFreq(step.bass), 0.2, SIN_TABLE, 0, 0.5, 0.45);
    addChordPad(bufL, bufR, t0, barDur * 1.1, step.chord, 0.16, SIN_TABLE, 0.45);

    // Felt piano rolled chord arpeggio
    step.chord.forEach((midi, idx) => {
      addVoice(
        bufL,
        bufR,
        t0 + idx * 0.075,
        barDur * 0.85,
        midiToFreq(midi + 12),
        0.11,
        RHODES_TABLE,
        -0.3 + idx * 0.2,
        0.014,
        1.6
      );
    });
  }

  // Sparse contemplative upper piano notes
  for (let rep = 0; rep < 3; rep++) {
    const baseT = rep * barDur * 4;
    for (const [bOff, midi] of pianoMelody) {
      const t = baseT + bOff * beat;
      if (t >= TRACK_DURATION_SEC - 1.8) break;
      addVoice(bufL, bufR, t, beat * 2.2, midiToFreq(midi), 0.15, RHODES_TABLE, Math.sin(bOff) * 0.28, 0.012, 1.7);
    }
  }

  applyStereoDelay(bufL, bufR, beat * 0.75, beat * 1.0, 0.3);
}

/**
 * Applies smooth fade-in/fade-out, soft limiting, and encodes Float32 stereo buffers
 * into a standard 44.1kHz stereo 16-bit PCM WAV Blob.
 */
function encodeStereoWavBlob(bufL, bufR) {
  const numChannels = 2;
  const bytesPerSample = 2;
  const dataSize = TOTAL_FRAMES * numChannels * bytesPerSample;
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
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // Linear PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, 16, true); // 16-bit
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);

  // Studio RMS + Peak loudness mastering (-9.5 dBFS RMS target, 0.97 ceiling, zero harsh clipping)
  let peak = 0.001;
  let sumSq = 0;
  for (let i = 0; i < TOTAL_FRAMES; i++) {
    const l = bufL[i];
    const r = bufR[i];
    const aL = l < 0 ? -l : l;
    const aR = r < 0 ? -r : r;
    if (aL > peak) peak = aL;
    if (aR > peak) peak = aR;
    sumSq += l * l + r * r;
  }
  const rms = Math.sqrt(sumSq / (TOTAL_FRAMES * 2)) || 0.001;
  const targetRmsGain = 0.34 / rms;
  const peakNorm = 1.15 / peak;
  const norm = Math.min(4.2, Math.max(peakNorm, Math.min(targetRmsGain, peakNorm * 1.65)));
  const tanhScale = 1 / Math.tanh(1.25);

  const fadeInSamples = Math.floor(SAMPLE_RATE * 0.04);
  const fadeOutSamples = Math.floor(SAMPLE_RATE * 1.4);
  const fadeOutStart = TOTAL_FRAMES - fadeOutSamples;

  // Fast Int16Array interleaved write (little-endian fast path)
  const isLittleEndian = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
  if (isLittleEndian) {
    const pcm = new Int16Array(buffer, 44, TOTAL_FRAMES * 2);
    for (let i = 0; i < TOTAL_FRAMES; i++) {
      let env = norm;
      if (i < fadeInSamples) {
        env *= i / fadeInSamples;
      } else if (i > fadeOutStart) {
        env *= (TOTAL_FRAMES - i) / fadeOutSamples;
      }

      // Warm musical soft-limiting for loud, crystal-clear playback
      const sL = Math.tanh(bufL[i] * env * 1.25) * tanhScale * 0.97;
      const sR = Math.tanh(bufR[i] * env * 1.25) * tanhScale * 0.97;

      const idx = i * 2;
      pcm[idx] = (sL * 32767) | 0;
      pcm[idx + 1] = (sR * 32767) | 0;
    }
  } else {
    let offset = 44;
    for (let i = 0; i < TOTAL_FRAMES; i++) {
      let env = norm;
      if (i < fadeInSamples) env *= i / fadeInSamples;
      else if (i > fadeOutStart) env *= (TOTAL_FRAMES - i) / fadeOutSamples;

      const sL = Math.tanh(bufL[i] * env * 1.25) * tanhScale * 0.97;
      const sR = Math.tanh(bufR[i] * env * 1.25) * tanhScale * 0.97;
      view.setInt16(offset, (sL * 32767) | 0, true);
      view.setInt16(offset + 2, (sR * 32767) | 0, true);
      offset += 4;
    }
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

const RENDERERS = {
  'demo-layali-al-sharq': renderLayaliAlSharq,
  'demo-midnight-echoes': renderMidnightEchoes,
  'demo-neon-rain': renderNeonRain,
  'demo-naseem-al-fajr': renderNaseemAlFajr,
  'demo-starlight-drive': renderStarlightDrive,
  'demo-hams-al-matar': renderHamsAlMatar,
};

/**
 * Procedurally synthesizes a 30-second stereo 44.1kHz 16-bit PCM WAV Blob URL
 * for the requested demo track ID and caches it for instant reuse.
 */
export async function synthesizeTrackWavUrl(trackId) {
  if (wavUrlCache.has(trackId)) {
    return wavUrlCache.get(trackId);
  }

  const bufL = new Float32Array(TOTAL_FRAMES);
  const bufR = new Float32Array(TOTAL_FRAMES);

  const renderer = RENDERERS[trackId] || renderMidnightEchoes;
  renderer(bufL, bufR);

  const blob = encodeStereoWavBlob(bufL, bufR);
  const url = URL.createObjectURL(blob);
  wavUrlCache.set(trackId, url);
  return url;
}
