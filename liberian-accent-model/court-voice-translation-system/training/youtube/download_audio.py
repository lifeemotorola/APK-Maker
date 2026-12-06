#!/usr/bin/env python3
"""Step 1: download audio from the videos listed in sources.csv.

    pip install yt-dlp
    python download_audio.py sources.csv downloads/

Only audio is downloaded (no video), in its original format, so no ffmpeg is
needed. Each video gets <id>.<ext> plus a line in downloads/index.jsonl.

Every row must say why we may use the video:
  cc-by       the video's YouTube licence must be Creative Commons (verified here)
  permission  the owner agreed in writing (permission_note says how/when)
  fair-use    your own decision that the use is fair use (permission_note says
              the purpose, e.g. non-commercial open-source research). Not legal
              advice: this only records the reason so the dataset can be audited
              and cleaned later if the purpose changes.
Rows that fail these checks are skipped, never downloaded.

Upload the whole downloads/ folder to Kaggle as a dataset for step 2.
"""

import argparse
import csv
import json
import sys
from pathlib import Path

try:
    import yt_dlp
except ImportError:
    sys.exit("Install yt-dlp first:  pip install yt-dlp")

MAX_HOURS_PER_VIDEO = 4  # skip very long streams; usually music/silence heavy


def read_sources(path):
    with open(path, newline="", encoding="utf-8") as f:
        lines = [line for line in f if line.strip() and not line.lstrip().startswith("#")]
    for row in csv.DictReader(lines):
        yield {k: (v or "").strip() for k, v in row.items()}


def is_creative_commons(info):
    return "creative commons" in (info.get("license") or "").lower()


def entries(info):
    """A playlist expands into its videos; a single video is itself."""
    if info.get("_type") == "playlist":
        for e in info.get("entries") or []:
            if e:
                yield e
    else:
        yield info


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("sources", help="CSV with url,license,permission_note,notes")
    ap.add_argument("out_dir", help="where to put audio files and index.jsonl")
    ap.add_argument("--dry-run", action="store_true", help="check licences without downloading")
    args = ap.parse_args()

    out = Path(args.out_dir)
    out.mkdir(parents=True, exist_ok=True)
    index_path = out / "index.jsonl"
    done = set()
    if index_path.exists():
        done = {json.loads(l)["id"] for l in index_path.read_text(encoding="utf-8").splitlines() if l.strip()}

    probe = yt_dlp.YoutubeDL({"quiet": True, "skip_download": True, "extract_flat": False})
    ydl = yt_dlp.YoutubeDL({
        "quiet": True,
        "no_warnings": True,
        "format": "bestaudio",
        # Speech is resampled to 16 kHz for training, so ~64 kbps loses nothing
        # and halves the download/upload compared with the 130 kbps default
        "format_sort": ["abr~64"],
        "outtmpl": str(out / "%(id)s.%(ext)s"),
        "retries": 10,
        "fragment_retries": 10,
        "continuedl": True,  # resume after a dropped connection
    })

    kept = skipped = 0
    total_hours = 0.0
    for row in read_sources(args.sources):
        url, licence, note = row.get("url", ""), row.get("license", "").lower(), row.get("permission_note", "")
        if not url:
            continue
        if licence not in ("cc-by", "permission", "fair-use"):
            print(f"SKIP {url}: license column must be cc-by, permission or fair-use")
            skipped += 1
            continue
        if licence == "permission" and not note:
            print(f"SKIP {url}: say in permission_note who agreed and when")
            skipped += 1
            continue
        if licence == "fair-use" and not note:
            print(f"SKIP {url}: say in permission_note what the fair-use purpose is")
            skipped += 1
            continue

        try:
            info = probe.extract_info(url, download=False)
        except Exception as e:
            print(f"SKIP {url}: {e}")
            skipped += 1
            continue

        for video in entries(info):
            vid = video.get("id")
            title = video.get("title", "")
            duration = video.get("duration") or 0
            if vid in done:
                print(f"  ok  {vid} already downloaded")
                continue
            if licence == "cc-by" and not is_creative_commons(video):
                print(f"SKIP {vid} \"{title}\": YouTube says licence is \"{video.get('license') or 'standard YouTube'}\", not Creative Commons")
                skipped += 1
                continue
            if duration > MAX_HOURS_PER_VIDEO * 3600:
                print(f"SKIP {vid} \"{title}\": longer than {MAX_HOURS_PER_VIDEO} hours")
                skipped += 1
                continue

            print(f"  {'check' if args.dry_run else 'get'}  {vid} \"{title}\" ({duration / 60:.0f} min)")
            if args.dry_run:
                kept += 1
                total_hours += duration / 3600
                continue
            try:
                result = ydl.extract_info(video.get("webpage_url") or url, download=True)
            except Exception as e:
                print(f"SKIP {vid}: download failed: {e}")
                skipped += 1
                continue

            record = {
                "id": vid,
                "file": Path(ydl.prepare_filename(result)).name,
                "title": title,
                "channel": video.get("channel") or video.get("uploader"),
                "url": video.get("webpage_url") or url,
                "duration": duration,
                "upload_date": video.get("upload_date"),
                "license": licence,
                "youtube_license": video.get("license"),
                "permission_note": note,
                "notes": row.get("notes", ""),
            }
            with open(index_path, "a", encoding="utf-8") as f:
                f.write(json.dumps(record, ensure_ascii=False) + "\n")
            done.add(vid)
            kept += 1
            total_hours += duration / 3600

    verb = "would download" if args.dry_run else "downloaded"
    print(f"\n{verb} {kept} videos ({total_hours:.1f} hours), skipped {skipped}.")
    if not args.dry_run and kept:
        print(f"Next: upload {out}/ to Kaggle as a dataset and run the transcription notebook.")


if __name__ == "__main__":
    main()
