# Liberian English Speech Model — Training Guide

This project trains an AI speech-to-text model specifically for **Liberian English**.
It was built from the `court-voice-translation-system` repository, which achieved
**37.8% → 21.8% word error rate** after fine-tuning on Liberian English speech.

## What we're training

A **speech recognition (ASR) model** that converts spoken Liberian English into text.
The model is NVIDIA NeMo's FastConformer (streaming, 80ms), fine-tuned so it
understands Liberian pronunciation, Kolokwa terms, and local speech patterns.

## The 5-step pipeline

```
YouTube videos (Liberians speaking)
        │
        ▼
① download_audio.py          → downloads audio (your PC, yt-dlp)
        │
        ▼
② Kaggle GPU + Whisper       → transcribes audio to text (GPU needed)
        │
        ▼
③ filter_and_split.py        → keeps clean clips, splits train/val/test (CPU ✓)
        │
        ▼
④ prepare_manifests.py       → builds NeMo training manifests (CPU ✓)
        │
        ▼
⑤ finetune.py                → fine-tunes the model (GPU needed)
        │
        ▼
⑥ evaluate.py                → measures word error rate (CPU ✓)
```

## What runs HERE (no GPU needed)

| Step | Script | Status |
|------|--------|--------|
| Transcript normalization | `training/scripts/text_normalize.py` | ✅ Tested, works |
| Filter & split clips | `training/youtube/filter_and_split.py` | ✅ Tested, works |
| Build NeMo manifests | `training/finetune/prepare_manifests.py` | ✅ Tested, works |

These three steps run on this CPU-only machine. We demonstrated them with a
synthetic dataset of 163 clips across 20 videos — the pipeline correctly filtered
clips by confidence, duration, speech rate, and repetition, then split them into
train/val/test with no speaker leakage.

## What needs a GPU (run on Kaggle — free)

| Step | What it does | Where |
|------|-------------|-------|
| ② Whisper transcription | Transcribes hours of Liberian audio | Kaggle GPU (T4 x2, free 30 GPU-hrs/week) |
| ⑤ Fine-tuning | Trains the NeMo model on Liberian clips | Kaggle GPU |

Kaggle gives **30 free GPU hours per week** — enough for this project.

## How to run the REAL training

### Step 1 — Collect Liberian speech (your PC)

Create `training/youtube/sources.csv` listing YouTube videos of Liberians speaking
(news, interviews, sermons, vlogs). Each row needs a licence reason.

```bash
pip install yt-dlp
python training/youtube/download_audio.py sources.csv downloads/
```

Target: **20–50 hours** from **100+ different speakers**.

### Step 2 — Transcribe (Kaggle GPU)

1. Upload `downloads/` as a Kaggle dataset
2. Import `training/youtube/kaggle_transcribe.ipynb`
3. Run with **GPU T4 x2, Internet on**
4. Download the `review_pack.zip` output

### Step 3 — Review transcripts (your PC)

Open `training/youtube/review/index.html` in Chrome, load the unzipped dataset,
and correct the **test set** clips. Export `test.reviewed.jsonl`.

### Step 4 — Build manifests (CPU, already tested)

```bash
python training/finetune/prepare_manifests.py \
    --dataset dataset/ \
    --reviewed test.reviewed.jsonl \
    --out manifests/
```

### Step 5 — Fine-tune (Kaggle GPU)

Import `training/finetune/kaggle_finetune.ipynb` (or run `finetune.py`):

```bash
python training/finetune/finetune.py \
    --train manifests/train.jsonl \
    --val manifests/val.jsonl \
    --out liberian_asr.nemo
```

### Step 6 — Evaluate (CPU)

```bash
pip install sherpa-onnx
python training/finetune/evaluate.py \
    --model models/asr \
    --manifest manifests/test.jsonl \
    --root dataset/
```

## Demo results (synthetic data)

The demo dataset ran through the full CPU pipeline:
- **163 clips** across 20 videos
- **23% kept** after quality filtering (confidence, duration, speech-rate, repetition checks)
- **34 train** / **4 val** / **1 test** clips in final NeMo manifests
- No speaker leakage (split by video, not by clip)

With real Liberian audio, the same pipeline produces the training data for the
model. The original project used 4.8 hours of clean Liberian speech and cut
word error rate from 37.8% to 21.8%.

## Project layout

```
liberian-accent-model/
├── TRAINING_GUIDE.md          ← this file
├── court-voice-translation-system/   ← full pipeline (cloned)
│   ├── training/
│   │   ├── youtube/           ← data collection (download, transcribe, filter)
│   │   ├── finetune/          ← model training (finetune, evaluate, export)
│   │   ├── scripts/           ← text normalization
│   │   └── recorder/          ← browser-based speech recorder
│   └── demo/                  ← our end-to-end test
└── data/                      ← downloaded datasets
```
