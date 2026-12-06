#!/usr/bin/env python3
"""Export a fine-tuned .nemo to the ONNX files the app loads.

    python export_onnx.py liberian.nemo out_dir/

Writes encoder/decoder/joiner .int8.onnx + tokens.txt, the same layout as
models/asr in the app. Adapted from sherpa-onnx's
scripts/nemo/fast-conformer-hybrid-transducer-ctc/export-onnx-transducer.py,
which produced the app's original model.
"""

import argparse
import os
from pathlib import Path

import onnx
import torch
from onnxruntime.quantization import QuantType, quantize_dynamic

import nemo.collections.asr as nemo_asr


def add_meta_data(filename, meta_data):
    model = onnx.load(filename)
    while len(model.metadata_props):
        model.metadata_props.pop()
    for key, value in meta_data.items():
        meta = model.metadata_props.add()
        meta.key = key
        meta.value = str(value)
    onnx.save(model, filename)


def first(value):
    return value[1] if isinstance(value, list) else value


@torch.no_grad()
def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("nemo")
    ap.add_argument("out_dir")
    args = ap.parse_args()

    out = Path(args.out_dir)
    out.mkdir(parents=True, exist_ok=True)
    cwd = os.getcwd()
    asr_model = nemo_asr.models.ASRModel.restore_from(str(Path(args.nemo).resolve()), map_location="cpu")
    os.chdir(out)  # NeMo's exporters write next to the working directory
    try:
        with open("tokens.txt", "w", encoding="utf-8") as f:
            for i, s in enumerate(asr_model.joint.vocabulary):
                f.write(f"{s} {i}\n")
            f.write(f"<blk> {i + 1}\n")

        asr_model.change_decoding_strategy(decoder_type="rnnt")
        asr_model.eval()

        cfg = asr_model.encoder.streaming_cfg
        assert cfg is not None, "not a streaming model"
        chunk_size = first(cfg.chunk_size)
        window_size = chunk_size + first(cfg.pre_encode_cache_size)

        asr_model.set_export_config({"decoder_type": "rnnt", "cache_support": True})
        asr_model.encoder.export("encoder.onnx")
        asr_model.decoder.export("decoder.onnx")
        asr_model.joint.export("joiner.onnx")

        normalize_type = asr_model.cfg.preprocessor.normalize
        add_meta_data("encoder.onnx", {
            "vocab_size": asr_model.decoder.vocab_size,
            "window_size": window_size,
            "chunk_shift": chunk_size,
            "normalize_type": "" if normalize_type == "NA" else normalize_type,
            "cache_last_channel_dim1": len(asr_model.encoder.layers),
            "cache_last_channel_dim2": cfg.last_channel_cache_size,
            "cache_last_channel_dim3": asr_model.encoder.d_model,
            "cache_last_time_dim1": len(asr_model.encoder.layers),
            "cache_last_time_dim2": asr_model.encoder.d_model,
            "cache_last_time_dim3": asr_model.encoder.conv_context_size[0],
            "pred_rnn_layers": asr_model.decoder.pred_rnn_layers,
            "pred_hidden": asr_model.decoder.pred_hidden,
            "subsampling_factor": 8,
            "model_type": "EncDecHybridRNNTCTCBPEModel",
            "version": "1",
            "model_author": "NeMo (fine-tuned on Liberian English)",
            "comment": "Only the transducer branch is exported",
        })

        for m in ("encoder", "decoder", "joiner"):
            quantize_dynamic(model_input=f"{m}.onnx", model_output=f"{m}.int8.onnx", weight_type=QuantType.QUInt8)
            # The app only uses the int8 files; drop the large float ones
            for leftover in Path(".").glob(f"{m}.onnx*"):
                leftover.unlink()
        for extra in Path(".").glob("*.data"):
            extra.unlink()
    finally:
        os.chdir(cwd)
    print("Exported:", ", ".join(sorted(p.name for p in out.iterdir())))


if __name__ == "__main__":
    main()
