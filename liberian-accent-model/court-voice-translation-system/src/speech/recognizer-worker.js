// Offline speech recognition. The app runs this in a separate Electron
// utilityProcess: decoding never blocks typing/UI, and if the native engine
// aborts (e.g. a corrupt model file) only this process dies, not the app.
// It also runs as a plain Node worker_thread for testing.
//
// Messages in:  { type: 'init', config } | { type: 'start', sampleRate }
//               { type: 'audio', samples: Float32Array } | { type: 'stop' }
// Messages out: { type: 'ready', corrections } | { type: 'error', error }
//               { type: 'items', items, pending }  words/keys to type now + words still being heard

const fs = require('fs');
const path = require('path');
const sherpa = require('sherpa-onnx-node');
const { LiveCommitter } = require('./live-committer');

const port = process.parentPort || require('worker_threads').parentPort;
const send = (msg) => port.postMessage(msg);

let asrModelDir, punctModelDir, correctionsPath;

// One thread: measured ~9x faster than real time on an M1 Pro, and a second
// thread only cut latency ~15% while tripling CPU use. Leaves the rest of a
// low-end CPU for Word and the UI.
const NUM_THREADS = 1;

// Silence at the end of a stream so the model emits the last word on Stop
const TAIL_PADDING_SECONDS = 0.6;

// If the words stop changing for this long, the speaker paused: type the last
// word too instead of waiting for the next one
const PAUSE_COMMIT_SECONDS = 0.4;

let recognizer = null;
let punctuation = null;
let committer = null;
let stream = null;
let sampleRate = 16000;
let lastText = '';
let samplesSinceChange = 0;
let pauseCommitted = false;
let lastSentPending = '';

const modelFile = (dir, name) => {
  const int8 = path.join(dir, `${name}.int8.onnx`);
  return fs.existsSync(int8) ? int8 : path.join(dir, `${name}.onnx`);
};

function createRecognizer() {
  return new sherpa.OnlineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      transducer: {
        encoder: modelFile(asrModelDir, 'encoder'),
        decoder: modelFile(asrModelDir, 'decoder'),
        joiner: modelFile(asrModelDir, 'joiner')
      },
      tokens: path.join(asrModelDir, 'tokens.txt'),
      numThreads: NUM_THREADS,
      provider: 'cpu',
      debug: 0
    },
    // NeMo transducers only support greedy search in sherpa-onnx (so no hotwords);
    // Liberian words are handled by the corrections list instead
    decodingMethod: 'greedy_search',
    enableEndpoint: 1,
    // A phrase is "done" after this much silence; lower = snappier typing
    rule1MinTrailingSilence: 2.4,
    rule2MinTrailingSilence: 0.8,
    rule3MinUtteranceLength: 20
  });
}

function init() {
  recognizer = createRecognizer();

  try {
    punctuation = new sherpa.OnlinePunctuation({
      model: {
        cnnBilstm: modelFile(punctModelDir, 'model'),
        bpeVocab: path.join(punctModelDir, 'bpe.vocab'),
        numThreads: 1,
        provider: 'cpu',
        debug: 0
      }
    });
  } catch (err) {
    console.error('Punctuation model disabled:', err.message);
  }

  let corrections = {};
  try {
    corrections = JSON.parse(fs.readFileSync(correctionsPath, 'utf8'));
  } catch (err) {
    console.error('Corrections disabled:', err.message);
  }
  committer = new LiveCommitter({
    corrections,
    punctuate: punctuation ? (text) => punctuation.addPunct(text) : null
  });

  send({ type: 'ready', corrections: committer.corrections });
}

function emit(items) {
  if (items.length || committer.pending() !== lastSentPending) {
    lastSentPending = committer.pending();
    send({ type: 'items', items, pending: lastSentPending });
  }
}
function decodeAvailable(newSamples) {
  while (recognizer.isReady(stream)) recognizer.decode(stream);
  const text = recognizer.getResult(stream).text.trim();

  if (recognizer.isEndpoint(stream)) {
    emit(committer.update(text, { final: true }));
    recognizer.reset(stream);
    lastText = '';
    return;
  }

  if (text !== lastText) {
    lastText = text;
    samplesSinceChange = 0;
    pauseCommitted = false;
    emit(committer.update(text));
    return;
  }

  samplesSinceChange += newSamples;
  if (!pauseCommitted && text && samplesSinceChange >= sampleRate * PAUSE_COMMIT_SECONDS) {
    pauseCommitted = true;
    emit(committer.update(text, { includeLast: true }));
  }
}

function startStream(rate) {
  sampleRate = rate || 16000;
  stream = recognizer.createStream();
  committer.reset();
  lastText = '';
  lastSentPending = '';
  samplesSinceChange = 0;
  pauseCommitted = false;
}

function stopStream() {
  stream.acceptWaveform({ samples: new Float32Array(Math.round(sampleRate * TAIL_PADDING_SECONDS)), sampleRate });
  stream.inputFinished();
  while (recognizer.isReady(stream)) recognizer.decode(stream);
  emit(committer.update(recognizer.getResult(stream).text.trim(), { final: true }));
  stream = null;
}

function handleMessage(msg) {
  try {
    if (msg.type === 'init') {
      ({ asrModelDir, punctModelDir, correctionsPath } = msg.config);
      init();
    } else if (msg.type === 'start') {
      startStream(msg.sampleRate);
    } else if (msg.type === 'audio' && stream) {
      stream.acceptWaveform({ samples: msg.samples, sampleRate });
      decodeAvailable(msg.samples.length);
    } else if (msg.type === 'stop' && stream) {
      stopStream();
    }
  } catch (err) {
    send({ type: 'error', error: err.message });
  }
}

// utilityProcess wraps messages in an event; worker_threads delivers them directly
port.on('message', (event) => handleMessage(process.parentPort ? event.data : event));
