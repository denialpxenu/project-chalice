#!/usr/bin/env python3
"""Deterministically generate Marble Universe's bundled game sound effects.

The constants mirror the reviewed Marble Universe Tone Studio app presets.
Output is 16-bit PCM, mono, 44.1 kHz WAV. Run from any directory:
  python3 scripts/generate_audio_assets.py
"""
from __future__ import annotations

import math
import struct
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "assets" / "audio"
RATE = 44_100
DURATION_SECONDS = 0.6

CUES = {
    "drop.wav": {
        "waveform": "triangle", "frequency": 660, "attack": 1, "decay": 80,
        "amplitude": 0.28, "echo_count": 4, "echo_delay": 50,
        "echo_decay": 0.45, "body_freq": 220, "body_amp": 0.04,
    },
    "level-complete.wav": {
        "waveform": "sine", "frequency": 220, "attack": 8, "decay": 360,
        "amplitude": 0.22, "echo_count": 2, "echo_delay": 125,
        "echo_decay": 0.28, "body_freq": 440, "body_amp": 0.10,
    },
}


def waveform(kind: str, phase: float) -> float:
    if kind == "sine":
        return math.sin(2 * math.pi * phase)
    if kind == "triangle":
        return 4 * abs(phase - 0.5) - 1
    raise ValueError(f"unsupported waveform: {kind}")


def transient(freq: float, amp: float, decay_ms: float, attack_ms: float, kind: str) -> list[float]:
    decay = decay_ms / 1000
    attack = attack_ms / 1000
    samples: list[float] = []
    for index in range(int(RATE * decay)):
        time = index / RATE
        envelope = math.exp(-time / (decay * 0.4))
        ramp = min(1.0, time / attack) if attack else 1.0
        samples.append(amp * waveform(kind, (freq * time) % 1.0) * envelope * ramp)
    return samples


def synthesize(params: dict[str, float | int | str]) -> list[float]:
    count = int(RATE * DURATION_SECONDS)
    samples = [0.0] * count

    def mix(signal: list[float], offset: int = 0) -> None:
        for index, value in enumerate(signal):
            if offset + index >= count:
                break
            samples[offset + index] += value

    mix(transient(params["frequency"], params["amplitude"], params["decay"], params["attack"], params["waveform"]))
    for echo_index in range(1, int(params["echo_count"]) + 1):
        amplitude = params["amplitude"] * (params["echo_decay"] ** echo_index)
        if amplitude < 0.005:
            break
        delay = params["echo_delay"] * echo_index
        mix(
            transient(params["frequency"], amplitude, params["decay"] + delay * 0.3, params["attack"], params["waveform"]),
            int(RATE * delay / 1000),
        )
    if params["body_amp"] > 0.005:
        mix(transient(params["body_freq"], params["body_amp"], params["decay"] * 2.5, params["attack"], "sine"))

    peak = max((abs(value) for value in samples), default=1.0)
    if peak > 0.7:
        samples = [value * 0.7 / peak for value in samples]
    return samples


def write_wav(path: Path, samples: list[float]) -> None:
    with wave.open(str(path), "wb") as output:
        output.setnchannels(1)
        output.setsampwidth(2)
        output.setframerate(RATE)
        output.writeframes(b"".join(struct.pack("<h", max(-32767, min(32767, round(sample * 32767)))) for sample in samples))


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for name, params in CUES.items():
        path = OUT_DIR / name
        write_wav(path, synthesize(params))
        print(f"wrote {path.relative_to(ROOT)} ({path.stat().st_size} bytes, {DURATION_SECONDS}s, {RATE}Hz mono PCM)")


if __name__ == "__main__":
    main()
