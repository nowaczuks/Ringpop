#!/usr/bin/env python3
"""
Turn the raw Mirelo takes in sfx-src/ into the game-ready files in public/sfx/.

    python3 scripts/process-sfx.py

Needs only Python 3 and numpy. For every sound it:
  - cuts the leading silence so the sound starts the moment it is triggered,
  - trims it to a set length with a short fade-in and a smooth fade-out,
  - removes sub-bass rumble (below ~35 Hz) that phones cannot play anyway.

Families (FAMILIES): seven different takes of one sound, played at random -
the ring breaks (pop-1..7, a neon-crystal glass shatter) and the wall bounces
(bounce-1..7, a glass hit over a quiet cymbal note). Each take is EQ'd part of
the way towards its family's average tone (at most +/-6 dB in any band) and the
takes are matched in loudness on the opening hit, so a random pick never
sticks out. Each keeps its own hit, pitch and texture, which is the variation.

Swooshes (SWOOSHES) are cut into their swell rather than at their very start,
so they peak right after the tap, and high-passed so they stay airy and do not
cover other sounds.

Edit the numbers below and re-run to re-cut a sound.
"""
import os
import wave

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'sfx-src')
OUT = os.path.join(ROOT, 'public', 'sfx')

# Single takes. name: (length in s, fade-out in s)
SOUNDS = {
    'death': (0.9, 0.35),
    'record-live': (1.5, 0.45),
    'record-final': (3.0, 0.4),
    # Gravity slam: a 0.5 s swoosh that swells and fades out by itself, so it
    # is used whole (picked by ear in the Mirelo playground).
    'slam': (0.5, 0.01),
}

# Families of FAMILY_SIZE takes (name-1 .. name-N). name: (length, fade-out)
FAMILY_SIZE = 7
FAMILIES = {
    # Ring breaks: the crack plus the first shards. The cut also drops a
    # late second impact in one take (pop-2, ~650 ms).
    'pop': (0.6, 0.25),
    # Bounces: the glass hit and about a second of the cymbal note under it.
    'bounce': (1.0, 0.4),
}

# Swooshes. swell_db: the cut starts where the swell is this far below its
# peak, so the whoosh is already there when the tap lands.
SWOOSHES = {
    # Magnetism pull: short, peaks ~70 ms after the tap.
    'swoosh': dict(length=0.48, fade=0.28, swell_db=-15.0, fade_in=0.025, highpass=300.0),
}

PEAK_DB = -1.0          # ceiling for every file
MATCH = 0.7             # how far a family take is pulled towards the group tone (0..1)
MATCH_MAX_DB = 6.0      # most a single band is boosted or cut
EDGES = np.geomspace(80, 18000, 22)  # ~third-octave-ish bands for tone matching


def load(name):
    with wave.open(os.path.join(SRC, name + '.wav')) as w:
        sr = w.getframerate()
        x = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(float) / 32768
        if w.getnchannels() > 1:
            x = x.reshape(-1, w.getnchannels()).mean(axis=1)
    return x, sr


def save(name, x, sr):
    os.makedirs(OUT, exist_ok=True)
    pcm = np.clip(np.round(x * 32767), -32768, 32767).astype(np.int16)
    with wave.open(os.path.join(OUT, name + '.wav'), 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(pcm.tobytes())


def envelope_db(x, sr):
    """Loudness per 5 ms frame, in dB below the loudest frame."""
    h = sr // 200
    m = len(x) // h
    e = np.sqrt((x[: m * h].reshape(m, h) ** 2).mean(axis=1) + 1e-12)
    return 20 * np.log10(e / e.max()), h


def onset(x, sr):
    """First sample of the sound: 24 dB below the loudest 5 ms frame, refined."""
    db, h = envelope_db(x, sr)
    i = int(np.argmax(db > -24)) * h
    w = x[i : i + 2 * h]
    return i + int(np.argmax(np.abs(w) > 0.1 * np.abs(w).max()))


def fft_filter(x, sr, gain_of_freq):
    """Zero-phase filter: multiply the spectrum by gain_of_freq(f) (linear)."""
    n = 1 << int(np.ceil(np.log2(len(x) * 2)))
    spec = np.fft.rfft(x, n)
    f = np.fft.rfftfreq(n, 1 / sr)
    return np.fft.irfft(spec * gain_of_freq(f), n)[: len(x)]


def highpass(x, sr, cutoff=35.0):
    return fft_filter(x, sr, lambda f: 1 / np.sqrt(1 + (cutoff / np.maximum(f, 1e-3)) ** 8))


def fades(seg, sr, fade_in, fade_out):
    fi = int(fade_in * sr)
    seg[:fi] *= np.sin(np.linspace(0, np.pi / 2, fi)) ** 2
    fo = min(len(seg), int(fade_out * sr))
    seg[-fo:] *= np.cos(np.linspace(0, np.pi / 2, fo)) ** 2
    return seg


def cut(x, sr, length, fade_out):
    start = max(0, onset(x, sr) - int(0.004 * sr))
    return fades(x[start : start + int(length * sr)].copy(), sr, 0.003, fade_out)


def cut_swell(x, sr, length, fade, swell_db, fade_in):
    db, h = envelope_db(x, sr)
    start = int(np.argmax(db > swell_db)) * h
    return fades(x[start : start + int(length * sr)].copy(), sr, fade_in, fade)


def band_db(x, sr):
    spec = np.abs(np.fft.rfft(x, 1 << 15)) ** 2
    f = np.fft.rfftfreq(1 << 15, 1 / sr)
    b = np.array([spec[(f >= a) & (f < c)].sum() for a, c in zip(EDGES[:-1], EDGES[1:])]) + 1e-12
    return 10 * np.log10(b / b.sum())


def tone_match(x, sr, target_db):
    corr = np.clip((target_db - band_db(x, sr)) * MATCH, -MATCH_MAX_DB, MATCH_MAX_DB)
    centres = np.sqrt(EDGES[:-1] * EDGES[1:])

    def gain(f):
        db = np.interp(np.log(np.maximum(f, 1)), np.log(centres), corr)  # flat beyond the ends
        return 10 ** (db / 20)

    return fft_filter(x, sr, gain)


def punch_rms(x, sr):
    """Loudness of the first 120 ms: the hit, where the character lives."""
    seg = x[: int(0.12 * sr)]
    return np.sqrt((seg ** 2).mean())


def peak_normalise(x, peak_db=PEAK_DB):
    return x * (10 ** (peak_db / 20) / np.abs(x).max())


def main():
    out = {}
    for name, (length, fade) in SOUNDS.items():
        x, sr = load(name)
        out[name] = (peak_normalise(cut(highpass(x, sr), sr, length, fade)), sr)

    for family, (length, fade) in FAMILIES.items():
        names = [f'{family}-{i}' for i in range(1, FAMILY_SIZE + 1)]
        takes = {}
        for n in names:
            x, sr = load(n)
            takes[n] = (cut(highpass(x, sr), sr, length, fade), sr)
        # Pull towards the shared tone, match loudness on the hit, then one
        # common gain keeps every take under the peak ceiling.
        target = np.mean([band_db(*takes[n]) for n in names], axis=0)
        for n in names:
            x, sr = takes[n]
            x = tone_match(x, sr, target)
            takes[n] = (x / punch_rms(x, sr), sr)
        loudest = max(np.abs(takes[n][0]).max() for n in names)
        for n in names:
            x, sr = takes[n]
            out[n] = (x * (10 ** (PEAK_DB / 20) / loudest), sr)

    for name, s in SWOOSHES.items():
        x, sr = load(name)
        y = cut_swell(highpass(x, sr, s['highpass']), sr, s['length'], s['fade'], s['swell_db'], s['fade_in'])
        out[name] = (peak_normalise(y), sr)

    for name, (x, sr) in sorted(out.items()):
        save(name, x, sr)
        rms = 20 * np.log10(np.sqrt((x ** 2).mean()) + 1e-12)
        peak = 20 * np.log10(np.abs(x).max() + 1e-12)
        print(f'{name:13} {len(x) / sr:5.2f}s  peak {peak:6.1f} dB  rms {rms:6.1f} dB')


if __name__ == '__main__':
    main()
