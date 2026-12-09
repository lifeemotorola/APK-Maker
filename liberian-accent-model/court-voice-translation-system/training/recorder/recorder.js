// Offline speech recorder for building the Liberian fine-tuning dataset.
// Runs from file:// with no server or internet. Audio is captured exactly like
// the dictation app (16 kHz mono, echo cancellation + noise suppression on), so
// training audio matches what the model hears in real use.

const SAMPLE_RATE = 16000;
const MAX_SECONDS = 20;     // longer clips are hard to train on
const MIN_SECONDS = 0.8;
const EDGE_PADDING = 0.25;  // silence kept before/after speech when trimming

const $ = (id) => document.getElementById(id);

// --- Storage (IndexedDB, falls back to memory) ------------------------------

const store = (() => {
  let db = null;
  const memory = new Map();
  const ready = new Promise((resolve) => {
    try {
      const req = indexedDB.open('liberian-recorder', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('clips', { keyPath: 'id' });
      req.onsuccess = () => { db = req.result; resolve(); };
      req.onerror = () => resolve();
    } catch (e) {
      resolve();
    }
  });
  const tx = (mode, fn) => new Promise((resolve, reject) => {
    const t = db.transaction('clips', mode);
    const result = fn(t.objectStore('clips'));
    t.oncomplete = () => resolve(result && result.result);
    t.onerror = () => reject(t.error);
  });
  return {
    ready,
    persistent: () => !!db,
    put: async (clip) => (db ? tx('readwrite', (s) => s.put(clip)) : memory.set(clip.id, clip)),
    delete: async (id) => (db ? tx('readwrite', (s) => s.delete(id)) : memory.delete(id)),
    clear: async () => (db ? tx('readwrite', (s) => s.clear()) : memory.clear()),
    all: async () => {
      const clips = db ? await tx('readonly', (s) => s.getAll()) : [...memory.values()];
      return clips.sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
    }
  };
})();

const local = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
};

// --- Speaker -------------------------------------------------------------------

const SPEAKER_FIELDS = { gender: 'spkGender', age: 'spkAge', county: 'spkCounty', firstLanguage: 'spkLanguage', microphone: 'spkMic' };

function newSpeakerCode() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let code = '';
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return 'spk-' + code;
}

let speaker = local.get('speaker', null);

function showSpeaker() {
  if (!speaker) speaker = { code: newSpeakerCode(), consent: false };
  $('spkCode').value = speaker.code;
  for (const [key, id] of Object.entries(SPEAKER_FIELDS)) $(id).value = speaker[key] || '';
  $('spkConsent').checked = !!speaker.consent;
}

function readSpeaker() {
  const info = { code: $('spkCode').value, consent: $('spkConsent').checked };
  for (const [key, id] of Object.entries(SPEAKER_FIELDS)) info[key] = $(id).value.trim();
  return info;
}

// --- Prompts -------------------------------------------------------------------

const PROMPTS = Object.entries(window.PROMPT_GROUPS || {}).flatMap(([group, list]) =>
  list.map((text, i) => ({ id: `${group}-${i}`, group, text }))
);

// Each speaker gets their own order, so partial sessions still cover all prompts
function promptOrder(code) {
  let seed = [...code].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const order = PROMPTS.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

let mode = 'prompt';
let currentPrompt = null;

function donePrompts() {
  return new Set(local.get(`done:${speaker.code}`, []));
}

function nextPrompt() {
  const done = donePrompts();
  const order = promptOrder(speaker.code);
  const remaining = order.filter((i) => !done.has(PROMPTS[i].id));
  currentPrompt = remaining.length ? PROMPTS[remaining[0]] : null;
  $('promptGroup').textContent = currentPrompt ? currentPrompt.group.replace(/_/g, ' ') : '';
  $('promptIndex').textContent = `${done.size + 1} of ${PROMPTS.length}`;
  $('promptText').textContent = currentPrompt ? currentPrompt.text : 'All sentences recorded. Thank you! Switch to Free speech or export.';
  $('transcript').value = currentPrompt ? currentPrompt.text : '';
  $('transcriptLabel').classList.add('hidden');
}

function markDone(promptId) {
  const done = donePrompts();
  done.add(promptId);
  local.set(`done:${speaker.code}`, [...done]);
}

// --- Audio capture -------------------------------------------------------------

let audioContext = null;
let mediaStream = null;
let processor = null;
let chunks = [];
let recording = false;
let recordStart = 0;
let lastTake = null; // { samples, stats }
let meterLevel = 0;

async function ensureMic() {
  if (audioContext) return;
  mediaStream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, sampleRate: SAMPLE_RATE, echoCancellation: true, noiseSuppression: true }
  });
  audioContext = new AudioContext({ sampleRate: SAMPLE_RATE });
  const source = audioContext.createMediaStreamSource(mediaStream);
  processor = audioContext.createScriptProcessor(2048, 1, 1);
  processor.onaudioprocess = (e) => {
    const data = e.inputBuffer.getChannelData(0);
    let peak = 0;
    for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
    meterLevel = Math.max(peak, meterLevel * 0.8);
    if (!recording) return;
    chunks.push(data.slice());
    if ((performance.now() - recordStart) / 1000 >= MAX_SECONDS) stopRecording();
  };
  source.connect(processor);
  processor.connect(audioContext.destination);
  drawMeter();
}

function drawMeter() {
  const fill = $('meterFill');
  fill.style.width = `${Math.min(100, meterLevel * 140)}%`;
  fill.classList.toggle('loud', meterLevel > 0.95);
  if (recording) setStatus(`Recording… ${((performance.now() - recordStart) / 1000).toFixed(1)}s (press Space to stop)`);
  requestAnimationFrame(drawMeter);
}

function setStatus(text, kind = '') {
  const el = $('recStatus');
  el.textContent = text;
  el.className = 'rec-status' + (kind ? ' ' + kind : '');
}

async function startRecording() {
  try {
    await ensureMic();
  } catch (e) {
    setStatus('Microphone not available: ' + e.message, 'warn');
    return;
  }
  if (audioContext.state === 'suspended') await audioContext.resume();
  chunks = [];
  lastTake = null;
  recording = true;
  recordStart = performance.now();
  document.body.classList.add('recording');
  $('saveBtn').disabled = true;
  $('playBtn').disabled = true;
}

function stopRecording() {
  if (!recording) return;
  recording = false;
  document.body.classList.remove('recording');

  const total = chunks.reduce((n, c) => n + c.length, 0);
  const raw = new Float32Array(total);
  let offset = 0;
  for (const c of chunks) { raw.set(c, offset); offset += c.length; }

  const samples = trimSilence(raw);
  const stats = analyse(samples);
  lastTake = { samples, stats };

  const problem = takeProblem(stats);
  if (problem) {
    setStatus(problem, 'warn');
  } else {
    setStatus(`Good: ${stats.duration.toFixed(1)}s. Play it back or press Enter to save.`, 'ok');
  }
  $('saveBtn').disabled = !!problem && !problem.startsWith('Quiet');
  $('playBtn').disabled = false;
}

// Cut long silence at the start/end, keeping a little padding
function trimSilence(samples) {
  const frame = 320; // 20ms
  const threshold = 0.02;
  let first = -1;
  let last = -1;
  for (let i = 0; i + frame <= samples.length; i += frame) {
    let sum = 0;
    for (let j = i; j < i + frame; j++) sum += samples[j] * samples[j];
    if (Math.sqrt(sum / frame) > threshold) {
      if (first < 0) first = i;
      last = i + frame;
    }
  }
  if (first < 0) return samples;
  const pad = Math.round(EDGE_PADDING * SAMPLE_RATE);
  return samples.slice(Math.max(0, first - pad), Math.min(samples.length, last + pad));
}

function analyse(samples) {
  let peak = 0;
  let clipped = 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    peak = Math.max(peak, a);
    if (a > 0.99) clipped++;
    sum += samples[i] * samples[i];
  }
  return {
    duration: samples.length / SAMPLE_RATE,
    peak,
    rms: Math.sqrt(sum / Math.max(1, samples.length)),
    clippedRatio: clipped / Math.max(1, samples.length)
  };
}

function takeProblem(s) {
  if (s.duration < MIN_SECONDS) return 'Too short. Record again.';
  if (s.duration >= MAX_SECONDS - 0.1) return `Too long (max ${MAX_SECONDS}s). Record a shorter piece.`;
  if (s.peak < 0.02) return 'No voice heard. Check the microphone and record again.';
  if (s.clippedRatio > 0.002) return 'Too loud (distorted). Move back from the microphone and record again.';
  if (s.peak < 0.08) return 'Quiet. Speak up or move closer (you can still save).';
  return '';
}

function playTake() {
  if (!lastTake) return;
  const ctx = new AudioContext();
  const buffer = ctx.createBuffer(1, lastTake.samples.length, SAMPLE_RATE);
  buffer.copyToChannel(lastTake.samples, 0);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(ctx.destination);
  src.onended = () => ctx.close();
  src.start();
}

// --- WAV + ZIP encoding --------------------------------------------------------

function encodeWav(samples) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buffer);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, SAMPLE_RATE, true); v.setUint32(28, SAMPLE_RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// Minimal ZIP writer (no compression: WAV audio doesn't compress well anyway)
async function buildZip(files) {
  const enc = new TextEncoder();
  const parts = [];
  const central = [];
  let offset = 0;
  for (const { name, data } of files) {
    const bytes = data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : enc.encode(data);
    const nameBytes = enc.encode(name);
    const crc = crc32(bytes);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true);
    local.setUint32(14, crc, true); local.setUint32(18, bytes.length, true); local.setUint32(22, bytes.length, true);
    local.setUint16(26, nameBytes.length, true);
    parts.push(local.buffer, nameBytes, bytes);

    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true); cd.setUint16(8, 0x0800, true);
    cd.setUint32(16, crc, true); cd.setUint32(20, bytes.length, true); cd.setUint32(24, bytes.length, true);
    cd.setUint16(28, nameBytes.length, true); cd.setUint32(42, offset, true);
    central.push(cd.buffer, nameBytes);
    offset += 30 + nameBytes.length + bytes.length;
  }
  const cdSize = central.reduce((n, p) => n + p.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
}

// --- Saving and exporting ------------------------------------------------------

async function saveTake() {
  if (!lastTake || recording) return;
  const text = $('transcript').value.trim();
  const now = new Date();
  const id = `${speaker.code}-${now.toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}-${Math.random().toString(36).slice(2, 6)}`;
  await store.put({
    id,
    speaker: speaker.code,
    speakerInfo: { ...speaker },
    kind: mode,
    promptId: mode === 'prompt' && currentPrompt ? currentPrompt.id : null,
    group: mode === 'prompt' && currentPrompt ? currentPrompt.group : 'free_speech',
    text,
    edited: mode === 'prompt' && currentPrompt ? text !== currentPrompt.text : false,
    duration: Number(lastTake.stats.duration.toFixed(3)),
    peak: Number(lastTake.stats.peak.toFixed(3)),
    recordedAt: now.toISOString(),
    wav: encodeWav(lastTake.samples)
  });
  if (mode === 'prompt' && currentPrompt) markDone(currentPrompt.id);
  lastTake = null;
  $('saveBtn').disabled = true;
  $('playBtn').disabled = true;
  setStatus('Saved. Press Space to record the next one.', 'ok');
  if (mode === 'prompt') nextPrompt();
  else $('transcript').value = '';
  updateStats();
}

function skipPrompt() {
  if (mode !== 'prompt' || !currentPrompt) return;
  markDone(currentPrompt.id); // skipped prompts are not shown again for this speaker
  lastTake = null;
  $('saveBtn').disabled = true;
  setStatus('Skipped. Press Space to record.');
  nextPrompt();
}

async function exportZip() {
  const clips = await store.all();
  if (!clips.length) {
    $('storageNote').textContent = 'Nothing to export yet.';
    return;
  }
  const files = [];
  const lines = [];
  for (const c of clips) {
    const file = `clips/${c.speaker}/${c.id}.wav`;
    files.push({ name: file, data: c.wav });
    const { wav, speakerInfo, ...meta } = c;
    lines.push(JSON.stringify({ ...meta, file, sampleRate: SAMPLE_RATE, speakerInfo }));
  }
  files.push({ name: 'metadata.jsonl', data: lines.join('\n') + '\n' });
  files.push({
    name: 'README.txt',
    data: 'Liberian Speech Recorder export.\nmetadata.jsonl has one line per clip: file, text (what was said), speaker, kind (prompt/free), duration.\nClips with empty text still need a transcript.\nProcess with training/scripts/prepare_dataset.py.\n'
  });
  const zip = await buildZip(files);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(zip);
  a.download = `liberian-speech-${new Date().toISOString().slice(0, 10)}-${clips.length}clips.zip`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  $('storageNote').textContent = `Exported ${clips.length} clips (${(zip.size / 1e6).toFixed(1)} MB). Keep the file safe before deleting anything here.`;
}

async function updateStats() {
  const clips = await store.all();
  const mins = clips.reduce((n, c) => n + c.duration, 0) / 60;
  const mine = speaker ? clips.filter((c) => c.speaker === speaker.code) : [];
  const speakers = new Set(clips.map((c) => c.speaker)).size;
  $('stats').textContent = `${clips.length} clips · ${mins.toFixed(1)} min · ${speakers} speaker${speakers === 1 ? '' : 's'}` +
    (mine.length ? ` · this speaker ${mine.length}` : '');
  if (!store.persistent()) {
    $('storageNote').textContent = '⚠ This browser cannot keep recordings after closing. Export before you close the page.';
  }
}

// --- UI wiring -----------------------------------------------------------------

function setMode(next) {
  mode = next;
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.mode === mode));
  $('promptMode').classList.toggle('hidden', mode !== 'prompt');
  $('freeMode').classList.toggle('hidden', mode !== 'free');
  $('transcriptLabel').classList.toggle('hidden', mode !== 'free');
  $('editBtn').classList.toggle('hidden', mode !== 'prompt');
  $('skipBtn').classList.toggle('hidden', mode !== 'prompt');
  if (mode === 'prompt') nextPrompt();
  else $('transcript').value = '';
}

$('startBtn').addEventListener('click', () => {
  const info = readSpeaker();
  if (!info.consent) {
    alert('Please read and tick the consent box first.');
    return;
  }
  speaker = info;
  local.set('speaker', speaker);
  $('speakerCard').classList.add('hidden');
  $('recordCard').classList.remove('hidden');
  setMode('prompt');
  updateStats();
});

$('newSpeakerBtn').addEventListener('click', () => {
  speaker = null;
  showSpeaker();
});

$('changeSpeakerBtn').addEventListener('click', () => {
  $('recordCard').classList.add('hidden');
  $('speakerCard').classList.remove('hidden');
  showSpeaker();
});

document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => setMode(t.dataset.mode)));
$('recBtn').addEventListener('click', () => (recording ? stopRecording() : startRecording()));
$('playBtn').addEventListener('click', playTake);
$('saveBtn').addEventListener('click', saveTake);
$('skipBtn').addEventListener('click', skipPrompt);
$('editBtn').addEventListener('click', () => {
  $('transcriptLabel').classList.remove('hidden');
  $('transcript').focus();
});
$('exportBtn').addEventListener('click', exportZip);

$('undoBtn').addEventListener('click', async () => {
  const clips = await store.all();
  const last = clips[clips.length - 1];
  if (!last || !confirm('Delete the most recent recording?')) return;
  await store.delete(last.id);
  if (last.promptId) {
    const done = new Set(local.get(`done:${last.speaker}`, []));
    done.delete(last.promptId);
    local.set(`done:${last.speaker}`, [...done]);
    if (speaker && last.speaker === speaker.code && mode === 'prompt') nextPrompt();
  }
  updateStats();
});

$('clearBtn').addEventListener('click', async () => {
  if (!confirm('Delete ALL recordings in this browser? Export them first if you have not.')) return;
  await store.clear();
  updateStats();
});

document.addEventListener('keydown', (e) => {
  if ($('recordCard').classList.contains('hidden')) return;
  const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);
  if (e.code === 'Space' && !typing) {
    e.preventDefault();
    recording ? stopRecording() : startRecording();
  } else if (e.key === 'Enter' && !e.shiftKey && (!typing || document.activeElement.id === 'transcript') && !$('saveBtn').disabled) {
    e.preventDefault();
    saveTake();
  }
});

store.ready.then(() => {
  showSpeaker();
  updateStats();
});
