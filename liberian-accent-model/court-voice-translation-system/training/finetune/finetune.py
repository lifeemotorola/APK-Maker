#!/usr/bin/env python3
"""Fine-tune the app's speech model (NeMo FastConformer streaming 80 ms) on
Liberian clips.

    python finetune.py --train train.jsonl --val val.jsonl --out liberian.nemo

Starts from stt_en_fastconformer_hybrid_large_streaming_80ms, the exact model
the app ships, and keeps its tokenizer so the exported tokens.txt stays
compatible. The best checkpoint by validation word error rate is saved.

Small datasets overfit quickly, so the defaults are conservative: a low
learning rate, warm-up, and stopping when validation stops improving.
"""

import argparse
import json
import math
import time
from pathlib import Path

import torch
from omegaconf import OmegaConf, open_dict

try:
    import lightning.pytorch as pl
except ImportError:  # older NeMo
    import pytorch_lightning as pl

import nemo.collections.asr as nemo_asr

BASE_MODEL = "stt_en_fastconformer_hybrid_large_streaming_80ms"


class SaveBest(pl.Callback):
    """Saves a .nemo whenever validation WER improves, and stops after
    `patience` validations without improvement."""

    def __init__(self, path, patience):
        self.path, self.patience = path, patience
        self.best, self.bad, self.history = math.inf, 0, []

    def on_validation_end(self, trainer, model):
        if trainer.sanity_checking:
            return
        metrics = {k: float(v) for k, v in trainer.callback_metrics.items() if "wer" in k}
        wer = metrics.get("val_wer", next(iter(metrics.values()), math.inf))
        self.history.append({"epoch": trainer.current_epoch, "step": trainer.global_step, "val_wer": round(100 * wer, 2)})
        print(f"\n[epoch {trainer.current_epoch}] validation WER {100 * wer:.2f}% (best {100 * min(self.best, wer):.2f}%)", flush=True)
        if wer < self.best:
            self.best, self.bad = wer, 0
            model.save_to(self.path)
        else:
            self.bad += 1
            if self.bad >= self.patience:
                print(f"No improvement for {self.patience} validations: stopping.", flush=True)
                trainer.should_stop = True


def count(manifest):
    rows = [json.loads(l) for l in Path(manifest).read_text(encoding="utf-8").splitlines() if l.strip()]
    return len(rows), sum(r["duration"] for r in rows) / 3600


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--train", required=True)
    ap.add_argument("--val", required=True)
    ap.add_argument("--out", required=True, help="best model, .nemo")
    ap.add_argument("--base", default=BASE_MODEL, help="pretrained name or a .nemo path")
    ap.add_argument("--epochs", type=int, default=30)
    ap.add_argument("--max-steps", type=int, default=-1, help="override (testing)")
    ap.add_argument("--batch-size", type=int, default=16)
    ap.add_argument("--lr", type=float, default=1e-4)
    ap.add_argument("--warmup", type=float, default=0.1, help="share of steps")
    ap.add_argument("--patience", type=int, default=5)
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--cpu", action="store_true", help="testing only")
    args = ap.parse_args()

    n_train, h_train = count(args.train)
    n_val, h_val = count(args.val)
    print(f"Train: {n_train} clips ({h_train:.2f} h) | Val: {n_val} clips ({h_val:.2f} h)")

    if args.base.endswith(".nemo"):
        model = nemo_asr.models.ASRModel.restore_from(args.base)
    else:
        model = nemo_asr.models.ASRModel.from_pretrained(model_name=args.base)

    with open_dict(model.cfg):
        for key, manifest, shuffle in (("train_ds", args.train, True), ("validation_ds", args.val, False)):
            ds = model.cfg[key]
            ds.manifest_filepath = manifest
            ds.batch_size = args.batch_size
            ds.shuffle = shuffle
            ds.num_workers = args.workers
            ds.pin_memory = not args.cpu
            ds.is_tarred = False
            ds.tarred_audio_filepaths = None
            ds.max_duration = 20.0
            ds.min_duration = 0.5
            # Lhotse/bucketing settings from NVIDIA's original training don't apply here
            for k in ("use_lhotse", "bucketing_strategy", "bucketing_batch_size", "num_buckets"):
                if k in ds:
                    ds[k] = None if k != "use_lhotse" else False
    model.setup_training_data(model.cfg.train_ds)
    model.setup_validation_data(model.cfg.validation_ds)

    steps_per_epoch = math.ceil(n_train / args.batch_size)
    total_steps = args.max_steps if args.max_steps > 0 else steps_per_epoch * args.epochs
    saver = SaveBest(args.out, args.patience)
    trainer = pl.Trainer(
        accelerator="cpu" if args.cpu else "gpu",
        devices=1,
        max_epochs=args.epochs,
        max_steps=args.max_steps,
        precision="32" if args.cpu else "16-mixed",
        gradient_clip_val=1.0,
        log_every_n_steps=max(1, steps_per_epoch // 4),
        enable_checkpointing=False,
        logger=False,
        num_sanity_val_steps=0,
        callbacks=[saver],
    )
    model.set_trainer(trainer)
    model.setup_optimization(OmegaConf.create({
        "name": "adamw",
        "lr": args.lr,
        "betas": [0.9, 0.98],
        "weight_decay": 1e-3,
        "sched": {
            "name": "CosineAnnealing",
            "warmup_steps": max(1, int(args.warmup * total_steps)),
            "min_lr": args.lr / 100,
            "max_steps": total_steps,
        },
    }))

    # Validation WER of the untouched model, for comparison
    print("Validating the original model first...")
    base = trainer.validate(model, verbose=False)
    base_wer = next((float(v) for k, v in (base[0] if base else {}).items() if "wer" in k), float("nan"))
    print(f"Original model validation WER: {100 * base_wer:.2f}%")
    saver.history.clear()

    t0 = time.time()
    trainer.fit(model)
    print(f"Training took {(time.time() - t0) / 60:.0f} min. Best validation WER {100 * saver.best:.2f}% "
          f"(original {100 * base_wer:.2f}%). Saved {args.out}")

    Path(args.out).with_suffix(".history.json").write_text(json.dumps({
        "base_model": args.base,
        "train_clips": n_train, "train_hours": round(h_train, 2),
        "val_clips": n_val, "val_hours": round(h_val, 2),
        "original_val_wer": round(100 * base_wer, 2),
        "best_val_wer": round(100 * saver.best, 2),
        "lr": args.lr, "batch_size": args.batch_size,
        "history": saver.history,
    }, indent=2))


if __name__ == "__main__":
    torch.set_float32_matmul_precision("medium")
    main()
