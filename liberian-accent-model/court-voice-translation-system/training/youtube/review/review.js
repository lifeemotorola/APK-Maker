// Review page: correct Whisper's transcripts (test set) or spot-check them
// (training set) by listening to each clip. Works from file:// with a folder
// picker; progress is kept in this browser until exported.

const SPOT_CHECK_SIZE = 200;
const $ = (id) => document.getElementById(id);

// Same rules as training/scripts/text_normalize.py (keep in sync)
const SPELLINGS = { pekin: 'pikin', pickin: 'pikin' };
const UNSPOKEN = /[0-9$%&@#+=*/\\<>^~_|]/g;
function normalize(text) {
  let t = text.toLowerCase().replace(/[‘’]/g, "'").replace(/[-–—]/g, ' ');
  t = t.replace(/[^a-z' ]/g, ' ').replace(/(^|\s)'+|'+(?=\s|$)/g, ' ');
  return t.split(/\s+/).filter(Boolean).map((w) => SPELLINGS[w] || w).join(' ');
}

let files = new Map();   // relative path inside dataset -> File
let datasetName = '';
let manifestName = 'test';
let items = [];
let decisions = {};      // clip id -> { text, drop }
let index = 0;
let audioUrl = null;

const storageKey = () => `review:${datasetName}:${manifestName}`;
const saveProgress = () => {
  try { localStorage.setItem(storageKey(), JSON.stringify(decisions)); } catch (e) {}
};
const loadProgress = () => {
  try { return JSON.parse(localStorage.getItem(storageKey())) || {}; } catch (e) { return {}; }
};

// Seeded shuffle so the training spot-check sample is the same each time
function sample(list, n, seedText) {
  let seed = [...seedText].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 11);
  const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const copy = list.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, n);
}

async function loadManifest() {
  const file = files.get(`manifests/${manifestName}.jsonl`);
  if (!file) {
    $('loadNote').textContent = `manifests/${manifestName}.jsonl not found in this folder. Did you choose the dataset folder?`;
    return;
  }
  const lines = (await file.text()).split('\n').filter((l) => l.trim());
  items = lines.map((l) => JSON.parse(l));
  if (manifestName === 'train') {
    // The review pack only carries a sample of training audio: use the clips that are present
    items = sample(items.filter((it) => files.has(it.audio_filepath)), SPOT_CHECK_SIZE, datasetName);
    if (!items.length) {
      $('loadNote').textContent = 'No training audio in this folder. The test-set review already measures training data quality.';
      return;
    }
  }
  decisions = loadProgress();
  index = items.findIndex((it) => !decisions[it.id]);
  if (index < 0) index = items.length;
  $('loadNote').textContent = `Loaded ${items.length} clips from ${manifestName}.jsonl.`;
  $('reviewCard').classList.remove('hidden');
  $('exportCard').classList.remove('hidden');
  show();
}

function show() {
  updateStats();
  if (index >= items.length) {
    $('clipMeta').textContent = 'All clips reviewed';
    $('clipIndex').textContent = '';
    $('whisperText').textContent = '-';
    $('textInput').value = '';
    $('player').removeAttribute('src');
    return;
  }
  const it = items[index];
  const d = decisions[it.id];
  $('clipMeta').textContent = `${it.video} · ${it.duration.toFixed(1)}s · confidence ${(it.mean_prob * 100).toFixed(0)}%`;
  $('clipIndex').textContent = `${index + 1} of ${items.length}`;
  $('whisperText').textContent = it.whisper_text || it.text;
  $('textInput').value = d && !d.drop ? d.text : it.text;
  checkText();

  const audioFile = files.get(it.audio_filepath);
  if (audioUrl) URL.revokeObjectURL(audioUrl);
  audioUrl = audioFile ? URL.createObjectURL(audioFile) : null;
  if (audioUrl) {
    $('player').src = audioUrl;
    $('player').play().catch(() => {});
  } else {
    $('textWarning').textContent = `Audio file missing: ${it.audio_filepath}`;
  }
  $('textInput').focus();
}

function checkText() {
  const raw = $('textInput').value;
  const bad = [...new Set(raw.match(UNSPOKEN) || [])];
  $('textWarning').textContent = bad.length ? `Write ${bad.join(' ')} as words, the way it was said.` : '';
  $('okBtn').disabled = bad.length > 0 || !normalize(raw);
}

function decide(drop) {
  if (index >= items.length) return;
  const it = items[index];
  decisions[it.id] = drop ? { drop: true } : { text: normalize($('textInput').value) };
  saveProgress();
  index++;
  show();
}

function updateStats() {
  const reviewed = items.filter((it) => decisions[it.id]);
  const dropped = reviewed.filter((it) => decisions[it.id].drop).length;
  const changed = reviewed.filter((it) => !decisions[it.id].drop && decisions[it.id].text !== it.text).length;
  $('stats').textContent = items.length ? `${reviewed.length}/${items.length} reviewed · ${changed} corrected · ${dropped} dropped` : 'No dataset loaded';

  const kept = reviewed.length - dropped;
  $('exportHint').textContent = manifestName === 'train'
    ? 'Spot-check results show how often Whisper is wrong on your training data.'
    : `Exports the ${kept} reviewed clips (dropped and unreviewed clips are left out). Save it as manifests/${manifestName}.reviewed.jsonl.`;

  // Word error estimate: how much Whisper's text differed from the corrected text
  let words = 0;
  let errors = 0;
  for (const it of reviewed) {
    const d = decisions[it.id];
    if (d.drop) continue;
    const ref = d.text.split(' ');
    words += ref.length;
    errors += editDistance(it.text.split(' '), ref);
  }
  $('accuracyNote').textContent = words
    ? `Whisper's word error rate on reviewed clips: ${((100 * errors) / words).toFixed(1)}% (${errors} errors in ${words} words). Under ~5% is good training data.`
    : '';
}

function editDistance(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

function exportReviewed() {
  const lines = [];
  for (const it of items) {
    const d = decisions[it.id];
    if (!d || d.drop) continue;
    lines.push(JSON.stringify({ ...it, text: d.text, whisper_text_normalized: it.text, reviewed: true }));
  }
  const blob = new Blob([lines.join('\n') + '\n'], { type: 'application/jsonl' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${manifestName}.reviewed.jsonl`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

$('folderInput').addEventListener('change', (e) => {
  files = new Map();
  for (const f of e.target.files) {
    // webkitRelativePath = "<chosen folder>/manifests/test.jsonl"
    const parts = f.webkitRelativePath.split('/');
    datasetName = parts[0];
    files.set(parts.slice(1).join('/'), f);
  }
  loadManifest();
});
$('manifestSelect').addEventListener('change', (e) => {
  manifestName = e.target.value;
  if (files.size) loadManifest();
});
$('textInput').addEventListener('input', checkText);
$('okBtn').addEventListener('click', () => decide(false));
$('dropBtn').addEventListener('click', () => decide(true));
$('prevBtn').addEventListener('click', () => {
  if (index > 0) { index--; show(); }
});
$('replayBtn').addEventListener('click', () => {
  $('player').currentTime = 0;
  $('player').play();
});
$('exportBtn').addEventListener('click', exportReviewed);

document.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || $('reviewCard').classList.contains('hidden')) return;
  if (e.key === 'Enter' && !$('okBtn').disabled) { e.preventDefault(); decide(false); }
  else if (e.key.toLowerCase() === 'd') { e.preventDefault(); decide(true); }
  else if (e.code === 'Space') { e.preventDefault(); $('replayBtn').click(); }
});
