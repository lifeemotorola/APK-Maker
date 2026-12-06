# Training data for the Liberian dictation model

Goal: fine-tune the app's speech model (NVIDIA NeMo FastConformer, streaming
80 ms) so it understands Liberian English. This folder turns audio into
training data. There are two sources, and they can be combined:

| Source | Folder | Transcripts come from | Use for |
|---|---|---|---|
| YouTube videos you are allowed to use | `youtube/` | Whisper large-v3 ("teacher"), filtered | most of the training hours |
| People reading sentences | `recorder/` | the sentence they read | test set, commands, Liberian names |

The app expects transcripts in **lowercase letters and apostrophes only**;
numbers must be **written as words exactly as spoken** ("two thousand five
hundred"). `scripts/text_normalize.py` enforces this.

---

## YouTube pipeline

```
sources.csv ──download_audio.py──▶ downloads/ ──(upload to Kaggle)──▶ kaggle_transcribe.ipynb
   (you)          (your PC)                                            │  Whisper large-v3 on GPU
                                                                       ▼
                                   dataset/clips/*.wav + manifests/{train,val,test}.jsonl
                                                                       │
                                     review_pack.zip ──▶ review/index.html ──▶ test.reviewed.jsonl
```

### 1. Choose videos (`youtube/sources.csv`)

Copy the template and add one video per line:

```bash
cp training/youtube/sources.example.csv training/youtube/sources.csv
```

Your `sources.csv` stays on your computer (it is git-ignored), so the list of
videos you use is never published with the code.

Pick videos with **Liberians speaking clearly**: news, interviews, talk
shows, sermons, debates, vlogs. Many different speakers matters more than
many hours from one speaker. Avoid songs, music under speech, and crowds.

Only list videos you may use (YouTube's terms and copyright apply):

- `cc-by`: the video is marked **Creative Commons** (YouTube search → Filters
  → Creative Commons). The script checks this and skips videos that aren't.
- `permission`: the channel owner agreed in writing. Write who and when in
  `permission_note`. Liberian radio stations, churches and podcasters are
  often happy to support local technology. Ask.

Target: **20–50 hours** of speech from **100+ speakers**.

### 2. Download audio (your PC, Python 3.10 or newer)

```bash
pip install yt-dlp
python training/youtube/download_audio.py training/youtube/sources.csv downloads/ --dry-run   # check licences first
python training/youtube/download_audio.py training/youtube/sources.csv downloads/
```

Audio only, original format, resumes after dropped connections. One hour of
audio is about 30–60 MB.

### 3. Transcribe on Kaggle (free GPU)

1. kaggle.com → *Datasets → New Dataset* → upload the `downloads/` folder.
2. *Code → New Notebook → File → Import Notebook* → `training/youtube/kaggle_transcribe.ipynb`.
3. *Add Input* → your downloads dataset. *Settings*: **GPU T4 x2**, **Internet on**.
4. *Save Version → Save & Run All*. About 1 GPU-hour per 10 hours of audio.
   Kaggle gives 30 free GPU hours per week; sessions stop after 12 hours, so
   for more audio make several download datasets and run once per dataset.

What it does:
- Whisper transcribes with word timestamps. Digit tokens are blocked so it
  writes "three" rather than "3".
- Audio is cut at pauses into 2–15 s clips.
- `filter_and_split.py` keeps clips Whisper was confident about (word
  confidence, no repetition, a normal speaking rate) and splits **by video**
  into train (85%), val (5%) and test (10%).
- `manifests/report.txt` shows hours kept and why clips were dropped.

Expect to keep roughly 50–70% of speech. If a lot of good audio is dropped
for "low confidence", Whisper is struggling with the accent. Loosen
`min_mean_prob` in `filter_and_split.py` only after spot-checking (step 4).

### 4. Review (your PC)

Download `review_pack.zip` from the notebook's Output, unzip it, and open
`training/youtube/review/index.html` in Chrome or Edge → *Choose folder* →
the unzipped `dataset` folder.

- **Test set: review every clip.** Listen, fix the words, or drop bad
  audio. Export `test.reviewed.jsonl`. Without this the test score only
  measures how closely we copy Whisper, not real accuracy. About 300–600
  clips (1 hour) takes 3–4 hours for one person, and two people can split it.
- **Training set: spot-check 200 clips.** The page reports Whisper's word
  error rate. Under ~5% means the training data is clean enough. Over ~10%
  means you should tighten the filter.

### After the data is ready

Fine-tuning (next step, separate notebook):
1. Start from `stt_en_fastconformer_hybrid_large_streaming_80ms`, the same
   model the app ships, **keeping its tokenizer** so the app's `tokens.txt`
   stays valid.
2. Train on `train.jsonl`, plus a little general English so it doesn't
   forget, at a low learning rate, on Kaggle's GPU.
3. Compare word error rate on `test.reviewed.jsonl` before and after.
4. Export to ONNX with sherpa-onnx's script, quantize to int8, and replace
   `models/asr/` in the app.

---

## Recorder (`recorder/`)

For when you do have speakers: open `recorder/index.html` in Chrome or
Edge (double-click works, no internet needed). It records 16 kHz mono with
the same settings as the app, shows each prompt from `recorder/prompts.js`,
and exports a .zip of WAV files plus `metadata.jsonl`.

Even 2–3 people reading the `dictation_commands` and `places_and_names`
prompts makes a valuable, perfectly transcribed test set.

**Check the `kolokwa` prompts with native speakers before recording.**
