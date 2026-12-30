"""Synthetic only: qualify bounded PCM in a no-network one-core ARM64 container."""
import importlib.util
import json
import pathlib
import struct
import subprocess
import sys
import time
from types import SimpleNamespace

# Deterministic regression checks: no trimming, no double-padding, distinct
# sentence and unfinished-part pause lengths, and the same bounded frame count.
script = pathlib.Path(__file__).with_name("piper-synthesize.py")
spec = importlib.util.spec_from_file_location("private_worker", script)
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)
sample = struct.pack("<h", 2000) * 441
silent = bytes(441 * 2)
assert worker.pause_padding(sample, sample, 240) == bytes(5292 * 2)
assert len(worker.pause_padding(sample + silent, silent + sample, 240)) == (5292 - 882) * 2
assert worker.pause_padding(sample + bytes(5292 * 2), sample, 240) == b""
assert worker.part_pause_ms('A quoted ending."') == worker.PARAGRAPH_PAUSE_MS
assert worker.part_pause_ms("An unfinished sentence") == worker.CONTINUATION_PAUSE_MS
calls = []

def fake_synthesize(part):
    calls.append(part)
    return [SimpleNamespace(audio_int16_bytes=sample)] * (2 if len(calls) == 1 else 1)

example = ["First. Second.", "Unfinished", "Final."]
frames = list(worker.paced_frames(example, fake_synthesize))
assert calls == example
assert frames == [
    sample + bytes(5292 * 2) + sample + bytes(7938 * 2),
    sample + bytes(2205 * 2),
    sample + bytes(7938 * 2),
]
try:
    list(worker.paced_frames(["Invalid frame"], lambda _: [SimpleNamespace(audio_int16_bytes=b"x")]))
except ValueError:
    pass
else:
    raise AssertionError("Invalid PCM accepted")
old_cap = worker.CAP
worker.CAP = len(sample)
try:
    list(worker.paced_frames(["Bounded."], lambda _: [SimpleNamespace(audio_int16_bytes=sample)]))
except ValueError:
    pass
else:
    raise AssertionError("Padding escaped the maximum-byte bound")
finally:
    worker.CAP = old_cap
print("Cadence regression: exact input/frame count, PCM preserved, bounded silence top-up, size rejection.")

parts = ["The quiet library opened at sunrise.", "A fictional reader made a cup of tea."] * 6
# One maximum-size section with 8 parts / precisely 500 characters.
parts = (parts[:7] + ["A fictional note. "])
parts[-1] += ("Another imagined sentence. " * 25)[:500 - sum(len(p) for p in parts)]
assert sum(map(len, parts)) == 500
start = time.monotonic()
root = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else pathlib.Path("/opt/clean-reader-neural")
r = subprocess.run([sys.executable, "-I", str(script), str(root)],
                   input=json.dumps(parts).encode(), capture_output=True, timeout=25, check=True)
elapsed = time.monotonic() - start
offset = 0
total = 0
for _ in parts:
    size = struct.unpack_from("<I", r.stdout, offset)[0]
    offset += 4
    pcm = r.stdout[offset:offset+size]
    assert len(pcm) == size and size > 0 and size % 2 == 0 and any(pcm)
    offset += size
    total += size
assert offset == len(r.stdout)
assert total <= 36 * 1024 * 1024
print(f"500 characters, 8 frames; {total / 44100:.2f}s audio, {elapsed:.2f}s elapsed")
