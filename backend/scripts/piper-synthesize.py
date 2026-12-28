"""Private, one-shot English synthesis. No logging, files or remote inference."""
import hashlib
import json
import os
import pathlib
import struct
import sys

MODEL_SHA = "6f52a751e2349abe7a76735eb09dc1875298c77ea2342ffd2fef79ff81b87f22"
CONFIG_SHA = "141d612cc0a95ed7efc1ca936b845c2364967f2e9217c5dbfcf69fc4d6c65860"
CAP = 36 * 1024 * 1024

def verify(path, digest):
    with path.open("rb") as file:
        if hashlib.file_digest(file, "sha256").hexdigest() != digest:
            raise ValueError("Unapproved voice asset")

def main():
    os.environ["OMP_NUM_THREADS"] = "1"
    os.environ["OPENBLAS_NUM_THREADS"] = "1"
    root = pathlib.Path(sys.argv[1])
    model = root / "model/en_US-ljspeech-medium.onnx"
    config = pathlib.Path(str(model) + ".json")
    verify(model, MODEL_SHA)
    verify(config, CONFIG_SHA)
    parts = json.loads(sys.stdin.buffer.read(12001))
    if not isinstance(parts, list) or not 1 <= len(parts) <= 8 or any(
        not isinstance(p, str) or not p.strip() or "\x00" in p for p in parts
    ) or sum(len(p) for p in parts) > 500:
        raise ValueError("Invalid section")
    import onnxruntime as rt
    rt.disable_telemetry_events()
    from piper_tts import PiperVoice
    from piper_tts.config import PiperConfig
    opts = rt.SessionOptions()
    opts.intra_op_num_threads = 1
    opts.inter_op_num_threads = 1
    opts.execution_mode = rt.ExecutionMode.ORT_SEQUENTIAL
    voice = PiperVoice(session=rt.InferenceSession(str(model), sess_options=opts,
        providers=["CPUExecutionProvider"]), config=PiperConfig.from_dict(json.loads(config.read_text())))
    if voice.config.sample_rate != 22050:
        raise ValueError("Invalid sample rate")
    total = 0
    for part in parts:
        pcm = bytearray()
        for chunk in voice.synthesize(part):
            pcm.extend(chunk.audio_int16_bytes)
            if total + len(pcm) > CAP:
                raise ValueError("Output too large")
        if not pcm or len(pcm) % 2:
            raise ValueError("Invalid audio")
        total += len(pcm)
        sys.stdout.buffer.write(struct.pack("<I", len(pcm)))
        sys.stdout.buffer.write(pcm)
        sys.stdout.buffer.flush()

if __name__ == "__main__":
    try:
        main()
    except Exception:
        # Never emit submitted text or package error details.
        sys.exit(1)
