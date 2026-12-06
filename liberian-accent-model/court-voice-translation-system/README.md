# Court Voice Translation System

**Offline, real-time speech-to-text for Liberian English, typed straight into Word, Notepad or any other app.**

Court Voice Translation System listens to the microphone and types what is said, word by word, into whatever document has the cursor. It runs entirely on the computer, with no internet, no API key and no subscription. It is designed for the low-end Windows laptops common in Liberian offices and courts, and it uses a speech model fine-tuned on Liberian English.

<p>
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS-blue">
  <img alt="Offline" src="https://img.shields.io/badge/runs-100%25%20offline-success">
  <img alt="Engine" src="https://img.shields.io/badge/engine-sherpa--onnx%20%2B%20NVIDIA%20NeMo-76b900">
  <img alt="Languages" src="https://img.shields.io/badge/code-C%23%20%7C%20JavaScript%20%7C%20Python-informational">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-yellow"></a>
</p>

---

## Highlights

| | |
|---|---|
| **Fine-tuned for Liberian English** | Word error rate on a human-reviewed Liberian test set dropped from **37.8% to 21.8%** after fine-tuning on 4.4 hours of Liberian speech. |
| **Real-time** | Words appear while you are still speaking: the first word about **0.6 s** after speech starts, then one word at a time. |
| **Offline and free** | No cloud service. The original version used a paid cloud API; this one runs locally on free, open models. |
| **Light on old hardware** | Decodes about **9× faster than real time on a single CPU thread**. The Windows tray app uses about **430 MB** while dictating. |
| **Types where you work** | Unicode keystrokes via Windows `SendInput`: no clipboard, no focus stealing. Works in Word, Notepad and browsers. |
| **Voice commands** | "new line", "new paragraph", "delete word", "comma", "question mark"… built so that ordinary sentences ("please *enter* the room") are never mistaken for commands. |

---

## What I built

This project grew from a slow cloud-dictation prototype into a complete offline system with its own training pipeline.

### 1. Fast, reliable typing (Windows)
- Replaced a "spawn PowerShell per phrase + clipboard paste" approach (0.5–2 s per phrase on low-end PCs) with a persistent **`SendInput` Unicode typer**.
- **Global hotkey** (`Ctrl+Alt+Space`) and a window that never takes focus, so the cursor stays in the document.
- **Context-safe voice commands**: phrases such as "new line" work anywhere, while common words ("enter", "space", "period") only act as commands when spoken on their own.
- Smart spacing and capitalisation across words, punctuation and commands.

### 2. Offline speech recognition
- Replaced the Deepgram cloud API with **[sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx)** running **NVIDIA NeMo FastConformer** (streaming, 80 ms look-ahead, int8). It was chosen after comparing model licences, accent robustness and CPU cost.
- A separate **punctuation and casing model** restores capitals and punctuation.
- An editable **Liberian corrections list** (for example "pick in" → "pikin", "money rovia" → "Monrovia").
- The engine runs in an **isolated process**: a native crash restarts the engine instead of the app.
- **Checksum-verified, resumable model downloads**. This was added after a silently corrupted 131 MB download during development.

### 3. Word-by-word streaming
- Measured that the streaming decoder's output is **append-only** (0 revisions in 84 updates), which makes it safe to type each word the moment the next one begins, with no backspacing.
- A **live committer** types words immediately. Punctuation trails by one word, because it depends on the next word. Words that might start a command or correction wait for one more word.

### 4. A Liberian English training pipeline
Liberian English has no public speech dataset, so I built one:

```mermaid
flowchart LR
    A[YouTube videos<br/>licence-checked list] --> B[download_audio.py<br/>audio only, resumable]
    B --> C[Kaggle GPU<br/>Whisper large-v3 'teacher']
    C --> D[Clip at pauses<br/>2–15 s + confidence scores]
    D --> E[Filter<br/>confidence, speech rate,<br/>hallucination checks]
    E --> F[Split by video<br/>train / val / test]
    F --> G[Human review tool<br/>corrects the test set]
    F --> H[Fine-tune NeMo<br/>on Kaggle GPU]
    G --> I[Evaluate like the app<br/>streaming int8 WER]
    H --> J[Export ONNX int8] --> I
    I --> K[install-model.js<br/>into the apps]
```

- **Batch 1:** 22 videos (14.7 h) → 9.1 h of speech → **4.8 h of clean clips**, from news briefings, court sessions, interviews and Monrovia street vlogs.
- **Teacher quality, measured:** Whisper's transcripts had a **3.6% word error rate** against 233 human-reviewed test clips. The same review showed that accuracy barely varied with Whisper's confidence, which justified loosening the confidence filter (80% → 70%) to keep more data.
- **Leak-free evaluation:** clips are split by video, so test speakers never appear in training.
- A browser-based **speech recorder** with reading prompts (Liberian places, names, dictation commands, Kolokwa) for collecting read speech, and a **review page** for correcting transcripts. Both work offline.

### 5. Fine-tuning and deployment
- A Kaggle notebook fine-tunes the exact model the app ships. It keeps the tokenizer and runs a **pre-training export check**, so a broken export fails in 3 minutes instead of after an hour of GPU time. It then exports int8 ONNX and reports the error rate before and after.
- **Result:** 37.8% → **21.8%** word error rate on the reviewed Liberian test set.
- `install-model.js` installs the fine-tuned model into the apps, after checking that the vocabulary matches. `--restore` returns to the original model.

### 6. Two desktop apps
- **Windows tray app (C# / .NET 8):** the product build. It is a tray icon with a small non-activating "● Listening" pill, and it ships as a self-contained package that needs nothing installed.
- **Electron app (JavaScript):** the cross-platform prototype the system was developed in. It has a compact window with light and dark themes.

| | Electron app | Windows tray app |
|---|---|---|
| Memory while dictating | ~680 MB | **~430 MB** |
| Processes | browser UI + main + engine + typing helper | one |
| Install size (with models) | ~440 MB | ~305 MB (self-contained) |

---

## Architecture

```mermaid
flowchart LR
    Mic[Microphone<br/>16 kHz mono] --> Engine
    subgraph Engine[Speech engine thread]
        ASR[NeMo FastConformer<br/>streaming int8] --> LC[Live committer<br/>commands · corrections]
        PM[Punctuation model] --> LC
    end
    LC --> Spacer[Spacing &<br/>capitalisation] --> Typer[SendInput<br/>Unicode typer] --> Doc[Word / Notepad /<br/>any app]
    Hotkey[Ctrl+Alt+Space] --> Mic
```

The same logic exists in both apps: `src/speech/` (JavaScript) and `windows/CourtVoiceTranslationSystem.Core/` (C#), with matching tests.

---

## Repository structure

```
.
├── src/                         Electron app (cross-platform prototype)
│   ├── main/                    main process: window, hotkey, typing (main.js, typer.js, preload.js)
│   ├── speech/                  speech engine worker, live committer, voice commands
│   └── renderer/                UI (HTML/CSS/JS)
├── windows/                     Windows tray app (C# / .NET 8)
│   ├── CourtVoiceTranslationSystem/         tray icon, hotkey, microphone, SendInput typer
│   ├── CourtVoiceTranslationSystem.Core/    engine, live committer, commands (cross-platform)
│   ├── CourtVoiceTranslationSystem.Tests/   checks + real-engine test on a WAV file
│   ├── build.ps1 · installer.iss            build and installer scripts
│   └── README.md
├── training/                    building Liberian English training data and fine-tuning
│   ├── youtube/                 download → Whisper transcription → filtering → review
│   ├── finetune/                NeMo fine-tuning, ONNX export, evaluation (Kaggle notebook)
│   ├── recorder/                offline browser recorder with reading prompts
│   ├── scripts/                 shared transcript normalisation
│   └── README.md
├── resources/corrections.json   Liberian corrections list (editable by users)
├── scripts/                     fetch-models.js · install-model.js
└── package.json                 Electron app
```

Models (~140 MB), audio and datasets are not stored in git; see [Getting started](#getting-started).

---

## Getting started

### Requirements
- **Node.js 18+**, to fetch the models and run the Electron app
- **.NET 8 SDK**, for the Windows tray app (it can be built on macOS too)
- A free **Kaggle** account, for training only

### 1. Get the models (once)
```bash
npm install
npm run fetch-models     # ~140 MB, checksum-verified and resumable
```

### 2a. Windows tray app (recommended for Windows)
```powershell
powershell -ExecutionPolicy Bypass -File windows\build.ps1
```
Output: `dist\windows-win-x64\CourtVoiceTranslationSystem.exe`. It is self-contained, so you can copy the folder to any 64-bit Windows 10/11 PC. See [windows/README.md](windows/README.md) for the installer and the macOS cross-build.

### 2b. Electron app (Windows / macOS)
```bash
npm start                # run
npm run build:win        # Windows installer
```

### Using it
1. Click into Word, Notepad or any text field.
2. Press **Ctrl+Alt+Space** (Windows) or **⌘⇧Space** (macOS) and speak.
3. Press the hotkey again to stop.

| Say | Does |
|---|---|
| "new line" / "new paragraph" | Enter / two Enters |
| "delete word" / "delete line" | removes the last word / the current line |
| "comma", "question mark", "exclamation mark" | types the mark |
| "period", "colon" | types the mark at the end of a phrase |
| "enter", "space", "backspace" | the key, when said on its own |

### Training your own model
The whole process (choosing videos, Kaggle transcription, review and fine-tuning) is described step by step in [training/README.md](training/README.md).

```bash
cp training/youtube/sources.example.csv training/youtube/sources.csv   # then add your videos
python training/youtube/download_audio.py training/youtube/sources.csv downloads/
# → Kaggle: training/youtube/kaggle_transcribe.ipynb   (Whisper large-v3)
# → review: training/youtube/review/index.html
# → Kaggle: training/finetune/kaggle_finetune.ipynb    (fine-tune + export)
node scripts/install-model.js path/to/liberian-asr-model
```

---

## Results

| Metric | Value |
|---|---|
| Word error rate, original model (reviewed Liberian test set, 233 clips) | 37.8% |
| Word error rate, **fine-tuned** (same test set) | **21.8%** |
| Whisper large-v3 teacher, error rate on the same clips | 3.6% |
| Training data, batch 1 | 4.4 h (from 14.7 h of video) |
| Decoding speed, 1 CPU thread (Apple M1 Pro) | 0.11 × real time |
| Model load time | ~0.9 s |
| First word typed after speech starts | ~0.6 s |

Error rates are measured the way the app runs: streaming, int8 and greedy decoding (`training/finetune/evaluate.py`).

---

## Tech stack

**Speech:** sherpa-onnx · NVIDIA NeMo FastConformer (streaming transducer) · ONNX Runtime · CNN-BiLSTM punctuation model
**Training:** Python · NVIDIA NeMo · PyTorch Lightning · faster-whisper (Whisper large-v3) · Kaggle GPUs
**Windows app:** C# · .NET 8 · WinForms · NAudio · Win32 `SendInput` / `RegisterHotKey`
**Electron app:** JavaScript · Electron · Web Audio · Electron `utilityProcess`
**Tools:** yt-dlp · Inno Setup · electron-builder

---

## Project status and roadmap

- [x] Offline, real-time dictation with voice commands
- [x] Liberian English data pipeline and first fine-tuned model (37.8% → 21.8% WER)
- [x] Lightweight Windows tray app
- [ ] Field testing on low-end Windows laptops and with more Liberian speakers
- [ ] More training data, especially Kolokwa and courtroom speech, to keep lowering the error rate
- [ ] Code-signed installer (to remove the Windows SmartScreen warning)

---

## Data and responsible use

- **No audio, datasets or video lists are included in this repository.** Video lists are kept locally in `training/youtube/sources.csv` (git-ignored; see `sources.example.csv` for the format), and every row must record why the video may be used: Creative Commons, written permission, or a documented non-commercial research decision. The download script refuses rows without one. Review the licensing of any data before using it, especially for commercial purposes.
- **Trained model weights are not included.** Download the base models with `npm run fetch-models`, or train your own.
- Speech is processed **only on the local machine**. Nothing is uploaded.

---

## Acknowledgements

- [NVIDIA NeMo](https://github.com/NVIDIA/NeMo): `stt_en_fastconformer_hybrid_large_streaming_80ms` base model (CC-BY-4.0)
- [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) by k2-fsa: on-device inference and the ONNX export recipe (Apache-2.0)
- [Edge-Punct-Casing](https://github.com/frankyoujian/Edge-Punct-Casing): online punctuation and casing model
- [OpenAI Whisper](https://github.com/openai/whisper) and [faster-whisper](https://github.com/SYSTRAN/faster-whisper): teacher transcription
- [NAudio](https://github.com/naudio/NAudio), [Electron](https://www.electronjs.org/), [yt-dlp](https://github.com/yt-dlp/yt-dlp)

## License

This project's code is released under the [MIT License](LICENSE).

The MIT License covers this repository's code only. The speech models, Whisper and the other projects listed under Acknowledgements keep their own licences, and training data keeps its original terms (see [Data and responsible use](#data-and-responsible-use)).
