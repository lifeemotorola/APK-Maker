#!/usr/bin/env python3
"""Build the manifests used for fine-tuning.

    python prepare_manifests.py --dataset dataset/ --reviewed test.reviewed.jsonl --out manifests/

1. Re-runs filter_and_split.py on dataset/candidates.jsonl, so updated
   filter rules apply without re-transcribing.
2. Uses your human-reviewed test set instead of Whisper's test transcripts.
3. Makes audio paths absolute (NeMo needs them) and keeps only the fields NeMo reads.
4. Refuses to continue if any test video also appears in train/val.
"""

import argparse
import json
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
FILTER = next(p for p in (HERE / "filter_and_split.py", HERE.parent / "youtube" / "filter_and_split.py") if p.exists())


def read(path):
    return [json.loads(l) for l in Path(path).read_text(encoding="utf-8").splitlines() if l.strip()]


def write(path, rows, root):
    with open(path, "w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps({
                "audio_filepath": str((Path(root) / r["audio_filepath"]).resolve()),
                "duration": r["duration"],
                "text": r["text"],
            }, ensure_ascii=False) + "\n")
    hours = sum(r["duration"] for r in rows) / 3600
    print(f"  {Path(path).name}: {len(rows)} clips, {hours:.2f} h")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dataset", required=True, help="transcription output (has candidates.jsonl and clips/)")
    ap.add_argument("--reviewed", required=True, help="test.reviewed.jsonl from the review page")
    ap.add_argument("--out", required=True)
    args = ap.parse_args()

    out = Path(args.out)
    filtered = out / "filtered"
    subprocess.run([sys.executable, str(FILTER), args.dataset, "--out", str(filtered)], check=True)

    train, val = read(filtered / "train.jsonl"), read(filtered / "val.jsonl")
    test = read(args.reviewed)
    test_videos = {r["video"] for r in test}

    # The reviewed test set is the source of truth for test videos: if the new
    # rules moved one into train/val, drop it there rather than leak test audio
    leaked = [r for r in train + val if r["video"] in test_videos]
    if leaked:
        print(f"  note: removed {len(leaked)} clips of test videos from train/val")
        train = [r for r in train if r["video"] not in test_videos]
        val = [r for r in val if r["video"] not in test_videos]
    assert not ({r["video"] for r in train + val} & test_videos)
    if not val:
        raise SystemExit("Validation set is empty: add more videos or lower the val minimum in filter_and_split.py")

    print("Manifests:")
    write(out / "train.jsonl", train, args.dataset)
    write(out / "val.jsonl", val, args.dataset)
    write(out / "test.jsonl", test, args.dataset)
    missing = [r["audio_filepath"] for r in train + val + test if not (Path(args.dataset) / r["audio_filepath"]).exists()]
    if missing:
        raise SystemExit(f"{len(missing)} audio files are missing, e.g. {missing[0]}")


if __name__ == "__main__":
    main()
