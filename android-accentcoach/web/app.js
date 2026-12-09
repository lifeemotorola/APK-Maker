/* ============================================================================
 * Kolokwa Accent Coach — single-page app
 *
 * Shows English words. The user reads each word in Kolokwa and records it.
 * Recording is done natively in Android (AudioRecord, 16 kHz mono PCM),
 * returned to the web layer, encoded as MP3 via lamejs, and saved to the
 * device's KolokwaCoach/ directory for accent model training.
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
  // native recording
  isRecording: false,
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
  if (!el) return;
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

/* ------------------------------ navigation -------------------------- */
window.__back = function() {
  if (document.getElementById('navDrawer') &&
      document.getElementById('navDrawer').classList.contains('open')) {
    closeNavDrawer();
    return true;
  }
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

/* ------------------------------ hamburger menu ---------------------- */
function toggleNavDrawer() {
  const drawer = document.getElementById('navDrawer');
  const overlay = document.getElementById('navOverlay');
  if (drawer.classList.contains('open')) {
    closeNavDrawer();
  } else {
    drawer.classList.add('open');
    if (overlay) overlay.classList.add('open');
  }
}

function closeNavDrawer() {
  const drawer = document.getElementById('navDrawer');
  const overlay = document.getElementById('navOverlay');
  if (drawer) drawer.classList.remove('open');
  if (overlay) overlay.classList.remove('open');
}

/* ------------------------------ recording (native) ------------------ */
function startRecording() {
  try {
    if (!window.AndroidBridge || !window.AndroidBridge.startRecording) {
      toast('Recording bridge not available', 'error');
      return;
    }
    // Pre-check permission
    if (window.AndroidBridge.hasAudioPermission && !window.AndroidBridge.hasAudioPermission()) {
      toast('Tap grant microphone permission when prompted', 'error');
      return;
    }

    const result = window.AndroidBridge.startRecording();
    if (result === 'ok') {
      state.isRecording = true;
      state.recSeconds = 0;
      state.recTimerInterval = setInterval(() => {
        state.recSeconds++;
        updateRecUI();
      }, 1000);
      updateRecUI();
      startWaveform();
      toast('Recording… read the word aloud', 'success');
    } else if (result === 'no-permission') {
      toast('Microphone permission required. Grant it and try again.', 'error');
    } else if (result === 'already-recording') {
      toast('Already recording', 'error');
    } else {
      toast('Recording error: ' + result, 'error');
    }
  } catch (err) {
    console.error('Recording error:', err);
    toast('Recording failed: ' + (err.message || err), 'error');
  }
}

function stopRecording() {
  if (!state.isRecording) return;

  try {
    const pcmBase64 = window.AndroidBridge ? window.AndroidBridge.stopRecording() : '';
    state.isRecording = false;

    if (state.recTimerInterval) {
      clearInterval(state.recTimerInterval);
      state.recTimerInterval = null;
    }
    state.recSeconds = 0;
    stopWaveform();
    updateRecUI();

    if (pcmBase64 && pcmBase64.length > 0) {
      const pcmBytes = base64ToUint8Array(pcmBase64);
      const word = findWord(state.practice[state.practiceIndex]);
      if (word) {
        encodePcmToMp3AndSave(pcmBytes, word);
      }
    } else {
      toast('Recording was empty', 'error');
    }
  } catch (err) {
    console.error('stopRecording error:', err);
    toast('Stop recording failed: ' + (err.message || err), 'error');
  }
}

function base64ToUint8Array(b64) {
  const binary = atob(b64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/* ------------------------------ MP3 encoding --------------------------- */
function encodePcmToMp3AndSave(pcmBytes, word) {
  state.encProgress = true;
  toast('Encoding MP3…', 'success');

  try {
    const mp3Data = lamejsMP3Encode(pcmBytes, 16000);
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

    const saved = window.AndroidBridge && window.AndroidBridge.saveRecording
      ? window.AndroidBridge.saveRecording(b64, fileName)
      : '';

    if (saved) {
      toast(`Saved! ${fileName}`, 'success');
      if (window.AndroidBridge && window.AndroidBridge.getRecordingsPath) {
        state.recDirPath = window.AndroidBridge.getRecordingsPath();
      }
      // Auto-upload to GitHub if configured
      uploadToGitHub(b64, fileName, word);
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
  }
}

/* ------------------------------ GitHub upload ------------------------ */
function uploadToGitHub(b64Data, fileName, word) {
  if (!window.AndroidBridge || !window.AndroidBridge.uploadToGitHub) return;

  // Check if GitHub is configured
  const settings = getGitHubSettings();
  if (!settings.token) return; // Not configured — skip silently

  const commitMsg = `Recording: ${word.en} (${fileName})`;
  try {
    const result = JSON.parse(window.AndroidBridge.uploadToGitHub(b64Data, fileName, commitMsg));
    if (result.success) {
      toast(`Uploaded to GitHub: ${fileName}`, 'success');
      state.uploadedCount = (state.uploadedCount || 0) + 1;
    } else {
      toast('GitHub upload failed: ' + (result.message || 'unknown'), 'error');
    }
  } catch (err) {
    console.error('GitHub upload error:', err);
  }
}

function getGitHubSettings() {
  try {
    const raw = window.AndroidBridge && window.AndroidBridge.getGitHubSettings
      ? window.AndroidBridge.getGitHubSettings()
      : '{}';
    return JSON.parse(raw);
  } catch (e) {
    return {};
  }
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

function lamejsMP3Encode(pcmBytes, sampleRate) {
  if (!window.lamejs || !window.lamejs.Mp3Encoder) return null;
  // pcmBytes is a Uint8Array of raw 16-bit PCM (little-endian signed).
  // Convert to Int16Array for lamejs.
  const numSamples = Math.floor(pcmBytes.length / 2);
  const int16 = new Int16Array(numSamples);
  for (let i = 0; i < numSamples; i++) {
    const lo = pcmBytes[i * 2];
    const hi = pcmBytes[i * 2 + 1];
    int16[i] = (hi << 8) | lo;
  }

  const mp3encoder = new window.lamejs.Mp3Encoder(1, sampleRate, 128);
  const samplesPerFrame = 1152;
  const mp3 = [];
  for (let i = 0; i < int16.length; i += samplesPerFrame) {
    const chunk = int16.subarray(i, i + samplesPerFrame);
    const mp3buf = mp3encoder.encodeBuffer(chunk);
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

/* ------------------------------ playback ----------------------------- */
function playBack() {
  if (!state.audioEl) return;
  state.audioEl.play().catch(() => {});
}

/* ------------------------------ waveform (simulated) ----------------- */
let waveformRAF = null;
function startWaveform() {
  const waveEl = document.getElementById('recWave');
  if (!waveEl) return;
  const bars = waveEl.querySelectorAll('.bar');
  let phase = 0;

  function draw() {
    if (!state.isRecording) return;
    phase += 0.15;
    bars.forEach((bar, i) => {
      const v = (Math.sin(phase + i * 0.3) + 1) / 2;
      const h = Math.max(8, v * 36);
      bar.style.height = h + 'px';
    });
    waveformRAF = requestAnimationFrame(draw);
  }
  draw();
}

function stopWaveform() {
  if (waveformRAF) {
    cancelAnimationFrame(waveformRAF);
    waveformRAF = null;
  }
  document.querySelectorAll('#recWave .bar').forEach(bar => {
    bar.style.height = '8px';
  });
}

/* ------------------------------ render ------------------------------- */
function render() {
  const app = document.getElementById('app');
  if (state.screen === 'home') renderHome();
  else if (state.screen === 'practice') renderPractice();
  else if (state.screen === 'stats') renderStats();
  else if (state.screen === 'github') renderGitHub();
  else renderHome();
}

function navBar(title, opts) {
  const o = opts || {};
  const stats = (state.screen === 'home')
    ? `<div class="topbar-stats">
         <span>${ICONS.star || ''} ${state.allDone.size}/${BANK.length}</span>
         <span>${ICONS.mic || ''} ${state.totalSaved}</span>
       </div>`
    : '';
  return `
    <div class="topbar">
      <div class="topbar-left">
        <button class="icon-btn hamburger" id="hamburgerBtn" aria-label="Menu">
          <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
            <line x1="3" y1="6" x2="21" y2="6"/>
            <line x1="3" y1="12" x2="21" y2="12"/>
            <line x1="3" y1="18" x2="21" y2="18"/>
          </svg>
        </button>
        <div class="topbar-title">${esc(title)}</div>
      </div>
      ${stats}
    </div>
    <div class="nav-overlay" id="navOverlay"></div>
    <div class="nav-drawer" id="navDrawer">
      <div class="nav-drawer-header">
        <div class="nav-drawer-icon">${ICONS.mic || ''}</div>
        <div>
          <div class="nav-drawer-title">Kolokwa Accent Coach</div>
          <div class="nav-drawer-sub">Read English · Record Kolokwa</div>
        </div>
      </div>
      <div class="nav-drawer-item" data-nav="home">
        ${ICONS.home || ''}
        <span>Home</span>
      </div>
      ${CATS.map(cat => `
        <div class="nav-drawer-item" data-nav="cat" data-cat="${esc(cat)}">
          ${ICONS.book || ''}
          <span>${esc(cat)}</span>
        </div>
      `).join('')}
      <div class="nav-drawer-item" data-nav="stats">
        ${ICONS.chart || ''}
        <span>Progress</span>
      </div>
      <div class="nav-drawer-item" data-nav="github">
        ${ICONS.upload || ''}
        <span>GitHub Settings</span>
      </div>
    </div>
  `;
}

function renderHome() {
  state.screen = 'home';

  let catsHtml = '<div class="cat-grid">';
  catsHtml += catCard('All', 'All Words', BANK.length, true);
  for (const cat of CATS) {
    const count = BANK.filter(w => w.cat === cat).length;
    const doneInCat = BANK.filter(w => w.cat === cat && state.allDone.has(w.id)).length;
    catsHtml += catCard(cat, cat, count, false, doneInCat);
  }
  catsHtml += '</div>';

  document.getElementById('app').innerHTML = `
    ${navBar('Kolokwa Accent Coach')}
    <div class="content">
      <div class="home-hero">
        ${ICONS.mic || ''}
        <h1>Kolokwa Accent Practice</h1>
        <p>Read each English word in Kolokwa and record yourself. Every recording is saved as a .mp3 file for your accent model.</p>
        <div class="hero-stats">
          <div class="hero-stat">
            <div class="hero-stat-num">${BANK.length}</div>
            <div class="hero-stat-label">Words</div>
          </div>
          <div class="hero-stat">
            <div class="hero-stat-num">${state.totalSaved}</div>
            <div class="hero-stat-label">Recordings</div>
          </div>
          <div class="hero-stat">
            <div class="hero-stat-num">${state.allDone.size}</div>
            <div class="hero-stat-label">Practiced</div>
          </div>
        </div>
      </div>
      <div class="section-title">Choose a category</div>
      ${catsHtml}
    </div>
  `;

  attachNavHandlers();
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
  const encMsg = state.encProgress ? '<div class="rec-extra">Encoding MP3…</div>' : '';
  const savedMsg = recCount > 0 && !state.encProgress
    ? `<div class="rec-extra saved">${ICONS.check || ''} ${recCount} recording saved as MP3</div>`
    : '';

  document.getElementById('app').innerHTML = `
    ${navBar(state.category === 'All' ? 'All Words' : state.category)}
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
        <div class="rec-status ${state.isRecording ? 'recording' : ''}" id="recStatus">
          ${ICONS.wave || ''}
          <span>${state.isRecording ? 'Recording…' : 'Tap to record yourself'}</span>
        </div>
        <div class="rec-timer ${state.isRecording ? 'recording' : ''}" id="recTimer">
          ${state.isRecording ? fmtTime(state.recSeconds) : '0:00'}
        </div>
        <div class="rec-wave ${state.isRecording ? 'recording' : ''}" id="recWave"></div>
        <button class="rec-btn ${state.isRecording ? 'recording' : ''}" id="recBtn">
          ${state.isRecording ? (ICONS.micOff || '') : (ICONS.mic || '')}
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

  // Build waveform bars
  const waveEl = document.getElementById('recWave');
  for (let i = 0; i < 40; i++) {
    const bar = document.createElement('div');
    bar.className = 'bar';
    waveEl.appendChild(bar);
  }

  attachNavHandlers();
  document.getElementById('recBtn').addEventListener('click', onRecBtn);
  document.getElementById('playBtn').addEventListener('click', onPlayBtn);
  document.getElementById('prevBtn').addEventListener('click', onPrev);
  document.getElementById('nextBtn').addEventListener('click', onNext);

  state.audioEl = document.getElementById('audioPlayer');

  if (state.isRecording) {
    startWaveform();
  }
}

function attachNavHandlers() {
  const hamburger = document.getElementById('hamburgerBtn');
  if (hamburger) hamburger.addEventListener('click', toggleNavDrawer);

  const overlay = document.getElementById('navOverlay');
  if (overlay) overlay.addEventListener('click', closeNavDrawer);

  document.querySelectorAll('.nav-drawer-item').forEach(item => {
    item.addEventListener('click', () => {
      const nav = item.dataset.nav;
      closeNavDrawer();
      if (nav === 'home') {
        state.category = 'All';
        renderHome();
      } else if (nav === 'cat') {
        state.category = item.dataset.cat;
        openPractice(state.category);
      } else if (nav === 'stats') {
        renderStats();
      } else if (nav === 'github') {
        renderGitHub();
      }
    });
  });
}

function updateRecUI() {
  const statusEl = document.getElementById('recStatus');
  const timerEl = document.getElementById('recTimer');
  const btnEl = document.getElementById('recBtn');
  const waveEl = document.getElementById('recWave');

  if (statusEl) {
    statusEl.className = 'rec-status' + (state.isRecording ? ' recording' : '');
    statusEl.innerHTML = (ICONS.wave || '') + '<span>' + (state.isRecording ? 'Recording…' : 'Tap to record yourself') + '</span>';
  }
  if (timerEl) {
    timerEl.className = 'rec-timer' + (state.isRecording ? ' recording' : '');
    timerEl.textContent = state.isRecording ? fmtTime(state.recSeconds) : '0:00';
  }
  if (btnEl) {
    btnEl.className = 'rec-btn' + (state.isRecording ? ' recording' : '');
    btnEl.innerHTML = state.isRecording ? (ICONS.micOff || '') : (ICONS.mic || '');
  }
  if (waveEl) {
    waveEl.className = 'rec-wave' + (state.isRecording ? ' recording' : '');
  }
}

function onRecBtn() {
  if (state.isRecording) {
    stopRecording();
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
    state.practiceIndex--;
    renderPractice();
  }
}

function onNext() {
  stopRecording();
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
      <div class="stat-row">
        <div class="stat-row-info">
          <div class="stat-row-name">${esc(cat)}</div>
          <div class="stat-row-detail">${c.done} / ${c.total} done</div>
        </div>
        <div class="stat-row-pct">${cp}%</div>
      </div>
    `;
  }

  document.getElementById('app').innerHTML = `
    ${navBar('Progress')}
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
            <div class="stat-num stat-path">${esc(recPath)}</div>
            <div class="stat-label">Saved location</div>
          </div>
        </div>
      </div>
      <div class="section-title">By category</div>
      ${catRows}
    </div>
  `;

  attachNavHandlers();
}


/* ------------------------------ GitHub settings ---------------------- */
function renderGitHub() {
  state.screen = 'github';
  const s = getGitHubSettings();
  const token = s.token || '';
  const owner = s.owner || 'lifeemotorola';
  const repo = s.repo || 'APK-Maker';
  const path = s.path || 'accent-recordings';
  const configured = token ? 'configured' : 'not configured';
  const configuredClass = token ? 'configured' : 'not';

  document.getElementById('app').innerHTML = `
    ${navBar('GitHub Settings')}
    <div class="content">
      <div class="stat-card">
        <h3>Upload Recordings to GitHub</h3>
        <p class="gh-desc">
          After each recording is saved as an MP3 on your device, the app will
          automatically upload it to your GitHub repository. Recordings are
          stored in a subfolder so they stay organized.
        </p>
        <div class="gh-status ${configuredClass}">
          ${ICONS.upload || ''}
          <span>GitHub upload: ${configured}</span>
        </div>
      </div>

      <div class="stat-card">
        <h3>Repository Settings</h3>
        <div class="form-group">
          <label for="ghToken">GitHub Personal Access Token</label>
          <input type="password" id="ghToken" class="form-input"
            placeholder="ghp_xxxxxxxx..." value="${esc(token)}">
          <div class="form-hint">
            Create a token at github.com/settings/tokens.
            Give it repo (or contents: write) scope.
          </div>
        </div>
        <div class="form-group">
          <label for="ghOwner">Repository Owner</label>
          <input type="text" id="ghOwner" class="form-input"
            value="${esc(owner)}">
        </div>
        <div class="form-group">
          <label for="ghRepo">Repository Name</label>
          <input type="text" id="ghRepo" class="form-input"
            value="${esc(repo)}">
        </div>
        <div class="form-group">
          <label for="ghPath">Upload Folder Path</label>
          <input type="text" id="ghPath" class="form-input"
            placeholder="accent-recordings" value="${esc(path)}">
          <div class="form-hint">
            Recordings will be uploaded to this folder inside the repo.
            Files are committed directly to the main branch.
          </div>
        </div>
        <button class="nav-btn primary" id="ghSaveBtn" style="width:100%;margin-top:8px">
          ${ICONS.check || ''} Save Settings
        </button>
      </div>

      <div class="stat-card">
        <h3>How It Works</h3>
        <ol class="gh-steps">
          <li>Record a word — the app saves an MP3 on your device.</li>
          <li>The app automatically uploads the MP3 to your GitHub repo.</li>
          <li>Files appear in the folder path you set above, on the main branch.</li>
          <li>You can download them from the repo anytime.</li>
        </ol>
      </div>
    </div>
  `;

  attachNavHandlers();

  const saveBtn = document.getElementById('ghSaveBtn');
  if (saveBtn) {
    saveBtn.addEventListener('click', () => {
      const newSettings = {
        token: document.getElementById('ghToken').value.trim(),
        owner: document.getElementById('ghOwner').value.trim() || 'lifeemotorola',
        repo: document.getElementById('ghRepo').value.trim() || 'APK-Maker',
        path: document.getElementById('ghPath').value.trim() || 'accent-recordings',
      };
      if (window.AndroidBridge && window.AndroidBridge.saveGitHubSettings) {
        window.AndroidBridge.saveGitHubSettings(JSON.stringify(newSettings));
      }
      toast('GitHub settings saved', 'success');
      renderGitHub();
    });
  }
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
