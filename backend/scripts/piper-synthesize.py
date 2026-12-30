"""Private, one-shot English synthesis. No logging, files or remote inference."""
from array import array
import hashlib
import json
import os
import pathlib
import struct
import sys

MODEL_SHA = "6f52a751e2349abe7a76735eb09dc1875298c77ea2342ffd2fef79ff81b87f22"
CONFIG_SHA = "141d612cc0a95ed7efc1ca936b845c2364967f2e9217c5dbfcf69fc4d6c65860"
CAP = 36 * 1024 * 1024
SAMPLE_RATE = 22050
# Piper's streaming Python API returns one chunk per sentence, with no added silence.
SENTENCE_PAUSE_MS = 240
PARAGRAPH_PAUSE_MS = 360
CONTINUATION_PAUSE_MS = 100
# Only count quiet, full/partial 20 ms windows below roughly -50 dBFS.
QUIET_RMS = 103
QUIET_WINDOW = SAMPLE_RATE // 50

def verify(path, digest):
    with path.open("rb") as file:
        if hashlib.file_digest(file, "sha256").hexdigest() != digest:
            raise ValueError("Unapproved voice asset")

def quiet_edge_samples(pcm, limit, *, trailing=False):
    """Measure only a bounded edge; never remove or modify the voice's samples."""
    size = min(len(pcm) // 2, limit)
    if not size:
        return 0
    edge = array("h", pcm[-size * 2:] if trailing else pcm[:size * 2])
    if sys.byteorder != "little":
        edge.byteswap()
    if trailing:
        edge.reverse()
    quiet = 0
    for i in range(0, size, QUIET_WINDOW):
        window = edge[i:i + QUIET_WINDOW]
        if sum(sample * sample for sample in window) > QUIET_RMS ** 2 * len(window):
            break
        quiet += len(window)
    return quiet


def pause_padding(left, right, milliseconds):
    """Top up the actual edge silence to a minimum; do not double an existing pause."""
    target = SAMPLE_RATE * milliseconds // 1000
    trailing = quiet_edge_samples(left, target, trailing=True)
    leading = quiet_edge_samples(right, target - trailing)
    return bytes(2 * max(0, target - trailing - leading))


def part_pause_ms(text):
    # A client can split a paragraph at a word boundary to meet the 500-character
    # cap. Avoid inserting a paragraph-length gap in the middle of such a sentence.
    return PARAGRAPH_PAUSE_MS if text.rstrip(" \t\r\n\"'’”)]}").endswith((".", "!", "?", "…")) else CONTINUATION_PAUSE_MS


def paced_frames(parts, synthesize):
    """Keep one frame per original input part, including its following pause.

    One-frame lookahead lets us account for both edges at part boundaries. PCM is
    untrimmed; timestamps stay exact because the adapter measures framed bytes.
    """
    pending = None
    pending_text = ""
    total = 0
    for part in parts:
        pcm = bytearray()
        for chunk in synthesize(part):
            next_pcm = chunk.audio_int16_bytes
            if not next_pcm or len(next_pcm) % 2:
                raise ValueError("Invalid audio")
            if pcm:
                pcm.extend(pause_padding(pcm, next_pcm, SENTENCE_PAUSE_MS))
            # Bound both the retained previous frame and current frame, including
            # padding. No extra model calls, files, or unbounded audio buffering.
            if total + (len(pending) if pending is not None else 0) + len(pcm) + len(next_pcm) > CAP:
                raise ValueError("Output too large")
            pcm.extend(next_pcm)
        if not pcm:
            raise ValueError("Invalid audio")
        if pending is not None:
            pending.extend(pause_padding(pending, pcm, part_pause_ms(pending_text)))
            if total + len(pending) + len(pcm) > CAP:
                raise ValueError("Output too large")
            total += len(pending)
            yield pending
        pending, pending_text = pcm, part
    if pending is not None:
        # Across already-bounded client sections, keep a short tail even when
        # there is no following PCM available yet. No additional request needed.
        pending.extend(pause_padding(pending, b"", part_pause_ms(pending_text)))
        if total + len(pending) > CAP:
            raise ValueError("Output too large")
        yield pending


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
    if voice.config.sample_rate != SAMPLE_RATE:
        raise ValueError("Invalid sample rate")
    for pcm in paced_frames(parts, voice.synthesize):
        sys.stdout.buffer.write(struct.pack("<I", len(pcm)))
        sys.stdout.buffer.write(pcm)
        sys.stdout.buffer.flush()

if __name__ == "__main__":
    try:
        main()
    except Exception:
        # Never emit submitted text or package error details.
        sys.exit(1)
