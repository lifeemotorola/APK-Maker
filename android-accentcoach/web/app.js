/* ============================================================================
 * Kolokwa Accent Coach — single-page app
 *
 * Shows English words. The user reads each word in Kolokwa and records it.
 * Each recording is encoded as MP3 and saved to the device for accent model
 * training data collection.
 *
 * Runs fully offline in a WebView served by a local HTTP server.
 * All progress stored in localStorage.
 * ==========================================================================*/
(function () {
'use strict';

/* ------------------------------ data ---------------------------------- */
const BANK = (typeof window !== 'undefined' && window.WORDBANK) ? window.WORDBANK : [];
const ICONS = (typeof window !== 'undefined' && window.ICONS) ? window.ICONS : {};

const CATS = [...new Set(BANK.map(w => w.cat))];

/* ------------------------------ state --------------------------------- */
let state = {
  screen: 'home',
  category: 'All',
  practice: [],
  practiceIndex: 0,
  practiceDone: new Set(),
  allDone: new Set(),
  // recording
  mediaRecorder: null,
  recChunks: [],
  recStream: null,
  recSeconds: 0,
  recTimerInterval: null,
  audioEl: null,
  // mp3 encoding
  encBlob: null,
  encProgress: false,
  // recording counts
  recCountByWord: {},
  totalSaved: 0,
  recDirPath: '',
};

/* ------------------------------ utils ---------------------------------- */
function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function loadState() {
  try {
    const s = JSON.parse(localStorage.getItem('accentcoach') || '{}');
    if (s.allDone) state.allDone = new Set(s.allDone);
    if (s.recCountByWord) state.recCountByWord = s.recCountByWord;
    if (s.totalSaved) state.totalSaved = s.totalSaved;
  } catch (e) {}
}
function saveState() {
  try {
    localStorage.setItem('accentcoach', JSON.stringify({
      allDone: [...state.allDone],
      recCountByWord: state.recCountByWord,
      totalSaved: state.totalSaved,
    }));
  } catch (e) {}
}

let toastTimer = null;
function toast(msg, type) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = 'show' + (type ? ' ' + type : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = ''; }, 2500);
}

function fmtTime(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return m + ':' + String(s).padStart(2, '0');
}

function findWord(id) {
  return BANK.find(w => w.id === id);
}

/* ------------------------------ back navigation ---------------------- */
window.__back = function() {
  if (state.screen === 'practice') {
    stopRecording();
    renderHome();
    return true;
  }
  if (state.screen === 'stats') {
    renderHome();
    return true;
  }
  return false;
};

/* ------------------------------ recording ----------------------------- */
async function startRecording() {
  try {
    // Pre-check: verify the app has RECORD_AUDIO permission
    if (window.AndroidBridge && window.AndroidBridge.hasAudioPermission) {
      if (!window.AndroidBridge.hasAudioPermission()) {
        toast('Tap grant microphone permission when prompted', 'error');
        return;
      }
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      toast('Audio recording not supported in this browser', 'error');
      return;
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    state.recStream = stream;
    state.recChunks = [];

    const mime = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '';
    state.mediaRecorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);

    state.mediaRecorder.ondataavailable = (e) => {
      if (e.data.size > 0) state.recChunks.push(e.data);
    };
    state.mediaRecorder.onstop = () => {
      const blob = new Blob(state.recChunks, {
        type: state.mediaRecorder.mimeType || 'audio/webm'
      });
      if (blob.size > 0) {
        const url = URL.createObjectURL(blob);
        if (state.audioEl) state.audioEl.src = url;

        // Encode and save as MP3
        const word = findWord(state.practice[state.practiceIndex]);
        if (word) {
          encodeAndSaveMp3(blob, word);
        }

        if (state.autoPlay) playBack();
      }
      if (state.recStream) {
        state.recStream.getTracks().forEach(t => t.stop());
        state.recStream = null;
      }
    };

    state.mediaRecorder.start();
    state.recSeconds = 0;
    state.recTimerInterval = setInterval(() => {
      state.recSeconds++;
      updateRecUI();
    }, 1000);
    updateRecUI();
    toast('Recording… read the word aloud', 'success');
  } catch (err) {
    console.error('Recording error:', err);
    const name = (err && err.name) ? err.name : '';
    const msg = (err && err.message) ? err.message : String(err);
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      toast('Permission denied. Grant mic access and try again.', 'error');
    } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      toast('No microphone found on this device', 'error');
    } else {
      toast('Recording failed: ' + msg, 'error');
    }
  }
}

function stopRecording() {
  if (state.mediaRecorder && state.mediaRecorder.state !== 'inactive') {
    state.mediaRecorder.stop();
  }
  if (state.recTimerInterval) {
    clearInterval(state.recTimerInterval);
    state.recTimerInterval = null;
  }
  state.recSeconds = 0;
  updateRecUI();
}

function playBack() {
  if (!state.audioEl) return;
  state.audioEl.play().catch(() => {});
}

/* ------------------------------ MP3 encoding --------------------------- */
function encodeAndSaveMp3(blob, word) {
  state.encProgress = true;
  toast('Encoding MP3…', 'success');

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const tmpAudio = new Audio();
  tmpAudio.src = URL.createObjectURL(blob);

  tmpAudio.addEventListener('loadeddata', async () => {
    try {
      const sampleRate = 16000;
      const offlineCtx = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)({
        sampleRate: sampleRate,
        channels: 1,
        length: Math.ceil(tmpAudio.duration * sampleRate),
      });
      const offlineSource = offlineCtx.createMediaElementSource(tmpAudio);
      offlineSource.connect(offlineCtx.destination);
      const rendered = await offlineCtx.startRendering();
      const pcm = rendered.getChannelData(0);

      const mp3Data = lamejsMP3Encode(pcm, sampleRate);
      if (!mp3Data || mp3Data.length === 0) {
        toast('Encoding failed', 'error');
        state.encProgress = false;
        return;
      }

      const b64 = arrayBufferToBase64(mp3Data);
      const count = (state.recCountByWord[word.id] || 0) + 1;
      state.recCountByWord[word.id] = count;
      state.totalSaved++;
      saveState();

      const ts = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
      const safeEn = word.en.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 30);
      const fileName = `${ts}_${word.id}_${safeEn}_att${count}.mp3`;

      let saved = '';
      if (window.AndroidBridge && window.AndroidBridge.saveRecording) {
        saved = window.AndroidBridge.saveRecording(b64, fileName);
      }
      if (saved) {
        toast(`Saved! ${fileName}`, 'success');
        if (window.AndroidBridge && window.AndroidBridge.getRecordingsPath) {
          state.recDirPath = window.AndroidBridge.getRecordingsPath();
        }
      } else {
        toast('File saved in-memory (no native bridge)', 'success');
      }

      const mp3Blob = new Blob([mp3Data], { type: 'audio/mpeg' });
      const mp3Url = URL.createObjectURL(mp3Blob);
      if (state.audioEl) {
        state.audioEl.src = mp3Url;
        const el = document.getElementById('playLabel');
        if (el) el.textContent = 'Play your recording';
      }
      state.encProgress = false;
    } catch (err) {
      console.error('MP3 encoding error:', err);
      toast('Encoding error: ' + (err.message || err), 'error');
      state.encProgress = false;
    } finally {
      URL.revokeObjectURL(tmpAudio.src);
    }
  });

  tmpAudio.addEventListener('error', () => {
    toast('Could not decode recording', 'error');
    state.encProgress = false;
  });
}

function arrayBufferToBase64(buffer) {
  let binary = '';
  const bytes = new Uint8Array(buffer);
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function lamejsMP3Encode(pcm, sampleRate) {
  if (!window.lamejs || !window.lamejs.Mp3Encoder) return null;
  const mp3encoder = new window.lamejs.Mp3Encoder(1, sampleRate, 128);
  const samplesPerFrame = 1152;
  const mp3 = [];
  for (let i = 0; i < pcm.length; i += samplesPerFrame) {
    const samples = pcm.subarray(i, i + samplesPerFrame);
    const int16 = new Int16Array(samples.length);
    for (let j = 0; j < samples.length; j++) {
      let s = Math.max(-1, Math.min(1, samples[j]));
      int16[j] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    const mp3buf = mp3encoder.encodeBuffer(int16);
    if (mp3buf.length > 0) {
      mp3.push(new Uint8Array(mp3buf));
    }
  }
  const flush = mp3encoder.flush();
  if (flush.length > 0) {
    mp3.push(new Uint8Array(flush));
  }
  const total = mp3.reduce((s, a) => s + a.length, 0);
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of mp3) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

/* ------------------------------ render ------------------------------- */
function render() {
  const app = document.getElementById('app');
  if (state.screen === 'home') renderHome();
  else if (state.screen === 'practice') renderPractice();
  else if (state.screen === 'stats') renderStats();
  else renderHome();
}

function renderHome() {
  state.screen = 'home';
  const doneCount = state.allDone.size;
  const total = BANK.length;

  let catsHtml = '<div class="cat-grid">';
  catsHtml += catCard('All', 'All Words', total, true);
  for (const cat of CATS) {
    const count = BANK.filter(w => w.cat === cat).length;
    const doneInCat = BANK.filter(w => w.cat === cat && state.allDone.has(w.id)).length;
    catsHtml += catCard(cat, cat, count, false, doneInCat);
  }
  catsHtml += '</div>';

  document.getElementById('app').innerHTML = `
    <div class="topbar">
      <div class="title">Kolokwa Accent Coach</div>
      <div class="stats">
        <span>${ICONS.star || ''} ${doneCount}/${total}</span>
        <span>${ICONS.mic || ''} ${state.totalSaved} rec</span>
      </div>
    </div>
    <div class="content">
      <div class="home-hero">
        ${ICONS.mic || ''}
        <h1>Kolokwa Accent Practice</h1>
        <p>Each word shows English. Read it in Kolokwa and record. Every recording is saved as a .mp3 file for your accent model.</p>
      </div>
      <div class="section-title">Choose a category</div>
      ${catsHtml}
    </div>
  `;

  document.querySelectorAll('.cat-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.category = btn.dataset.cat;
      openPractice(state.category);
    });
  });
}

function catCard(cat, name, count, active, doneInCat) {
  const doneBadge = (doneInCat !== undefined)
    ? `<div class="cat-count">${doneInCat} done</div>`
    : `<div class="cat-count">${count} words</div>`;
  return `
    <div class="cat-btn ${active ? 'active' : ''}" data-cat="${esc(cat)}">
      ${ICONS.book || ''}
      <div class="cat-name">${esc(name)}</div>
      ${doneBadge}
    </div>
  `;
}

function openPractice(category) {
  let words = BANK;
  if (category && category !== 'All') {
    words = BANK.filter(w => w.cat === category);
  }
  words = words.slice().sort((a, b) => {
    const da = state.allDone.has(a.id) ? 1 : 0;
    const db = state.allDone.has(b.id) ? 1 : 0;
    return da - db;
  });
  state.practice = words.map(w => w.id);
  state.practiceIndex = 0;
  state.practiceDone = new Set();
  state.screen = 'practice';
  renderPractice();
}

function renderPractice() {
  if (state.practice.length === 0) {
    toast('No words in this category', 'error');
    renderHome();
    return;
  }
  if (state.practiceIndex >= state.practice.length) {
    toast('Practice complete!', 'success');
    renderHome();
    return;
  }

  const word = findWord(state.practice[state.practiceIndex]);
  if (!word) { renderHome(); return; }

  const total = state.practice.length;
  const doneCount = state.practiceDone.size;
  const progressPct = Math.round((doneCount / total) * 100);
  const recCount = state.recCountByWord[word.id] || 0;
  const encMsg = state.encProgress ? '<div style="font-size:13px;color:var(--amber);font-weight:600;margin-top:6px">Encoding MP3…</div>' : '';
  const savedMsg = recCount > 0 && !state.encProgress
    ? `<div style="font-size:13px;color:var(--green);font-weight:600;margin-top:6px">${ICONS.check || ''} ${recCount} recording saved as MP3</div>`
    : '';

  document.getElementById('app').innerHTML = `
    <div class="topbar">
      <div class="title">${esc(state.category === 'All' ? 'All Words' : state.category)}</div>
      <div class="stats">
        <span>${ICONS.star || ''} ${doneCount}/${total}</span>
      </div>
    </div>
    <div class="content practice-wrap">
      <div class="progress-row">
        <span>${doneCount}/${total}</span>
        <div class="progress-bar"><div class="fill" style="width:${progressPct}%"></div></div>
      </div>

      <div class="word-display">
        <div class="word-label">Read this in Kolokwa</div>
        <div class="word-en">${esc(word.en)}</div>
        ${encMsg}
        ${savedMsg}
      </div>

      <div class="rec-area">
        <div class="rec-status ${state.mediaRecorder && state.mediaRecorder.state === 'recording' ? 'recording' : ''}" id="recStatus">
          ${ICONS.wave || ''}
          <span id="recStatusText">${state.mediaRecorder && state.mediaRecorder.state === 'recording' ? 'Recording…' : 'Tap to record yourself'}</span>
        </div>
        <div class="rec-timer ${state.mediaRecorder && state.mediaRecorder.state === 'recording' ? 'recording' : ''}" id="recTimer">
          ${state.mediaRecorder && state.mediaRecorder.state === 'recording' ? fmtTime(state.recSeconds) : '0:00'}
        </div>
        <div class="rec-wave ${state.mediaRecorder && state.mediaRecorder.state === 'recording' ? 'recording' : ''}" id="recWave"></div>
        <button class="rec-btn ${state.mediaRecorder && state.mediaRecorder.state === 'recording' ? 'recording' : ''}" id="recBtn">
          ${state.mediaRecorder && state.mediaRecorder.state === 'recording' ? (ICONS.micOff || '') : (ICONS.mic || '')}
        </button>
      </div>

      <div class="playback">
        <button class="play-btn ${state.audioEl ? '' : 'disabled'}" id="playBtn">
          ${ICONS.play || ''}
        </button>
        <div class="play-label" id="playLabel">${state.audioEl ? 'Play your recording' : 'No recording yet'}</div>
      </div>

      <div class="nav-row">
        <button class="nav-btn" id="prevBtn" ${state.practiceIndex === 0 ? 'disabled' : ''}>
          ${ICONS.prev || ''} Prev
        </button>
        <button class="nav-btn primary" id="nextBtn">
          ${state.practiceIndex === total - 1 ? 'Finish' : 'Next'} ${ICONS.next || ''}
        </button>
      </div>
    </div>
    <audio id="audioPlayer" style="display:none"></audio>
  `;

  const waveEl = document.getElementById('recWave');
  for (let i = 0; i < 40; i++) {
    const bar = document.createElement('div');
    bar.className = 'bar';
    waveEl.appendChild(bar);
  }

  document.getElementById('recBtn').addEventListener('click', onRecBtn);
  document.getElementById('playBtn').addEventListener('click', onPlayBtn);
  document.getElementById('prevBtn').addEventListener('click', onPrev);
  document.getElementById('nextBtn').addEventListener('click', onNext);

  state.audioEl = document.getElementById('audioPlayer');
  if (state.audioEl && state.audioEl.src) {
    const el = document.getElementById('playLabel');
    if (el) el.textContent = 'Play your recording';
  }

  if (state.mediaRecorder && state.mediaRecorder.state === 'recording') {
    startWaveform();
  }
}

/* ------------------------------ recording UI -------------------------- */
function updateRecUI() {
  const recording = state.mediaRecorder && state.mediaRecorder.state === 'recording';
  const statusEl = document.getElementById('recStatus');
  const timerEl = document.getElementById('recTimer');
  const btnEl = document.getElementById('recBtn');
  const waveEl = document.getElementById('recWave');
  const labelEl = document.getElementById('recStatusText');

  if (statusEl) {
    statusEl.className = 'rec-status' + (recording ? ' recording' : '');
    statusEl.innerHTML = (ICONS.wave || '') + '<span>' + (recording ? 'Recording…' : 'Tap to record yourself') + '</span>';
  }
  if (timerEl) {
    timerEl.className = 'rec-timer' + (recording ? ' recording' : '');
    timerEl.textContent = recording ? fmtTime(state.recSeconds) : '0:00';
  }
  if (btnEl) {
    btnEl.className = 'rec-btn' + (recording ? ' recording' : '');
    btnEl.innerHTML = recording ? (ICONS.micOff || '') : (ICONS.mic || '');
  }
  if (waveEl) {
    waveEl.className = 'rec-wave' + (recording ? ' recording' : '');
  }
  if (labelEl) {
    labelEl.textContent = recording ? 'Recording…' : 'Tap to record yourself';
  }
}

let waveformRAF = null;
let waveformCtx = null;
function startWaveform() {
  if (!state.recStream) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    waveformCtx = new AudioCtx();
    const source = waveformCtx.createMediaStreamSource(state.recStream);
    const analyser = waveformCtx.createAnalyser();
    analyser.fftSize = 128;
    source.connect(analyser);
    const data = new Uint8Array(analyser.fftSize);
    const bars = document.querySelectorAll('#recWave .bar');

    function draw() {
      if (!state.mediaRecorder || state.mediaRecorder.state !== 'recording') {
        cancelAnimationFrame(waveformRAF);
        return;
      }
      analyser.getByteFrequencyData(data);
      bars.forEach((bar, i) => {
        const v = data[i] / 255;
        const h = Math.max(8, v * 40);
        bar.style.height = h + 'px';
      });
      waveformRAF = requestAnimationFrame(draw);
    }
    draw();
  } catch (e) {}
}

function stopWaveform() {
  if (waveformRAF) {
    cancelAnimationFrame(waveformRAF);
    waveformRAF = null;
  }
  if (waveformCtx) {
    try { waveformCtx.close(); } catch (e) {}
    waveformCtx = null;
  }
  document.querySelectorAll('#recWave .bar').forEach(bar => {
    bar.style.height = '8px';
  });
}

function onRecBtn() {
  const recording = state.mediaRecorder && state.mediaRecorder.state === 'recording';
  if (recording) {
    stopRecording();
    stopWaveform();
    toast('Recording saved. Tap play to listen.', 'success');
  } else {
    startRecording();
  }
}

function onPlayBtn() {
  if (!state.audioEl || !state.audioEl.src) {
    toast('Record something first', 'error');
    return;
  }
  if (state.audioEl.paused) {
    playBack();
    const el = document.getElementById('playLabel');
    if (el) el.textContent = 'Playing…';
    state.audioEl.onended = () => {
      const e2 = document.getElementById('playLabel');
      if (e2) e2.textContent = 'Play your recording';
    };
  } else {
    state.audioEl.pause();
    const el = document.getElementById('playLabel');
    if (el) el.textContent = 'Play your recording';
  }
}

function onPrev() {
  if (state.practiceIndex > 0) {
    stopRecording();
    stopWaveform();
    state.practiceIndex--;
    renderPractice();
  }
}

function onNext() {
  stopRecording();
  stopWaveform();
  const word = findWord(state.practice[state.practiceIndex]);
  if (word) {
    state.practiceDone.add(word.id);
    state.allDone.add(word.id);
    saveState();
  }
  state.practiceIndex++;
  if (state.practiceIndex >= state.practice.length) {
    toast('Practice complete! Great work.', 'success');
    renderHome();
  } else {
    renderPractice();
  }
}

/* ------------------------------ stats -------------------------------- */
function renderStats() {
  state.screen = 'stats';
  const total = BANK.length;
  const done = state.allDone.size;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  const totalRec = state.totalSaved;
  const recPath = state.recDirPath || 'Recordings saved on device';

  const byCat = {};
  for (const cat of CATS) {
    const inCat = BANK.filter(w => w.cat === cat);
    byCat[cat] = { total: inCat.length, done: inCat.filter(w => state.allDone.has(w.id)).length };
  }

  let catRows = '';
  for (const cat of CATS) {
    const c = byCat[cat];
    const cp = c.total > 0 ? Math.round((c.done / c.total) * 100) : 0;
    catRows += `
      <div class="word-row" style="cursor:default">
        <div style="flex:1">
          <div class="row-en">${esc(cat)}</div>
          <div class="row-kol" style="font-size:12px;color:var(--text-faint)">${c.done} / ${c.total} done</div>
        </div>
        <div style="font-size:14px;font-weight:700;color:var(--green)">${cp}%</div>
      </div>
    `;
  }

  document.getElementById('app').innerHTML = `
    <div class="topbar">
      <div class="title">Progress</div>
    </div>
    <div class="content">
      <div class="stat-card">
        <h3>Overall</h3>
        <div class="stat-grid">
          <div class="stat-item">
            <div class="stat-num">${done}/${total}</div>
            <div class="stat-label">Words practiced</div>
          </div>
          <div class="stat-item">
            <div class="stat-num">${pct}%</div>
            <div class="stat-label">Complete</div>
          </div>
        </div>
      </div>
      <div class="stat-card">
        <h3>Recordings</h3>
        <div class="stat-grid">
          <div class="stat-item">
            <div class="stat-num">${totalRec}</div>
            <div class="stat-label">MP3 files saved</div>
          </div>
          <div class="stat-item">
            <div class="stat-num" style="font-size:16px;line-height:1.4">${esc(recPath)}</div>
            <div class="stat-label">Saved location</div>
          </div>
        </div>
      </div>
      <div class="section-title">By category</div>
      ${catRows}
      <div class="nav-row" style="margin-top:20px">
        <button class="nav-btn primary" onclick="window.__back()">Back to Home</button>
      </div>
    </div>
  `;
}

/* ------------------------------ boot --------------------------------- */
function boot() {
  loadState();
  if (window.AndroidBridge && window.AndroidBridge.getRecordingsPath) {
    state.recDirPath = window.AndroidBridge.getRecordingsPath();
  }
  render();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}

})();
