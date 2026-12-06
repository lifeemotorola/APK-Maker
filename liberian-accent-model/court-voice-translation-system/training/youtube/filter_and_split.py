#!/usr/bin/env python3
"""Step 3: keep trustworthy clips and write NeMo train/val/test manifests.

    python filter_and_split.py dataset/

Reads dataset/candidates.jsonl (from transcribe_clips.py) and writes:
  dataset/manifests/train.jsonl, val.jsonl, test.jsonl
      {"audio_filepath": "clips/...wav", "duration": 5.2, "text": "normalized words"}
  dataset/manifests/rejected.jsonl   every dropped clip with the reason
  dataset/manifests/report.txt       hours kept, reasons, per-video summary

Splits are by VIDEO, so the same speaker/recording never appears in both
training and testing. Test clips carry Whisper's transcript and must be
corrected by a person (review/index.html) before the test score means anything.

Thresholds are deliberately strict: it is better to train on 20 clean hours
than 40 hours with Whisper's mistakes in them.
"""

import argparse
import hashlib
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
from text_normalize import normalize, problems  # noqa: E402

RULES = {
    "min_duration": 2.0,
    "max_duration": 20.0,
    "min_mean_prob": 0.70,      # Whisper's average word confidence (batch 1 review: 3.0% WER at 0.80-0.85, no worse than higher bands)
    "max_low_prob_frac": 0.15,  # share of words under 50% confidence
    "min_avg_logprob": -0.8,
    "max_no_speech_prob": 0.6,
    "max_compression_ratio": 2.4,  # high = repetitive text, a hallucination sign
    "min_words_per_sec": 1.0,
    "max_words_per_sec": 4.5,
    "max_repeats_per_video": 3,    # same sentence many times = hallucination or a jingle
}

VAL_SHARE = 0.05
TEST_SHARE = 0.10


def reason_to_drop(c, text, repeats):
    r = RULES
    if not text:
        return "empty text"
    for p in problems(c["text"]):
        return p
    if c["duration"] < r["min_duration"]:
        return "too short"
    if c["duration"] > r["max_duration"]:
        return "too long"
    if c["mean_prob"] < r["min_mean_prob"]:
        return "low confidence"
    if c["low_prob_frac"] > r["max_low_prob_frac"]:
        return "several unsure words"
    if c["avg_logprob"] < r["min_avg_logprob"]:
        return "low log-probability"
    if c["no_speech_prob"] > r["max_no_speech_prob"]:
        return "probably not speech"
    if c["compression_ratio"] > r["max_compression_ratio"]:
        return "repetitive text"
    wps = len(text.split()) / c["duration"]
    if wps < r["min_words_per_sec"]:
        return "too few words for the audio (music or missing words)"
    if wps > r["max_words_per_sec"]:
        return "too many words for the audio (text not matching)"
    if repeats[(c["video"], text)] > r["max_repeats_per_video"]:
        return "repeated sentence"
    return None


def split_of(video_id):
    """Stable split from the video id, so re-running never moves a video."""
    h = int(hashlib.sha1(video_id.encode()).hexdigest()[:8], 16) / 0xFFFFFFFF
    if h < TEST_SHARE:
        return "test"
    if h < TEST_SHARE + VAL_SHARE:
        return "val"
    return "train"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("dataset", help="folder containing candidates.jsonl")
    ap.add_argument("--out", help="where to write manifests (default: <dataset>/manifests)")
    args = ap.parse_args()

    root = Path(args.dataset)
    cands = [json.loads(l) for l in (root / "candidates.jsonl").read_text(encoding="utf-8").splitlines() if l.strip()]
    texts = {c["id"]: normalize(c["text"]) for c in cands}
    repeats = Counter((c["video"], texts[c["id"]]) for c in cands)

    # Decide which clips survive first, so the split can be balanced on what is
    # actually kept (a video with little usable speech can't be the whole val set)
    drop = {c["id"]: reason_to_drop(c, texts[c["id"]], repeats) for c in cands}
    kept_sec = defaultdict(float)
    for c in cands:
        if not drop[c["id"]]:
            kept_sec[c["video"]] += c["duration"]

    videos = sorted({c["video"] for c in cands})
    split = {v: split_of(v) for v in videos}
    # Only ever move TRAIN videos, so test clips already being reviewed stay put
    for needed, min_minutes in (("test", 3), ("val", 8)):
        if sum(kept_sec[v] for v in videos if split[v] == needed) < min_minutes * 60:
            spare = sorted((v for v in videos if split[v] == "train" and kept_sec[v] >= min_minutes * 60), key=lambda v: kept_sec[v])
            if spare:
                split[spare[0]] = needed

    out = Path(args.out) if args.out else root / "manifests"
    out.mkdir(parents=True, exist_ok=True)
    files = {name: open(out / f"{name}.jsonl", "w", encoding="utf-8") for name in ("train", "val", "test", "rejected")}
    reasons = Counter()
    hours = defaultdict(float)
    per_video = defaultdict(lambda: [0, 0.0, 0, 0.0])  # kept clips, kept sec, dropped clips, dropped sec

    for c in cands:
        text = texts[c["id"]]
        why = drop[c["id"]]
        stats = per_video[c["video"]]
        if why:
            reasons[why] += 1
            stats[2] += 1
            stats[3] += c["duration"]
            files["rejected"].write(json.dumps({**c, "reason": why}, ensure_ascii=False) + "\n")
            continue
        name = split[c["video"]]
        entry = {
            "audio_filepath": c["audio_filepath"],
            "duration": c["duration"],
            "text": text,
            "id": c["id"],
            "video": c["video"],
            "whisper_text": c["text"],  # original casing/punctuation, handy for review
            "mean_prob": c["mean_prob"],
        }
        if name == "test":
            entry["reviewed"] = False
        files[name].write(json.dumps(entry, ensure_ascii=False) + "\n")
        hours[name] += c["duration"] / 3600
        stats[0] += 1
        stats[1] += c["duration"]
    for f in files.values():
        f.close()

    total = sum(c["duration"] for c in cands) / 3600
    kept = sum(hours.values())
    lines = [
        f"Candidates: {len(cands)} clips, {total:.2f} h",
        f"Kept:       {kept:.2f} h ({100 * kept / max(total, 1e-9):.0f}%)",
        f"  train {hours['train']:.2f} h | val {hours['val']:.2f} h | test {hours['test']:.2f} h (test needs human review)",
        "",
        "Dropped clips by reason:",
        *[f"  {n:6d}  {why}" for why, n in reasons.most_common()],
        "",
        "Per video (split, kept min / dropped min):",
        *[
            f"  {v:14s} {split[v]:5s}  kept {s[1] / 60:6.1f} min ({s[0]} clips)  dropped {s[3] / 60:6.1f} min ({s[2]} clips)"
            for v, s in sorted(per_video.items())
        ],
        "",
        "Rules: " + json.dumps(RULES),
    ]
    (out / "report.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n".join(lines))


if __name__ == "__main__":
    main()
