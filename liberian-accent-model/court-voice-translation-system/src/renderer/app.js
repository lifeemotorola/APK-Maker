let isRecording = false;
let isStarting = false;
let isModelReady = false;
let audioContext;
let scriptProcessor;
let mediaStreamSource;
let mediaStream;
let animFrameId;
let hotkeyLabel = '';
let flashTimer = null;

const $ = (id) => document.getElementById(id);
const micBtn = $('micBtn');
const micRing = $('micRing');
const micCaption = $('micCaption');
const statusPill = $('statusPill');
const statusLabel = $('statusLabel');
const hotkeyHint = $('hotkeyHint');
const commandFlash = $('commandFlash');
const commandsTab = $('commandsTab');
const listsTab = $('listsTab');
const commandsDrawer = $('commandsDrawer');
const listsDrawer = $('listsDrawer');
const openListsBtn = $('openListsBtn');
const reloadListsBtn = $('reloadListsBtn');
const listsInfo = $('listsInfo');

function setStatus(state, label) {
  statusPill.dataset.state = state;
  statusLabel.textContent = label;
}

function idleCaption() {
  return hotkeyLabel ? 'Click to start, or use the shortcut' : 'Click to start dictating';
}

function showAsrStatus({ status, error, corrections }) {
  isModelReady = status === 'ready';
  micBtn.disabled = !isModelReady;
  reloadListsBtn.disabled = !isModelReady || isRecording;

  if (status === 'loading') {
    setStatus('loading', 'Loading');
    micCaption.textContent = 'Loading speech model…';
  } else if (status === 'ready') {
    listsInfo.textContent = `${corrections} corrections loaded.`;
    if (!isRecording) {
      setStatus('ready', 'Ready');
      micCaption.textContent = idleCaption();
    }
  } else if (status === 'error') {
    setStatus('error', 'Error');
    micCaption.textContent = error;
  }
}

async function initialize() {
  const hotkey = await window.electronAPI.getHotkey();
  if (hotkey.registered) {
    hotkeyLabel = hotkey.label;
    hotkeyHint.innerHTML = `Shortcut <kbd>${hotkey.label}</kbd>`;
  } else {
    hotkeyHint.textContent = `Shortcut ${hotkey.label} is used by another app`;
  }

  const hasAccessibility = await window.electronAPI.checkAccessibility();
  if (!hasAccessibility) {
    setStatus('error', 'Permission');
    micCaption.textContent = 'Allow Accessibility access, then restart';
    return;
  }

  showAsrStatus(await window.electronAPI.getAsrStatus());
}

document.addEventListener('DOMContentLoaded', initialize);

// --- Drawers ---------------------------------------------------------------

function toggleDrawer(tab, drawer, otherTab, otherDrawer) {
  const open = drawer.hidden;
  drawer.hidden = !open;
  tab.setAttribute('aria-expanded', String(open));
  otherDrawer.hidden = true;
  otherTab.setAttribute('aria-expanded', 'false');
}

commandsTab.addEventListener('click', () => toggleDrawer(commandsTab, commandsDrawer, listsTab, listsDrawer));
listsTab.addEventListener('click', () => toggleDrawer(listsTab, listsDrawer, commandsTab, commandsDrawer));
openListsBtn.addEventListener('click', () => window.electronAPI.openWordLists());
reloadListsBtn.addEventListener('click', () => {
  if (!isRecording) window.electronAPI.reloadWordLists();
});

// --- Voice command feedback -------------------------------------------------

// Text goes straight into the user's document; the window only confirms commands
window.electronAPI.onCommand((label) => {
  commandFlash.textContent = `⚡ ${label}`;
  commandFlash.classList.add('show');
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => commandFlash.classList.remove('show'), 1200);
});

// --- Dictation -------------------------------------------------------------

// The speech engine crashed and is restarting: release the mic
window.electronAPI.onDictationStopped(() => stopDictation());

window.electronAPI.onAsrStatus(showAsrStatus);

window.electronAPI.onToggleDictation(() => {
  if (isRecording) stopDictation();
  else startDictation();
});

micBtn.addEventListener('click', () => {
  if (isRecording) stopDictation();
  else startDictation();
});

async function startDictation() {
  if (isRecording || isStarting || !isModelReady) return;

  isStarting = true;
  micCaption.textContent = 'Opening microphone…';
  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        sampleRate: 16000,
        echoCancellation: true,
        noiseSuppression: true
      }
    });

    // The speech model expects 16 kHz mono audio
    audioContext = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 16000 });
    mediaStreamSource = audioContext.createMediaStreamSource(mediaStream);

    const analyser = audioContext.createAnalyser();
    analyser.fftSize = 512;
    mediaStreamSource.connect(analyser);
    const samples = new Float32Array(analyser.fftSize);

    // The ring around the mic button grows with the speaker's voice
    let level = 0;
    function updateMicMeter() {
      if (!isRecording) return;
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
      const rms = Math.sqrt(sum / samples.length);
      level = Math.max(Math.min(1, rms * 8), level * 0.85); // fast attack, slow release
      micRing.style.transform = `scale(${1 + level * 0.35})`;
      animFrameId = requestAnimationFrame(updateMicMeter);
    }

    window.electronAPI.startStream(audioContext.sampleRate);

    // 2048 samples = 128ms at 16kHz: small chunks keep words appearing quickly
    scriptProcessor = audioContext.createScriptProcessor(2048, 1, 1);
    scriptProcessor.onaudioprocess = (event) => {
      if (!isRecording) return;
      // Copy: the browser reuses this buffer for the next chunk
      window.electronAPI.sendAudioChunk(event.inputBuffer.getChannelData(0).slice());
    };

    mediaStreamSource.connect(scriptProcessor);
    scriptProcessor.connect(audioContext.destination);

    isRecording = true;
    document.body.classList.add('listening');
    micBtn.setAttribute('aria-label', 'Stop dictating');
    reloadListsBtn.disabled = true;
    setStatus('listening', 'Listening');
    micCaption.textContent = 'Listening… speak now';

    updateMicMeter();
  } catch (err) {
    console.error('Microphone Error:', err);
    window.electronAPI.stopStream();
    setStatus('error', 'Mic error');
    micCaption.textContent = err.name === 'NotAllowedError' ? 'Microphone access is blocked' : 'No microphone found';
  } finally {
    isStarting = false;
  }
}

function stopDictation() {
  if (!isRecording) return;
  isRecording = false;

  if (animFrameId) cancelAnimationFrame(animFrameId);
  micRing.style.transform = '';

  if (scriptProcessor) {
    scriptProcessor.disconnect();
    scriptProcessor = null;
  }

  if (mediaStreamSource) {
    mediaStreamSource.disconnect();
    mediaStreamSource = null;
  }

  // Release the mic so the OS "in use" indicator turns off
  if (mediaStream) {
    mediaStream.getTracks().forEach((track) => track.stop());
    mediaStream = null;
  }

  if (audioContext) {
    audioContext.close();
    audioContext = null;
  }

  window.electronAPI.stopStream();

  document.body.classList.remove('listening');
  micBtn.setAttribute('aria-label', 'Start dictating');
  reloadListsBtn.disabled = !isModelReady;
  setStatus('ready', 'Ready');
  micCaption.textContent = idleCaption();
}
