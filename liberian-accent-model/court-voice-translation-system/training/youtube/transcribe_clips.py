#!/usr/bin/env python3
"""Step 2: transcribe downloaded audio with Whisper and cut it into clips.

    pip install faster-whisper
    python transcribe_clips.py downloads/ dataset/ --model large-v3     # on Kaggle GPU
    python transcribe_clips.py downloads/ dataset/ --model tiny.en      # quick local test

Whisper (much larger than the app's model) acts as the "teacher". For each
video it produces words with timestamps and confidences; the audio is then cut
at pauses into 2-15 second clips, each with its transcript and quality scores.
Step 3 (filter_and_split.py) keeps only the trustworthy clips.

Output:
  dataset/clips/<video>/<video>_<n>.wav   16 kHz mono 16-bit
  dataset/candidates.jsonl                one line per clip with text + scores
Re-running skips videos already processed (Kaggle sessions stop after 12h).
"""

import argparse
import json
import shutil
import subprocess
import time
import wave
from pathlib import Path

import numpy as np

try:
    from faster_whisper import WhisperModel
except ImportError:
    raise SystemExit(
        "faster-whisper is not installed.\n"
        "On Kaggle: import kaggle_transcribe.ipynb (the NOTEBOOK), not this .py file; "
        "the notebook installs everything first.\n"
        "On your PC: pip install faster-whisper"
    )

SAMPLE_RATE = 16000

# Clip shaping (seconds)
MIN_CLIP = 2.0
TARGET_CLIP = 6.0    # start looking for a pause to cut at after this
MAX_CLIP = 15.0
CUT_GAP = 0.3        # a pause at least this long is a good cut point
FORCE_GAP = 1.0      # always cut at a pause this long
PAD = 0.15           # audio kept around the first/last word

# Whisper copies the style and vocabulary of this text: spelled-out numbers,
# plain sentences, and Liberian names it would otherwise mis-hear with high
# confidence ("painters will" for Paynesville). Long prompts make Whisper skip
# speech, so keep this short; replace the names with ones your videos use.
# OFF by default: on real Liberian speech (batch 1) it made results worse
# ("retail centre" vs "digital centre", fewer words), so enable with --hint
# only after checking it helps on your videos.
INITIAL_PROMPT = (
    "Good morning from Monrovia. In Paynesville, Kakata and Gbarnga in Bong County, "
    "rice costs two thousand Liberian dollars."
)


def load_audio(path):
    """16 kHz mono float32. Uses ffmpeg when available: faster-whisper's own
    decoder breaks with newer PyAV versions (e.g. on Kaggle, "open() got an
    unexpected keyword argument 'metadata_errors'")."""
    if shutil.which("ffmpeg"):
        raw = subprocess.run(
            ["ffmpeg", "-nostdin", "-v", "error", "-i", str(path), "-ac", "1", "-ar", str(SAMPLE_RATE), "-f", "f32le", "-"],
            check=True, capture_output=True,
        ).stdout
        return np.frombuffer(raw, dtype=np.float32).copy()
    from faster_whisper import decode_audio
    return decode_audio(str(path), sampling_rate=SAMPLE_RATE)


def digit_token_ids(model):
    """Token ids containing digits or $ % symbols: suppressing them makes
    Whisper write "three" instead of "3", matching how transcripts must look."""
    vocab = model.hf_tokenizer.get_vocab()
    return sorted(i for tok, i in vocab.items() if any(c.isdigit() or c in "$%£€" for c in tok))


def collect_words(segments):
    words = []
    for seg in segments:
        for w in seg.words or []:
            words.append({
                "start": w.start,
                "end": w.end,
                "word": w.word,
                "prob": w.probability,
                "avg_logprob": seg.avg_logprob,
                "no_speech_prob": seg.no_speech_prob,
                "compression_ratio": seg.compression_ratio,
            })
    return words


def group_into_clips(words):
    """Greedy: grow a clip word by word, cut at the first good pause after
    TARGET_CLIP, at any long pause, or before exceeding MAX_CLIP."""
    clips, current = [], []
    for i, w in enumerate(words):
        if current:
            gap = w["start"] - current[-1]["end"]
            length = current[-1]["end"] - current[0]["start"]
            too_long = w["end"] - current[0]["start"] > MAX_CLIP
            if gap >= FORCE_GAP or too_long or (length >= TARGET_CLIP and gap >= CUT_GAP):
                clips.append(current)
                current = []
        current.append(w)
    if current:
        clips.append(current)
    return clips


def clip_record(video_id, n, group, prev_end, next_start, audio_seconds):
    start = max(group[0]["start"] - PAD, prev_end, 0.0)
    end = min(group[-1]["end"] + PAD, next_start, audio_seconds)
    probs = [w["prob"] for w in group]
    text = "".join(w["word"] for w in group).strip()
    return {
        "id": f"{video_id}_{n:05d}",
        "video": video_id,
        "start": round(start, 3),
        "end": round(end, 3),
        "duration": round(end - start, 3),
        "text": text,
        "words": len(group),
        "mean_prob": round(float(np.mean(probs)), 4),
        "min_prob": round(float(np.min(probs)), 4),
        "low_prob_frac": round(sum(p < 0.5 for p in probs) / len(probs), 4),
        "avg_logprob": round(min(w["avg_logprob"] for w in group), 4),
        "no_speech_prob": round(max(w["no_speech_prob"] for w in group), 4),
        "compression_ratio": round(max(w["compression_ratio"] for w in group), 4),
    }


def write_wav(path, samples):
    pcm = (np.clip(samples, -1, 1) * 32767).astype("<i2")
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SAMPLE_RATE)
        w.writeframes(pcm.tobytes())


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("downloads", help="folder with index.jsonl and audio files from step 1")
    ap.add_argument("out_dir", help="dataset folder to create/extend")
    ap.add_argument("--model", default="large-v3")
    ap.add_argument("--device", default="auto", help="cuda, cpu or auto")
    ap.add_argument("--beam-size", type=int, default=5)
    ap.add_argument("--limit", type=int, default=0, help="process at most N videos (testing)")
    ap.add_argument("--hint", action="store_true", help="bias Whisper with INITIAL_PROMPT (Liberian names)")
    args = ap.parse_args()

    downloads, out = Path(args.downloads), Path(args.out_dir)
    (out / "clips").mkdir(parents=True, exist_ok=True)
    candidates = out / "candidates.jsonl"
    done_videos = out / "done_videos.txt"
    done = set(done_videos.read_text().split()) if done_videos.exists() else set()

    videos = [json.loads(l) for l in (downloads / "index.jsonl").read_text(encoding="utf-8").splitlines() if l.strip()]
    todo = [v for v in videos if v["id"] not in done]
    if args.limit:
        todo = todo[: args.limit]
    print(f"{len(videos)} videos, {len(done)} already done, {len(todo)} to process")
    if not todo:
        return

    device = args.device
    if device == "auto":
        try:
            import ctranslate2
            device = "cuda" if ctranslate2.get_cuda_device_count() > 0 else "cpu"
        except Exception:
            device = "cpu"
    compute_type = "float16" if device == "cuda" else "int8"
    print(f"Loading Whisper {args.model} on {device} ({compute_type})...")
    model = WhisperModel(args.model, device=device, compute_type=compute_type)
    suppress = [-1] + digit_token_ids(model)

    failed = []
    for v in todo:
        t0 = time.time()
        try:
            audio = load_audio(downloads / v["file"])
        except Exception as e:
            # One damaged file shouldn't stop a multi-hour run; it is retried next time
            detail = getattr(e, "stderr", b"") or b""
            print(f"  {v['id']}: could not read audio, skipping ({e} {detail.decode(errors='ignore').strip()[:200]})")
            failed.append(v["id"])
            continue
        seconds = len(audio) / SAMPLE_RATE
        segments, _ = model.transcribe(
            audio,
            language="en",
            beam_size=args.beam_size,
            vad_filter=True,                       # skip music/silence
            vad_parameters={"min_silence_duration_ms": 500},
            word_timestamps=True,
            condition_on_previous_text=False,      # avoids repeating-text loops
            initial_prompt=INITIAL_PROMPT if args.hint else None,
            suppress_tokens=suppress,
        )
        words = collect_words(segments)
        groups = group_into_clips(words)

        clip_dir = out / "clips" / v["id"]
        clip_dir.mkdir(exist_ok=True)
        records = []
        for n, group in enumerate(groups):
            prev_end = groups[n - 1][-1]["end"] if n > 0 else 0.0
            next_start = groups[n + 1][0]["start"] if n + 1 < len(groups) else seconds
            rec = clip_record(v["id"], n, group, prev_end, next_start, seconds)
            a, b = int(rec["start"] * SAMPLE_RATE), int(rec["end"] * SAMPLE_RATE)
            rec["audio_filepath"] = f"clips/{v['id']}/{rec['id']}.wav"
            rec["channel"] = v.get("channel")
            write_wav(out / rec["audio_filepath"], audio[a:b])
            records.append(rec)

        with open(candidates, "a", encoding="utf-8") as f:
            for rec in records:
                f.write(json.dumps(rec, ensure_ascii=False) + "\n")
        with open(done_videos, "a") as f:
            f.write(v["id"] + "\n")

        took = time.time() - t0
        speech = sum(r["duration"] for r in records)
        print(f"  {v['id']}: {seconds / 60:.1f} min audio -> {len(records)} clips ({speech / 60:.1f} min speech) in {took:.0f}s")

    if failed:
        print(f"\n{len(failed)} video(s) could not be read: {', '.join(failed)}")
    if not candidates.exists():
        raise SystemExit("No clips were produced: check the errors above.")


if __name__ == "__main__":
    main()
