const { app, BrowserWindow, ipcMain, systemPreferences, globalShortcut, shell, utilityProcess } = require('electron');
const fs = require('fs');
const path = require('path');
const typer = require('./typer');

const isWindows = process.platform === 'win32';

// Project root (holds package.json, resources/ and, in development, models/)
const ROOT = path.join(__dirname, '..', '..');

// Global hotkey so dictation can start/stop without leaving Word/Notepad.
// (Ctrl+Shift+Space is avoided: it's Word's non-breaking space.)
const HOTKEY = process.platform === 'darwin' ? 'Command+Shift+Space' : 'Control+Alt+Space';
const HOTKEY_LABEL = process.platform === 'darwin' ? '⌘⇧Space' : 'Ctrl+Alt+Space';

// Models ship as extraResources in the installer; in development they live in ./models
const MODELS_DIR = path.join(app.isPackaged ? process.resourcesPath : ROOT, 'models');

// The speech engine runs from outside app.asar (src/speech is unpacked at build time)
const WORKER_PATH = path
  .join(ROOT, 'src', 'speech', 'recognizer-worker.js')
  .replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);

const WORD_LISTS = ['corrections.json'];

let mainWindow;
let recognizer = null;
let recognizerReady = false;
let isUserDictating = false;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 320,
    height: 330,
    resizable: false,
    alwaysOnTop: true,
    // On Windows the window never takes focus, so clicking Start/Stop leaves
    // the cursor in the user's document
    focusable: !isWindows,
    title: "Liberian Live Dictation",
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  // focusable:false implies skipTaskbar on Windows; keep the taskbar button
  if (isWindows) mainWindow.setSkipTaskbar(false);

  mainWindow.loadFile(path.join(ROOT, 'src', 'renderer', 'index.html'));
}

function sendToWindow(channel, data) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, data);
  }
}

// Copy the default word list to the user's data folder once, so they can be
// edited without reinstalling (and survive app updates).
function userWordListPath(name) {
  const userPath = path.join(app.getPath('userData'), name);
  if (!fs.existsSync(userPath)) {
    fs.copyFileSync(path.join(ROOT, 'resources', name), userPath);
  }
  return userPath;
}

let lastAsrStatus = { status: 'loading' };
function setAsrStatus(status) {
  lastAsrStatus = status;
  sendToWindow('asr-status', status);
}

// Required model files, checked up front: a missing or truncated model makes
// the native engine abort instead of reporting an error
const REQUIRED_MODEL_FILES = [
  'asr/encoder.int8.onnx', 'asr/decoder.int8.onnx', 'asr/joiner.int8.onnx', 'asr/tokens.txt',
  'punct/model.int8.onnx', 'punct/bpe.vocab'
];

const MAX_ENGINE_RESTARTS = 2;
let engineRestarts = 0;

function startRecognizer() {
  recognizerReady = false;
  setAsrStatus({ status: 'loading' });

  const missing = REQUIRED_MODEL_FILES.filter((f) => !fs.existsSync(path.join(MODELS_DIR, f)));
  if (missing.length > 0) {
    console.error(`❌ Missing model files in ${MODELS_DIR}: ${missing.join(', ')}. Run "npm run fetch-models".`);
    setAsrStatus({ status: 'error', error: 'Speech model files are missing. Please reinstall.' });
    return;
  }

  const engine = utilityProcess.fork(WORKER_PATH, [], { serviceName: 'Speech Engine', stdio: 'pipe' });
  recognizer = engine;
  engine.stdout.on('data', (d) => process.stdout.write(`[engine] ${d}`));
  engine.stderr.on('data', (d) => process.stderr.write(`[engine] ${d}`));

  engine.postMessage({
    type: 'init',
    config: {
      asrModelDir: path.join(MODELS_DIR, 'asr'),
      punctModelDir: path.join(MODELS_DIR, 'punct'),
      correctionsPath: userWordListPath('corrections.json')
    }
  });

  engine.on('message', (msg) => {
    if (engine !== recognizer) return;
    switch (msg.type) {
      case 'ready':
        console.log(`🟢 Speech model loaded (${msg.corrections} corrections).`);
        recognizerReady = true;
        engineRestarts = 0;
        setAsrStatus({ status: 'ready', corrections: msg.corrections });
        break;
      case 'items':
        outputItems(msg.items);
        break;
      case 'error':
        console.error('❌ Speech engine error:', msg.error);
        setAsrStatus({ status: 'error', error: msg.error });
        break;
    }
  });

  engine.on('exit', (code) => {
    if (engine !== recognizer) return;
    recognizer = null;
    recognizerReady = false;
    isUserDictating = false;
    sendToWindow('dictation-stopped');
    console.error(`❌ Speech engine exited (code ${code})`);
    if (engineRestarts < MAX_ENGINE_RESTARTS) {
      engineRestarts++;
      startRecognizer();
    } else {
      setAsrStatus({ status: 'error', error: 'Speech engine keeps crashing. Try reinstalling the app.' });
    }
  });
}

function stopRecognizer() {
  if (!recognizer) return;
  const engine = recognizer;
  recognizer = null;
  recognizerReady = false;
  engine.kill();
}

app.whenReady().then(() => {
  // Start the typing helper and load the speech model now, so their one-time
  // startup cost is paid before the user dictates
  typer.init(app.getPath('userData'));
  startRecognizer();
  createWindow();

  const registered = globalShortcut.register(HOTKEY, () => sendToWindow('toggle-dictation'));
  if (!registered) console.error(`❌ Could not register hotkey ${HOTKEY} (used by another app?)`);
});

app.on('window-all-closed', () => app.quit());

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  stopRecognizer();
  typer.shutdown();
});

ipcMain.handle('check-accessibility', async () => {
  if (process.platform === 'darwin') {
    return systemPreferences.isTrustedAccessibilityClient(true);
  }
  return true;
});

ipcMain.handle('get-hotkey', () => ({
  label: HOTKEY_LABEL,
  registered: globalShortcut.isRegistered(HOTKEY)
}));

ipcMain.handle('get-asr-status', () => lastAsrStatus);

ipcMain.on('open-word-lists', () => {
  WORD_LISTS.forEach(userWordListPath);
  shell.openPath(app.getPath('userData'));
});

ipcMain.on('reload-word-lists', () => {
  if (isUserDictating) return;
  stopRecognizer();
  startRecognizer();
});

// Types words the moment the engine commits them; the window only shows commands
function outputItems(items) {
  typer.enqueue(items);
  for (const item of items) {
    if (item.type === 'key') sendToWindow('command', item.label);
  }
}

ipcMain.on('start-stream', (event, sampleRate) => {
  if (!recognizer || !recognizerReady) {
    setAsrStatus(lastAsrStatus);
    return;
  }
  console.log("🚀 Dictation started.");
  isUserDictating = true;
  typer.resetSession();
  recognizer.postMessage({ type: 'start', sampleRate });
});

ipcMain.on('audio-chunk', (event, samples) => {
  if (isUserDictating && recognizer) {
    recognizer.postMessage({ type: 'audio', samples });
  }
});

ipcMain.on('stop-stream', () => {
  if (!isUserDictating) return;
  isUserDictating = false;
  // The worker types the last words it heard before stopping
  if (recognizer) recognizer.postMessage({ type: 'stop' });
  console.log("⏹️ Dictation stopped.");
});
