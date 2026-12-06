const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  checkAccessibility: () => ipcRenderer.invoke('check-accessibility'),
  getHotkey: () => ipcRenderer.invoke('get-hotkey'),
  getAsrStatus: () => ipcRenderer.invoke('get-asr-status'),
  openWordLists: () => ipcRenderer.send('open-word-lists'),
  reloadWordLists: () => ipcRenderer.send('reload-word-lists'),
  startStream: (sampleRate) => ipcRenderer.send('start-stream', sampleRate),
  sendAudioChunk: (samples) => ipcRenderer.send('audio-chunk', samples),
  stopStream: () => ipcRenderer.send('stop-stream'),
  onDictationStopped: (callback) => ipcRenderer.on('dictation-stopped', () => callback()),
  onToggleDictation: (callback) => ipcRenderer.on('toggle-dictation', () => callback()),
  onCommand: (callback) => ipcRenderer.on('command', (event, label) => callback(label)),
  onAsrStatus: (callback) => ipcRenderer.on('asr-status', (event, data) => callback(data))
});
