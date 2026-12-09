// Downloads the free offline speech models into ./models (run once before
// `npm start` or building; the installer bundles them, users never download).
//
//   node scripts/fetch-models.js
//
// Every file is checked against a SHA-256 hash, because a damaged model makes
// the speech engine crash. Interrupted downloads resume where they stopped,
// which matters on slow connections.

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { pipeline } = require('stream/promises');
const { Readable } = require('stream');
const { execFileSync } = require('child_process');

const HF = 'https://huggingface.co';
const RELEASES = 'https://github.com/k2-fsa/sherpa-onnx/releases/download';

// NVIDIA NeMo FastConformer streaming (CC-BY-4.0), trained on thousands of hours of varied English
const ASR_REPO = `${HF}/csukuangfj/sherpa-onnx-nemo-streaming-fast-conformer-transducer-en-80ms-int8/resolve/main`;
const ASR_FILES = {
  'encoder.int8.onnx': '8b982c67b45e3b735d3fee49a4fea525b3149b450ba437f4c8a933f4aa6744c0',
  'decoder.int8.onnx': '76eec598da07c204747a859a723b99077ef0bbdc19ef4b3f51eb43275662475d',
  'joiner.int8.onnx': '67f4291dc170fd06b3695a8511f5199fd5965ee3c77cfbd59afc10e145f173f2',
  'tokens.txt': '618dc110fc2213886b52e063ff42329bbdf37a266ca7705184090fa5f39f3131'
};

// Adds punctuation and capital letters to the recognizer's lowercase output.
// Only published as an archive, so it is downloaded whole and unpacked.
const PUNCT_ARCHIVE = `${RELEASES}/punctuation-models/sherpa-onnx-online-punct-en-2024-08-06.tar.bz2`;
const PUNCT_FILES = {
  'model.int8.onnx': '9d611f445fe4a46186080fe161be6059d87d72eb88d3a8cb00c1a06e83a6067e',
  'bpe.vocab': 'e118b7ad88c54db562517df49e1cffd4836d166c34fb190fd311d7f34eb238f5'
};

const MAX_ATTEMPTS = 20;
const modelsDir = path.join(__dirname, '..', 'models');

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function isValid(file, expected) {
  if (!fs.existsSync(file) || fs.statSync(file).size === 0) return false;
  return !expected || sha256(file) === expected;
}

// Downloads to `${dest}.part`, resuming from its current size after a dropped connection
async function download(url, dest) {
  const part = `${dest}.part`;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const have = fs.existsSync(part) ? fs.statSync(part).size : 0;
    try {
      const res = await fetch(url, { headers: have ? { Range: `bytes=${have}-` } : {} });
      if (res.status === 416) break; // already complete
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const resumed = res.status === 206;
      const total = (resumed ? have : 0) + Number(res.headers.get('content-length') || 0);
      let received = resumed ? have : 0;
      let lastLog = 0;
      const body = Readable.fromWeb(res.body);
      body.on('data', (chunk) => {
        received += chunk.length;
        if (Date.now() - lastLog > 3000) {
          lastLog = Date.now();
          const pct = total ? ` / ${(total / 1e6).toFixed(1)} MB (${Math.round((received / total) * 100)}%)` : ' MB';
          console.log(`    ${(received / 1e6).toFixed(1)}${pct}`);
        }
      });
      await pipeline(body, fs.createWriteStream(part, { flags: resumed ? 'a' : 'w' }));
      break;
    } catch (err) {
      if (attempt === MAX_ATTEMPTS) throw new Error(`Download failed after ${attempt} attempts: ${err.message}`);
      console.log(`    Connection dropped (${err.message}), resuming in 3s...`);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
  fs.renameSync(part, dest);
}

async function fetchAsr() {
  const dir = path.join(modelsDir, 'asr');
  // A fine-tuned model installed with scripts/install-model.js is kept as-is
  const info = path.join(dir, 'MODEL_INFO.json');
  if (fs.existsSync(info)) {
    const { name } = JSON.parse(fs.readFileSync(info, 'utf8'));
    console.log(`✓ asr: custom model "${name}" (run install-model.js --restore to go back to the original)`);
    return;
  }
  fs.mkdirSync(dir, { recursive: true });
  for (const [file, hash] of Object.entries(ASR_FILES)) {
    const dest = path.join(dir, file);
    if (isValid(dest, hash)) {
      console.log(`✓ asr/${file}`);
      continue;
    }
    console.log(`⬇ asr/${file}`);
    await download(`${ASR_REPO}/${file}`, dest);
    if (!isValid(dest, hash)) {
      fs.rmSync(dest);
      throw new Error(`asr/${file} is damaged (checksum mismatch). Run the script again.`);
    }
  }
}

async function fetchPunct() {
  const dir = path.join(modelsDir, 'punct');
  if (Object.entries(PUNCT_FILES).every(([f, h]) => isValid(path.join(dir, f), h))) {
    console.log('✓ punct model');
    return;
  }

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'liberian-punct-'));
  try {
    const archive = path.join(work, 'punct.tar.bz2');
    console.log('⬇ punct model');
    await download(PUNCT_ARCHIVE, archive);
    // System tar: built into Windows 10+ and macOS
    execFileSync('tar', ['-xjf', archive, '-C', work]);
    const extracted = fs.readdirSync(work).map((d) => path.join(work, d)).find((d) => fs.statSync(d).isDirectory());

    fs.mkdirSync(dir, { recursive: true });
    for (const [file, hash] of Object.entries(PUNCT_FILES)) {
      const src = path.join(extracted, file);
      if (!isValid(src, hash)) throw new Error(`punct/${file} is damaged (checksum mismatch). Run the script again.`);
      fs.copyFileSync(src, path.join(dir, file));
    }
    console.log('✓ punct model');
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

(async () => {
  await fetchAsr();
  await fetchPunct();
  console.log('All models ready.');
})().catch((err) => {
  console.error('❌', err.message);
  process.exit(1);
});
