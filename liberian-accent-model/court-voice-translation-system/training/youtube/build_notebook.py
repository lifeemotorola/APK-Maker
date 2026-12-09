#!/usr/bin/env python3
"""Builds kaggle_transcribe.ipynb from the pipeline scripts, so the notebook
always runs exactly the code tested locally. Re-run after editing a script:

    python build_notebook.py
"""

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
SCRIPTS = [
    HERE.parent / "scripts" / "text_normalize.py",
    HERE / "transcribe_clips.py",
    HERE / "filter_and_split.py",
]


def md(text):
    return {"cell_type": "markdown", "metadata": {}, "source": text.strip("\n").splitlines(keepends=True)}


def code(text):
    return {"cell_type": "code", "metadata": {}, "execution_count": None, "outputs": [], "source": text.strip("\n").splitlines(keepends=True)}


cells = [
    md("""
# Liberian speech: transcribe YouTube audio with Whisper

Turns the audio from `download_audio.py` into training clips with transcripts.

**Before running:**
1. *Add Input*: the Kaggle dataset you made from your `downloads/` folder.
2. *Settings → Accelerator*: **GPU T4 x2**. *Settings → Internet*: **On** (to install Whisper).
3. *Run All*. Roughly 1 hour of GPU time per 10 hours of audio.

**Output** (`/kaggle/working/dataset`): clips, `manifests/train|val|test.jsonl`, `manifests/report.txt`,
and `review_pack.zip` (just the test and validation clips) to download for human review.

Kaggle stops a session after 12 hours. For more audio than that, split your downloads into several
datasets and run this notebook once per dataset.
"""),
    code("""
!pip install -q faster-whisper==1.2.1
!ffmpeg -version | head -1   # audio is decoded with ffmpeg (preinstalled on Kaggle)
"""),
    code("""
import glob, os
# Finds the uploaded downloads/ folder (the one containing index.jsonl)
matches = glob.glob('/kaggle/input/**/index.jsonl', recursive=True)
assert matches, 'Add the dataset made from your downloads/ folder as notebook input'
DOWNLOADS = os.path.dirname(matches[0])
OUT = '/kaggle/working/dataset'
MODEL = 'large-v3'
print('Audio from:', DOWNLOADS)
os.makedirs('/kaggle/working/pipeline', exist_ok=True)
"""),
    md("## Pipeline scripts\nGenerated from `training/` in the app repository; edit those files, not these cells."),
]

for script in SCRIPTS:
    cells.append(code(f"%%writefile /kaggle/working/pipeline/{script.name}\n" + script.read_text(encoding="utf-8")))

cells += [
    md("## 1. Transcribe and cut clips"),
    code("""
!python /kaggle/working/pipeline/transcribe_clips.py "$DOWNLOADS" "$OUT" --model "$MODEL"
assert _exit_code == 0, "Transcription failed: read the error above (and paste it to get help)"
"""),
    md("## 2. Filter and split into train / val / test"),
    code("""
!python /kaggle/working/pipeline/filter_and_split.py "$OUT"
assert _exit_code == 0, "Filtering failed: read the error above"
"""),
    md("## 3. Look at a few kept and rejected clips"),
    code("""
import json, random
from IPython.display import Audio, display
def show(manifest, n=3):
    rows = [json.loads(l) for l in open(f'{OUT}/manifests/{manifest}.jsonl') if l.strip()]
    for r in random.sample(rows, min(n, len(rows))):
        print(f"[{manifest}] {r['text']}" + (f"   <- dropped: {r['reason']}" if 'reason' in r else ''))
        display(Audio(f"{OUT}/{r['audio_filepath']}"))
show('train'); show('rejected')
"""),
    md("## 4. Review pack\nDownload `review_pack.zip` from the Output panel, unzip it, and open it with `training/youtube/review/index.html`."),
    code("""
import zipfile, random
with zipfile.ZipFile('/kaggle/working/review_pack.zip', 'w') as z:
    for name in ('test', 'val', 'train', 'report'):
        path = f'{OUT}/manifests/{name}.{"txt" if name == "report" else "jsonl"}'
        z.write(path, f'dataset/manifests/{os.path.basename(path)}')
    clips = []
    for name in ('test', 'val'):
        clips += [json.loads(l)['audio_filepath'] for l in open(f'{OUT}/manifests/{name}.jsonl') if l.strip()]
    # The same 200 training clips the review page samples for its spot-check
    train = [json.loads(l) for l in open(f'{OUT}/manifests/train.jsonl') if l.strip()]
    random.Random(0).shuffle(train)
    clips += [r['audio_filepath'] for r in train[:200]]
    for clip in clips:
        z.write(f'{OUT}/{clip}', f'dataset/{clip}')
print('review_pack.zip', round(os.path.getsize('/kaggle/working/review_pack.zip') / 1e6, 1), 'MB')
"""),
    md("""
## Next
*Save Version* (Save & Run All) so the output is kept. Then use this notebook's output as the input of
the fine-tuning notebook. After review, upload `test.reviewed.jsonl` and use it as the test set.
"""),
]

notebook = {
    "cells": cells,
    "metadata": {
        "kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"},
        "language_info": {"name": "python"},
        "kaggle": {"accelerator": "nvidiaTeslaT4", "isInternetEnabled": True},
    },
    "nbformat": 4,
    "nbformat_minor": 5,
}

out = HERE / "kaggle_transcribe.ipynb"
out.write_text(json.dumps(notebook, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
print(f"Wrote {out.name} ({len(cells)} cells)")
