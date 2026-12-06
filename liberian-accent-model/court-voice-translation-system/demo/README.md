# Demo — Liberian English training pipeline test

This folder demonstrates the CPU-only portion of the Liberian English
speech-to-text training pipeline running end-to-end with **synthetic data**.

## What it shows

A synthetic dataset of 163 clips across 20 simulated Liberian videos was run
through the real pipeline scripts:

1. `training/scripts/text_normalize.py` — normalizes transcripts
2. `training/youtube/filter_and_split.py` — quality-filters clips and splits
   into train/val/test by video (no speaker leakage)
3. `training/finetune/prepare_manifests.py` — builds NeMo training manifests

## Results

| Split | Clips | Hours |
|-------|-------|-------|
| train | 34 | 0.065 |
| val   | 4  | 0.008 |
| test  | 1  | 0.002 |

23% of clips were kept after filtering. Dropped clips were rejected for low
confidence, low log-probability, repetitive text, or speech-rate mismatches —
the same quality rules used for real Liberian audio.

## Files

- `dataset/candidates.jsonl` — synthetic Whisper-style transcription output
- `dataset/manifests/` — train/val/test/rejected splits + report.txt
- `manifests/` — final NeMo-format manifests (absolute paths, NeMo fields only)
- `test.reviewed.jsonl` — human-reviewed test set (simulated)

The placeholder WAV files are not included (they were empty test stubs). With
real Liberian audio, the same scripts produce the actual training data.
