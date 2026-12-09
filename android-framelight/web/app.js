import {
  estimateUsd, formatUsd, formatClock, projectStats, clampSceneSeconds,
  normalizeEndpoint, MAX_SCENE_SECONDS, MIN_SCENE_SECONDS, MAX_SCENES, RATIOS,
} from './core.js';

const $ = (id) => document.getElementById(id);
const CONN_KEY = 'framelight.connection';
const RECENT_KEY = 'framelight.recent';
const POLL_MS = 3000;

const state = {
  connection: null,           // { url, key }
  ratio: '16:9',
  scenes: [{ prompt: '', duration: 5 }],
  currentJobId: null,
  pollTimer: null,
  downloadUrls: null,         // { url, posterUrl, filename }
  recent: loadRecent(),
};

function loadRecent() {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(list) ? list.filter((j) => j && typeof j.id === 'string').slice(0, 8) : [];
  } catch { return []; }
}
function saveRecent(list) {
  state.recent = list.slice(0, 8);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(state.recent)); } catch { /* storage full: recent is optional */ }
}
function upsertRecent(entry) {
  const next = [entry, ...state.recent.filter((j) => j.id !== entry.id)];
  saveRecent(next);
}
function updateRecent(id, patch) {
  saveRecent(state.recent.map((j) => (j.id === id ? { ...j, ...patch } : j)));
}
function slugify(text) {
  const slug = String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
  return slug || 'video';
}
function showScreen(name) {
  for (const el of document.querySelectorAll('.screen')) el.hidden = el.id !== `screen-${name}`;
  window.scrollTo(0, 0);
}
function currentScreen() {
  return document.querySelector('.screen:not([hidden])')?.id?.replace('screen-', '') || null;
}
let toastTimer = null;
function toast(message) {
  const el = $('toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4500);
}
async function api(path, { method = 'GET', body } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const response = await fetch(`${state.connection.url}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${state.connection.key}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    let data = null;
    try { data = await response.json(); } catch { /* non-JSON body */ }
    if (!response.ok) {
      const message = data?.error || `Request failed (HTTP ${response.status}).`;
      const error = new Error(message);
      error.status = response.status;
      throw error;
    }
    return data;
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('The backend did not answer in time. Check your connection and that the Worker URL is correct.');
    if (err instanceof TypeError) throw new Error('Could not reach the backend. Check the Worker URL and your internet connection.');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
function projectFromForm() {
  const title = $('video-title').value.trim();
  return {
    title,
    ratio: state.ratio,
    scenes: state.scenes.map((scene) => ({ prompt: scene.prompt.trim(), duration: scene.duration })),
  };
}
function stopPolling() {
  if (state.pollTimer) { clearInterval(state.pollTimer); state.pollTimer = null; }
}

/* ---------------- studio rendering ---------------- */
function renderScenes() {
  const list = $('scene-list');
  list.replaceChildren();
  const stats = projectStats(state.scenes);
  state.scenes.forEach((scene, index) => {
    const item = document.createElement('li');
    item.className = 'scene-card';

    const head = document.createElement('div');
    head.className = 'scene-card-head';
    const indexBadge = document.createElement('span');
    indexBadge.className = 'scene-index';
    const badgeNumber = document.createElement('b');
    badgeNumber.textContent = String(index + 1);
    indexBadge.append(badgeNumber, document.createTextNode(`Scene ${index + 1}`));
    const tools = document.createElement('div');
    tools.className = 'scene-tools';
    const makeTool = (label, icon, onClick, disabled) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'scene-tool';
      button.disabled = disabled;
      button.setAttribute('aria-label', label);
      button.innerHTML = `<svg><use href="#${icon}"/></svg>`;
      button.addEventListener('click', onClick);
      return button;
    };
    tools.append(
      makeTool(`Move scene ${index + 1} up`, 'i-up', () => moveScene(index, -1), index === 0),
      makeTool(`Move scene ${index + 1} down`, 'i-down', () => moveScene(index, 1), index === state.scenes.length - 1),
      makeTool(`Remove scene ${index + 1}`, 'i-trash', () => removeScene(index), state.scenes.length === 1),
    );
    head.append(indexBadge, tools);

    const prompt = document.createElement('textarea');
    prompt.className = 'scene-prompt';
    prompt.maxLength = 3000;
    prompt.rows = 3;
    prompt.placeholder = 'Describe exactly what happens in this scene…';
    prompt.value = scene.prompt;
    prompt.setAttribute('aria-label', `Scene ${index + 1} prompt`);
    prompt.addEventListener('input', () => { state.scenes[index].prompt = prompt.value; updateSummary(); charCount.textContent = `${prompt.value.length} / 3000`; });

    const foot = document.createElement('div');
    foot.className = 'scene-foot';
    const charCount = document.createElement('span');
    charCount.className = 'char-count';
    charCount.textContent = `${scene.prompt.length} / 3000`;
    const stepper = document.createElement('div');
    stepper.className = 'stepper';
    stepper.setAttribute('role', 'group');
    stepper.setAttribute('aria-label', `Scene ${index + 1} duration`);
    const minus = document.createElement('button');
    minus.type = 'button';
    minus.textContent = '−';
    minus.setAttribute('aria-label', 'One second less');
    minus.disabled = scene.duration <= MIN_SCENE_SECONDS;
    minus.addEventListener('click', () => setDuration(index, scene.duration - 1));
    const durationOut = document.createElement('output');
    durationOut.textContent = `${scene.duration}s`;
    durationOut.setAttribute('aria-live', 'polite');
    const plus = document.createElement('button');
    plus.type = 'button';
    plus.textContent = '+';
    plus.setAttribute('aria-label', 'One second more');
    plus.disabled = scene.duration >= MAX_SCENE_SECONDS;
    plus.addEventListener('click', () => setDuration(index, scene.duration + 1));
    stepper.append(minus, durationOut, plus);
    foot.append(charCount, stepper);

    item.append(head, prompt, foot);
    const sceneError = stats.errors.get(index);
    if (sceneError) {
      const err = document.createElement('p');
      err.className = 'scene-error';
      err.textContent = sceneError;
      item.append(err);
    }
    list.append(item);
  });
  updateSummary();
}
function updateSummary() {
  const stats = projectStats(state.scenes);
  $('sum-scenes').textContent = String(stats.count);
  $('sum-duration').textContent = formatClock(stats.total);
  $('sum-cost').textContent = formatUsd(stats.estimateUsd);
  $('add-scene').disabled = stats.count >= MAX_SCENES || stats.total >= 600;
  const titleOk = $('video-title').value.trim().length > 0;
  $('generate-button').disabled = !stats.valid || !titleOk;
  const generalError = stats.errors.get(-1);
  const studioError = $('studio-error');
  if (generalError) { studioError.textContent = generalError; studioError.hidden = false; } else { studioError.hidden = true; }
}
function addScene() {
  const stats = projectStats(state.scenes);
  if (stats.count >= MAX_SCENES || stats.total >= 600) return;
  state.scenes.push({ prompt: '', duration: 5 });
  renderScenes();
}
function removeScene(index) {
  if (state.scenes.length === 1) return;
  state.scenes.splice(index, 1);
  renderScenes();
}
function moveScene(index, delta) {
  const target = index + delta;
  if (target < 0 || target >= state.scenes.length) return;
  const [scene] = state.scenes.splice(index, 1);
  state.scenes.splice(target, 0, scene);
  renderScenes();
}
function setDuration(index, value) {
  state.scenes[index].duration = clampSceneSeconds(value);
  renderScenes();
}

/* ---------------- recent jobs ---------------- */
function renderRecent() {
  const panel = $('recent-panel');
  const list = $('recent-list');
  list.replaceChildren();
  if (state.recent.length === 0) { panel.hidden = true; return; }
  panel.hidden = false;
  for (const job of state.recent) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'recent-item';
    const icon = document.createElement('svg');
    icon.innerHTML = '<use href="#i-film"/>';
    const main = document.createElement('span');
    main.className = 'recent-main';
    const title = document.createElement('span');
    title.className = 'recent-title';
    title.textContent = job.title || 'Untitled video';
    const sub = document.createElement('span');
    sub.className = 'recent-sub';
    sub.textContent = `${job.status || 'queued'} · ${formatClock(job.duration || 0)} · ${formatUsd(job.estimateUsd || 0)}`;
    main.append(title, sub);
    const chevron = document.createElement('svg');
    chevron.className = 'recent-chevron';
    chevron.innerHTML = '<use href="#i-arrow-right"/>';
    button.append(icon, main, chevron);
    button.addEventListener('click', () => openJob(job.id));
    list.append(button);
  }
}

/* ---------------- job screen ---------------- */
const STATUS_NOTES = {
  queued: 'Waiting for the backend…',
  generating: 'Generating scene clips with the video model…',
  assembling: 'Joining your scenes into one MP4…',
  complete: 'Your video is ready.',
  failed: 'Generation failed.',
};
function isTerminal(status) { return status === 'complete' || status === 'failed'; }
function renderJob(job) {
  $('job-kicker').textContent = `Job ${job.id.slice(0, 8)}`;
  $('job-title').textContent = job.title || 'Untitled video';
  $('job-meta-ratio').textContent = job.ratio;
  $('job-meta-duration').textContent = formatClock(job.duration);
  $('job-meta-resolution').textContent = job.resolution || '720p';
  $('job-meta-cost').textContent = formatUsd(job.estimateUsd || 0);
  const pill = $('job-status');
  pill.textContent = job.status.charAt(0).toUpperCase() + job.status.slice(1);
  pill.dataset.status = job.status;
  $('job-status-note').textContent = STATUS_NOTES[job.status] || job.status;
  const scenes = job.scenes || [];
  const done = scenes.filter((scene) => scene.status === 'done').length;
  const percent = scenes.length ? Math.round((done / scenes.length) * 100) : 0;
  $('job-progress').value = job.status === 'complete' ? 100 : percent;
  $('job-progress-caption').textContent = job.status === 'assembling'
    ? `All ${scenes.length} scenes generated — assembling MP4…`
    : `${done} of ${scenes.length} scenes`;
  const list = $('scene-status-list');
  list.replaceChildren();
  scenes.forEach((scene) => {
    const item = document.createElement('li');
    item.className = 'scene-status-item';
    item.dataset.status = scene.status;
    const dot = document.createElement('span');
    dot.className = 'scene-status-dot';
    const label = document.createElement('b');
    label.textContent = `Scene ${scene.index}`;
    const detail = document.createElement('span');
    detail.textContent = scene.status === 'done' ? `${scene.duration}s clip ready` : scene.status === 'generating' ? 'Generating…' : scene.status === 'failed' ? 'Failed' : 'Pending';
    item.append(dot, label, detail);
    list.append(item);
  });
  $('result-block').hidden = job.status !== 'complete';
  $('failure-block').hidden = job.status !== 'failed';
  if (job.status === 'failed') $('failure-message').textContent = job.error || 'The backend reported a failure.';
}
function safeMediaUrl(url) {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname;
    const loopback = host === '127.0.0.1' || host === 'localhost';
    return parsed.protocol === 'https:' || (parsed.protocol === 'http:' && loopback);
  } catch { return false; }
}
async function fetchDownload(job) {
  const data = await api(`/api/projects/${job.id}/download`, { method: 'POST' });
  const videoUrl = data?.url;
  if (!safeMediaUrl(videoUrl)) throw new Error('The backend returned an unusable download link.');
  $('result-video').src = videoUrl;
  $('result-video').hidden = false;
  const poster = $('result-poster');
  if (data.posterUrl && safeMediaUrl(data.posterUrl)) { poster.src = data.posterUrl; poster.hidden = false; } else { poster.hidden = true; }
  state.downloadUrls = { url: videoUrl, filename: `Framelight-${slugify(job.title)}-${job.id.slice(0, 8)}.mp4` };
  $('result-video').setAttribute('poster', data.posterUrl && safeMediaUrl(data.posterUrl) ? data.posterUrl : '');
}
async function refreshJob(id, { announce = false } = {}) {
  try {
    const job = await api(`/api/projects/${id}`);
    renderJob(job);
    updateRecent(id, { status: job.status, title: job.title, duration: job.duration, estimateUsd: job.estimateUsd });
    if (job.status === 'complete') {
      stopPolling();
      if (!state.downloadUrls || state.currentJobId === id) {
        try { await fetchDownload(job); } catch (err) { toast(err.message); }
      }
      if (announce) toast('Your video is ready.');
    } else if (job.status === 'failed') {
      stopPolling();
    }
    return job;
  } catch (err) {
    stopPolling();
    $('failure-block').hidden = false;
    $('result-block').hidden = true;
    $('failure-message').textContent = err.message;
    $('job-status').textContent = 'Error';
    $('job-status').dataset.status = 'failed';
    $('job-status-note').textContent = 'Could not reach the backend.';
    return null;
  }
}
async function openJob(id) {
  stopPolling();
  state.currentJobId = id;
  state.downloadUrls = null;
  $('result-video').hidden = true;
  $('result-video').removeAttribute('src');
  $('result-poster').hidden = true;
  $('result-block').hidden = true;
  $('failure-block').hidden = true;
  $('scene-status-list').replaceChildren();
  showScreen('job');
  const job = await refreshJob(id);
  if (job && !isTerminal(job.status)) {
    state.pollTimer = setInterval(() => refreshJob(id), POLL_MS);
  }
}

/* ---------------- setup & settings ---------------- */
async function testAndSaveConnection(urlInput, keyInput, errorEl, onOk) {
  const normalized = normalizeEndpoint(urlInput);
  if (!normalized.ok) { errorEl.textContent = normalized.error; errorEl.hidden = false; return; }
  const key = String(keyInput ?? '').trim();
  if (!key) { errorEl.textContent = 'Paste the STUDIO_API_KEY you set on the backend.'; errorEl.hidden = false; return; }
  const candidate = { url: normalized.url, key };
  const previous = state.connection;
  state.connection = candidate;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const response = await fetch(`${candidate.url}/health`, {
      headers: { Authorization: `Bearer ${key}` },
      signal: controller.signal,
    });
    clearTimeout(timer);
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      if (response.status === 401) throw new Error('The backend rejected this API key.');
      throw new Error(data?.error || `Health check failed (HTTP ${response.status}).`);
    }
    if (!data?.configured) {
      const missing = Array.isArray(data?.missing) && data.missing.length ? `Missing: ${data.missing.join(', ')}.` : 'Backend is not fully configured.';
      throw new Error(`Connected, but the backend is not ready. ${missing} Fix the backend, then try again.`);
    }
    try { localStorage.setItem(CONN_KEY, JSON.stringify(candidate)); } catch { /* keep in memory */ }
    errorEl.hidden = true;
    onOk();
  } catch (err) {
    state.connection = previous;
    errorEl.textContent = err.message || 'Could not connect.';
    errorEl.hidden = false;
  }
}

/* ---------------- wire up the UI ---------------- */
function wireSetup() {
  $('setup-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const submit = $('setup-submit');
    submit.disabled = true;
    submit.querySelector('.spinner').hidden = false;
    testAndSaveConnection($('setup-url').value, $('setup-key').value, $('setup-error'), () => {
      submit.disabled = false;
      submit.querySelector('.spinner').hidden = true;
      showScreen('studio');
      renderScenes();
      renderRecent();
      toast('Connected to your studio backend.');
    }).finally(() => {
      submit.disabled = false;
      submit.querySelector('.spinner').hidden = true;
    });
  });
}
function wireRatioCards() {
  for (const button of document.querySelectorAll('.ratio-card')) {
    button.addEventListener('click', () => {
      state.ratio = button.dataset.ratio;
      for (const other of document.querySelectorAll('.ratio-card')) {
        const active = other === button;
        other.classList.toggle('active', active);
        other.setAttribute('aria-pressed', String(active));
      }
    });
  }
}
function wireConfirmDialog() {
  const dialog = $('confirm-dialog');
  const consent = $('confirm-consent');
  const go = $('confirm-go');
  consent.addEventListener('change', () => { go.disabled = !consent.checked; });
  $('confirm-cancel').addEventListener('click', () => dialog.close());
  $('confirm-cancel-x').addEventListener('click', () => dialog.close());
  go.addEventListener('click', async () => {
    const stats = projectStats(state.scenes);
    const project = projectFromForm();
    go.disabled = true;
    go.querySelector('.spinner').hidden = false;
    $('confirm-error').hidden = true;
    try {
      const created = await api('/api/projects', { method: 'POST', body: { project, confirmEstimateUsd: stats.estimateUsd } });
      dialog.close();
      upsertRecent({ id: created.id, title: project.title, ratio: project.ratio, duration: created.duration ?? stats.total, estimateUsd: created.estimateUsd ?? stats.estimateUsd, status: created.status || 'queued', savedAt: Date.now() });
      $('video-title').value = '';
      state.scenes = [{ prompt: '', duration: 5 }];
      renderScenes();
      renderRecent();
      openJob(created.id);
    } catch (err) {
      const el = $('confirm-error');
      el.textContent = err.message;
      el.hidden = false;
      go.disabled = false;
    } finally {
      go.querySelector('.spinner').hidden = true;
      if (!consent.checked) go.disabled = true;
    }
  });
}
function openConfirmDialog() {
  const stats = projectStats(state.scenes);
  $('confirm-scenes').textContent = String(stats.count);
  $('confirm-duration').textContent = formatClock(stats.total);
  $('confirm-ratio').textContent = state.ratio;
  $('confirm-cost').textContent = formatUsd(stats.estimateUsd);
  $('confirm-consent').checked = false;
  $('confirm-go').disabled = true;
  $('confirm-error').hidden = true;
  $('confirm-dialog').showModal();
}
function wireStudio() {
  $('add-scene').addEventListener('click', addScene);
  $('video-title').addEventListener('input', updateSummary);
  $('generate-button').addEventListener('click', () => {
    const title = $('video-title').value.trim();
    if (!title) {
      const el = $('studio-error');
      el.textContent = 'Give the video a title first.';
      el.hidden = false;
      return;
    }
    openConfirmDialog();
  });
}
function wireJobScreen() {
  $('download-button').addEventListener('click', () => {
    if (state.downloadUrls) triggerDownload(state.downloadUrls);
  });
  $('back-to-studio').addEventListener('click', () => { stopPolling(); showScreen('studio'); renderRecent(); });
  $('failure-back').addEventListener('click', () => { stopPolling(); showScreen('studio'); renderRecent(); });
}
function triggerDownload({ url, filename }) {
  const bridge = window.AndroidBridge;
  if (bridge && typeof bridge.download === 'function') {
    bridge.download(url, filename);
    toast('Download started — find it in your Downloads folder.');
    return;
  }
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
}
function wireSettings() {
  const dialog = $('settings-dialog');
  $('settings-button').addEventListener('click', () => {
    $('settings-url').value = state.connection?.url || '';
    $('settings-key').value = state.connection?.key || '';
    $('settings-error').hidden = true;
    dialog.showModal();
  });
  $('settings-save').addEventListener('click', () => {
    testAndSaveConnection($('settings-url').value, $('settings-key').value, $('settings-error'), () => {
      dialog.close();
      toast('Settings saved.');
    });
  });
  $('settings-disconnect').addEventListener('click', () => {
    state.connection = null;
    try { localStorage.removeItem(CONN_KEY); } catch { /* ignore */ }
    dialog.close();
    showScreen('setup');
    toast('Disconnected from the backend.');
  });
}
function wireBack() {
  window.__back = () => {
    if ($('confirm-dialog').open) { $('confirm-dialog').close(); return true; }
    if ($('settings-dialog').open) { $('settings-dialog').close(); return true; }
    if (currentScreen() === 'job') { stopPolling(); showScreen('studio'); renderRecent(); return true; }
    return false;
  };
}
function boot() {
  wireSetup();
  wireRatioCards();
  wireStudio();
  wireJobScreen();
  wireSettings();
  wireConfirmDialog();
  wireBack();
  try { state.connection = JSON.parse(localStorage.getItem(CONN_KEY) || 'null'); } catch { state.connection = null; }
  if (state.connection?.url && state.connection?.key) {
    showScreen('studio');
    renderScenes();
    renderRecent();
  } else {
    showScreen('setup');
  }
}
boot();
