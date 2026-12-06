// Installs a fine-tuned speech model into the app (models/asr), keeping the
// original so you can switch back.
//
//   node scripts/install-model.js path/to/liberian-asr-model     # folder from the training notebook
//   node scripts/install-model.js --restore                      # back to the original NVIDIA model
//
// The folder must contain encoder.int8.onnx, decoder.int8.onnx, joiner.int8.onnx
// and tokens.txt. tokens.txt must match the original exactly: fine-tuning keeps
// the vocabulary, and a different one would make the app type gibberish.

const fs = require('fs');
const path = require('path');

const FILES = ['encoder.int8.onnx', 'decoder.int8.onnx', 'joiner.int8.onnx', 'tokens.txt'];
const root = path.join(__dirname, '..');
const asrDir = path.join(root, 'models', 'asr');
// Outside models/ so the backup is not bundled into the installer
const backupDir = path.join(root, 'models-original', 'asr');

function copyFiles(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const f of FILES) fs.copyFileSync(path.join(from, f), path.join(to, f));
}

function restore() {
  if (!fs.existsSync(backupDir)) {
    console.log('No backup found. Run "npm run fetch-models" after deleting models/asr to get the original.');
    process.exit(1);
  }
  copyFiles(backupDir, asrDir);
  fs.rmSync(path.join(asrDir, 'MODEL_INFO.json'), { force: true });
  console.log('✓ Original model restored.');
}

function install(source) {
  const src = path.resolve(source);
  const missing = FILES.filter((f) => !fs.existsSync(path.join(src, f)));
  if (missing.length) {
    console.error(`❌ ${src} is missing: ${missing.join(', ')}`);
    process.exit(1);
  }
  const currentTokens = path.join(asrDir, 'tokens.txt');
  if (fs.existsSync(currentTokens) && fs.readFileSync(currentTokens, 'utf8') !== fs.readFileSync(path.join(src, 'tokens.txt'), 'utf8')) {
    console.error('❌ tokens.txt differs from the current model. The fine-tuned model must keep the original vocabulary.');
    process.exit(1);
  }

  const isCustom = fs.existsSync(path.join(asrDir, 'MODEL_INFO.json'));
  if (!isCustom && fs.existsSync(path.join(asrDir, FILES[0]))) {
    copyFiles(asrDir, backupDir);
    console.log(`  Backed up the original model to ${path.relative(root, backupDir)}/`);
  }

  copyFiles(src, asrDir);
  let info = { name: path.basename(src) };
  const report = path.join(src, 'MODEL_INFO.json');
  if (fs.existsSync(report)) info = { ...info, ...JSON.parse(fs.readFileSync(report, 'utf8')) };
  info.installedAt = new Date().toISOString();
  fs.writeFileSync(path.join(asrDir, 'MODEL_INFO.json'), JSON.stringify(info, null, 2) + '\n');
  console.log(`✓ Installed "${info.name}". Restart the app to use it.`);
}

const arg = process.argv[2];
if (!arg) {
  console.log('Usage: node scripts/install-model.js <model folder> | --restore');
  process.exit(1);
}
if (arg === '--restore') restore();
else install(arg);
