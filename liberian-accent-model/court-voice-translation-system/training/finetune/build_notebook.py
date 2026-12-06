#!/usr/bin/env python3
"""Builds kaggle_finetune.ipynb from the training scripts (re-run after editing them):

    python build_notebook.py
"""

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
SCRIPTS = [
    HERE.parent / "scripts" / "text_normalize.py",
    HERE.parent / "youtube" / "filter_and_split.py",
    HERE / "prepare_manifests.py",
    HERE / "finetune.py",
    HERE / "export_onnx.py",
    HERE / "evaluate.py",
]
BASE_ONNX = "https://huggingface.co/csukuangfj/sherpa-onnx-nemo-streaming-fast-conformer-transducer-en-80ms-int8/resolve/main"


def md(text):
    return {"cell_type": "markdown", "metadata": {}, "source": text.strip("\n").splitlines(keepends=True)}


def code(text):
    return {"cell_type": "code", "metadata": {}, "execution_count": None, "outputs": [], "source": text.strip("\n").splitlines(keepends=True)}


cells = [
    md("""
# Liberian speech: fine-tune the dictation model

Trains the app's speech model on your Liberian clips and exports it for the app.

**Before running:**
1. *Add Input → Your Work*: the **output of the transcription notebook** (it has `dataset/candidates.jsonl` and `dataset/clips/`).
2. *Add Input → Datasets*: a small dataset containing your **`test.reviewed.jsonl`** from the review page.
3. *Settings → Accelerator*: **GPU T4 x2** (one GPU is used). *Settings → Internet*: **On**.
4. *Save Version → Save & Run All*. About 1–2 hours.

**Output:** `liberian-asr-model.zip`: unzip it, then in the app folder run
`node scripts/install-model.js path/to/liberian-asr-model`.
The report at the end compares word error rate before and after on your reviewed test set.
"""),
    code("""
!pip install -q "nemo_toolkit[asr]==2.7.3" sherpa-onnx onnx onnxruntime
"""),
    code("""
import glob, os, json
def find(pattern, hint):
    hits = glob.glob(f'/kaggle/input/**/{pattern}', recursive=True)
    assert hits, hint
    return hits[0]
DATASET = os.path.dirname(find('candidates.jsonl', 'Add the transcription notebook output as input'))
REVIEWED = find('test.reviewed.jsonl', 'Add the dataset containing test.reviewed.jsonl as input')
WORK = '/kaggle/working'
P = f'{WORK}/pipeline'
os.makedirs(P, exist_ok=True)
print('Clips from:', DATASET, '\\nReviewed test set:', REVIEWED)
"""),
    md("## Pipeline scripts\nGenerated from `training/` in the app repository; edit those files, not these cells."),
]
for script in SCRIPTS:
    cells.append(code(f"%%writefile {{P}}/{script.name}\n".replace("{P}", "/kaggle/working/pipeline") + script.read_text(encoding="utf-8")))

cells += [
    md("## 1. Training lists"),
    code("""
!python {P}/prepare_manifests.py --dataset "$DATASET" --reviewed "$REVIEWED" --out {WORK}/manifests
assert _exit_code == 0, 'Preparing manifests failed: read the error above'
"""),
    md("## 2. How good is the current app model on your test set?"),
    code(f"""
os.makedirs(f'{{WORK}}/original_model', exist_ok=True)
for f in ['encoder.int8.onnx', 'decoder.int8.onnx', 'joiner.int8.onnx', 'tokens.txt']:
    if not os.path.exists(f'{{WORK}}/original_model/{{f}}'):
        !wget -q -O {{WORK}}/original_model/{{f}} {BASE_ONNX}/{{f}}
!python {{P}}/evaluate.py --model {{WORK}}/original_model --manifest {{WORK}}/manifests/test.jsonl --show 3
assert _exit_code == 0
"""),
    md("## 3. Check the export works (3 minutes)\nExports NVIDIA's original model with our script and checks it scores like the model the app ships, so a problem shows up now rather than after an hour of training."),
    code("""
!python -c "import nemo.collections.asr as a; a.models.ASRModel.from_pretrained('stt_en_fastconformer_hybrid_large_streaming_80ms').save_to('{WORK}/base.nemo')"
assert _exit_code == 0, 'Could not download the base model'
!python {P}/export_onnx.py {WORK}/base.nemo {WORK}/export_check
assert _exit_code == 0, 'Export failed: read the error above'
import sys
sys.path.insert(0, P)
from evaluate import evaluate
shipped = evaluate(f'{WORK}/original_model', f'{WORK}/manifests/test.jsonl', '/', limit=40, show=0)
ours = evaluate(f'{WORK}/export_check', f'{WORK}/manifests/test.jsonl', '/', limit=40, show=0)
assert abs(shipped['wer'] - ours['wer']) <= 2.0, f"Export differs from the shipped model ({ours['wer']}% vs {shipped['wer']}%)"
print('Export check passed')
"""),
    md("## 4. Fine-tune\nValidation word error rate is printed after every epoch; the best model is kept."),
    code("""
!python {P}/finetune.py --base {WORK}/base.nemo --train {WORK}/manifests/train.jsonl --val {WORK}/manifests/val.jsonl --out {WORK}/liberian.nemo
assert _exit_code == 0, 'Training failed: read the error above'
"""),
    md("## 5. Export for the app"),
    code("""
!python {P}/export_onnx.py {WORK}/liberian.nemo {WORK}/liberian-asr-model
assert _exit_code == 0, 'Export failed: read the error above'
"""),
    md("## 6. Before vs after on your reviewed test set"),
    code("""
before = evaluate(f'{WORK}/original_model', f'{WORK}/manifests/test.jsonl', '/', show=0)
after = evaluate(f'{WORK}/liberian-asr-model', f'{WORK}/manifests/test.jsonl', '/', show=5)
history = json.load(open(f'{WORK}/liberian.history.json'))
info = {
    'name': 'liberian-nemo-80ms-batch1',
    'base_model': history['base_model'],
    'train_hours': history['train_hours'],
    'test_wer_before': before['wer'],
    'test_wer_after': after['wer'],
    'test_clips': after['clips'],
}
json.dump(info, open(f'{WORK}/liberian-asr-model/MODEL_INFO.json', 'w'), indent=2)
assert open(f'{WORK}/liberian-asr-model/tokens.txt').read() == open(f'{WORK}/original_model/tokens.txt').read(), 'tokens.txt changed!'
print(json.dumps(info, indent=2))
print(f"\\nWord error rate: {before['wer']}% -> {after['wer']}%", '(better)' if after['wer'] < before['wer'] else '(NOT better: do not install this model)')
"""),
    code("""
!cd {WORK} && rm -f liberian-asr-model.zip && zip -qr liberian-asr-model.zip liberian-asr-model && ls -lh liberian-asr-model.zip liberian-asr-model
"""),
    md("""
## Next
Download `liberian-asr-model.zip` from the Output panel. In the app folder:

```
node scripts/install-model.js path/to/liberian-asr-model
```

Then start the app and dictate. `node scripts/install-model.js --restore` puts the original model back.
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
out = HERE / "kaggle_finetune.ipynb"
out.write_text(json.dumps(notebook, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
print(f"Wrote {out.name} ({len(cells)} cells)")
