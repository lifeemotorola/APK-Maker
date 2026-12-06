#!/usr/bin/env python3
"""Word error rate of an app model (sherpa-onnx int8 files) on a manifest.

    pip install sherpa-onnx
    python evaluate.py --model models/asr --manifest test.reviewed.jsonl --root dataset/

Runs the model the same way the app does (streaming, greedy search), so the
numbers match what users experience. Use it on the original model and on
the fine-tuned one with the same manifest to see whether training helped.
"""

import argparse
import json
import sys
import time
import wave
from pathlib import Path

import numpy as np
import sherpa_onnx

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
from text_normalize import normalize  # noqa: E402

TAIL_PADDING = 0.6  # same as the app: lets the model finish the last word


def read_wav(path):
    with wave.open(str(path)) as w:
        assert w.getframerate() == 16000 and w.getnchannels() == 1, f"{path}: need 16 kHz mono"
        pcm = np.frombuffer(w.readframes(w.getnframes()), dtype="<i2")
    return pcm.astype(np.float32) / 32768


def edit_distance(a, b):
    d = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        prev, d[0] = d[:], i
        for j in range(1, len(b) + 1):
            d[j] = min(prev[j] + 1, d[j - 1] + 1, prev[j - 1] + (a[i - 1] != b[j - 1]))
    return d[-1]


def load_recognizer(model_dir, threads):
    m = Path(model_dir)
    return sherpa_onnx.OnlineRecognizer.from_transducer(
        tokens=str(m / "tokens.txt"),
        encoder=str(m / "encoder.int8.onnx"),
        decoder=str(m / "decoder.int8.onnx"),
        joiner=str(m / "joiner.int8.onnx"),
        num_threads=threads,
        sample_rate=16000,
        feature_dim=80,
        decoding_method="greedy_search",
    )


def transcribe(rec, samples):
    s = rec.create_stream()
    s.accept_waveform(16000, samples)
    s.accept_waveform(16000, np.zeros(int(16000 * TAIL_PADDING), dtype=np.float32))
    s.input_finished()
    while rec.is_ready(s):
        rec.decode_stream(s)
    return rec.get_result(s)


def evaluate(model_dir, manifest, root, threads=2, limit=0, show=0):
    rec = load_recognizer(model_dir, threads)
    rows = [json.loads(l) for l in Path(manifest).read_text(encoding="utf-8").splitlines() if l.strip()]
    if limit:
        rows = rows[:limit]
    words = errors = 0
    audio_sec = 0.0
    worst = []
    t0 = time.time()
    for r in rows:
        samples = read_wav(Path(root) / r["audio_filepath"])
        audio_sec += len(samples) / 16000
        ref = normalize(r["text"]).split()
        hyp = normalize(transcribe(rec, samples)).split()
        e = edit_distance(hyp, ref)
        words += len(ref)
        errors += e
        worst.append((e / max(1, len(ref)), " ".join(ref), " ".join(hyp)))
    took = time.time() - t0
    wer = 100 * errors / max(1, words)
    print(f"{model_dir}: WER {wer:.1f}% ({errors} errors / {words} words, {len(rows)} clips, "
          f"{audio_sec / 60:.1f} min audio in {took:.0f}s)")
    for rate, ref, hyp in sorted(worst, reverse=True)[:show]:
        print(f"   ref: {ref[:120]}\n   got: {hyp[:120]}")
    return {"wer": round(wer, 2), "errors": errors, "words": words, "clips": len(rows)}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--model", action="append", required=True, help="model folder (repeat to compare models)")
    ap.add_argument("--manifest", required=True)
    ap.add_argument("--root", default=".", help="folder that audio_filepath is relative to")
    ap.add_argument("--threads", type=int, default=2)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--show", type=int, default=5, help="print the N worst clips")
    args = ap.parse_args()
    for m in args.model:
        evaluate(m, args.manifest, args.root, args.threads, args.limit, args.show)


if __name__ == "__main__":
    main()
