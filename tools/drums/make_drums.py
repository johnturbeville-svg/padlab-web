#!/usr/bin/env python3
"""
PADLAB drums: 27 drum types x 5 choices, synthesized here, so the sounds are PADLAB's own (CC0, no recordings).
Acoustic drums are physical models: membrane and bar modes with pitch glide, partial clouds for cymbals and hats,
particle models for shakers, and a small synthetic room. The 808 choices are the 808 circuits made clean: pure sines
and alias-free oscillators, smooth curves, no drive and no room (John 2026-12-12: "buttery clean and pure").

  python3 tools/drums/make_drums.py OUT_DIR [slug ...]    render (all, or only these types)
  python3 tools/drums/make_drums.py --list                the instruments as JSON (tools/soundlib reads this)

Writes OUT_DIR/<slug>-<n>/<slug>-<n>_v<layer>_rr<k>.wav: 3 velocity layers x 3 round robins, 48 kHz stereo float.
Seeded, so every build makes the same sounds. Needs numpy and scipy.
"""
import json
import sys
import zlib
from functools import lru_cache
from multiprocessing import Pool
from pathlib import Path

import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, fftconvolve, lfilter, sosfilt

SR = 48000
LAYERS = (0.32, 0.62, 1.0)  # hit strength of velocity layers 1-3 (soft, medium, hard)
RRS = 3
TAU = 2 * np.pi


# ---------- building blocks ----------
def n_of(sec):
    return int(round(sec * SR))


def tax(n):
    return np.arange(n) / SR


def ex(t, tau):
    return np.exp(-t / tau)


def _sos(kind, f, order):
    return butter(order, f, kind, fs=SR, output='sos')


def hp(x, f, o=2):
    return sosfilt(_sos('highpass', f, o), x)


def lp(x, f, o=2):
    return sosfilt(_sos('lowpass', min(f, 21000), o), x)


def bp(x, lo, hi, o=2):
    return sosfilt(_sos('bandpass', [lo, min(hi, 21000)], o), x)


def reson(x, f, q):
    """A resonance at f Hz (RBJ band-pass, 0 dB at the peak)."""
    w = TAU * f / SR
    al = np.sin(w) / (2 * q)
    a0 = 1 + al
    return lfilter([al / a0, 0, -al / a0], [1, -2 * np.cos(w) / a0, (1 - al) / a0], x)


def sat(x, d):
    """Soft saturation, unity gain for small signals."""
    return np.tanh(d * x) / d


def hitlp(f, fc):
    """How much a strike excites a mode at f: a short contact (hard hit) reaches higher modes."""
    return 1 / np.sqrt(1 + (np.asarray(f, float) / fc) ** 2)


def noise(rng, n):
    return rng.standard_normal(n)


def burst(rng, n, tau, at=0.0):
    """White noise with a sharp attack and an exponential decay, starting `at` seconds in."""
    i = n_of(at)
    m = min(n - i, n_of(tau * 9) + 1)
    out = np.zeros(n)
    if m > 0:
        out[i:i + m] = noise(rng, m) * ex(tax(m), tau)
    return out


def bank(f, tau, amp, n, phase=None, block=2048):
    """Sum of damped sines  amp * exp(-t/tau) * sin(2 pi f t + phase), thousands of them at BLAS speed:
    each block is one matrix-vector product, and the per-mode state steps on by exp(z * block)."""
    f = np.asarray(f, float)
    tau = np.broadcast_to(np.asarray(tau, float), f.shape)
    amp = np.broadcast_to(np.asarray(amp, float), f.shape)
    ph = np.zeros(f.shape) if phase is None else np.broadcast_to(np.asarray(phase, float), f.shape)
    keep = (f > 20) & (f < 0.46 * SR) & (amp != 0)
    f, tau, amp, ph = f[keep], tau[keep], amp[keep], ph[keep]
    nb = -(-n // block)
    out = np.zeros(nb * block)
    if not len(f):
        return out[:n]
    z = (-1 / tau + 2j * np.pi * f) / SR
    base = np.exp(np.outer(z, np.arange(block))).astype(np.complex64)
    step = np.exp(z * block)
    c = amp * np.exp(1j * ph)
    floor = 1e-6 * np.abs(c).sum()
    for b in range(nb):
        out[b * block:(b + 1) * block] = (c.astype(np.complex64) @ base).imag
        c = c * step
        if np.abs(c).sum() < floor:
            break
    return out[:n]


def glide(f0, ratios, amps, taus, n, g=0.0, gt=0.02, g2=0.0, gt2=0.1):
    """A few modes whose pitch falls as the hit's extra tension relaxes (the drum's "doom")."""
    t = tax(n)
    sweep = 1 + g * ex(t, gt) + g2 * ex(t, gt2)
    phase = TAU * np.cumsum(sweep) / SR
    out = np.zeros(n)
    for r, a, tau in zip(np.atleast_1d(ratios), np.atleast_1d(amps), np.atleast_1d(taus)):
        if f0 * r * (1 + g + g2) < 0.45 * SR:
            out += a * ex(t, tau) * np.sin(f0 * r * phase)
    return out


def squares(freqs, n):
    """Band-limited square waves (odd harmonics below 20 kHz): the 808's metal oscillators without aliasing."""
    f, a = [], []
    for f0 in freqs:
        k = np.arange(1, int(20000 / f0) + 1, 2)
        f += list(f0 * k)
        a += list(4 / np.pi / k)
    return bank(np.array(f), 1e9, np.array(a), n)


def jit(rng, d=0.006, k=0.05):
    """Round-robin variation: a touch of detune and decay, like two real hits."""
    return 1 + rng.normal(0, d), 1 + rng.normal(0, k)


# Ideal circular membrane modes, pulled toward harmonic by air loading; a stick ~1/3 in from the rim.
MEMBRANE = 1 + (np.array([1.0, 1.594, 2.136, 2.296, 2.653, 2.918, 3.156, 3.501, 3.600, 3.652, 4.060, 4.154,
                          4.231, 4.601]) - 1) * 0.86
STRIKE = np.array([1.0, 0.9, 0.72, 0.32, 0.55, 0.5, 0.42, 0.36, 0.18, 0.32, 0.27, 0.25, 0.2, 0.18])


def membrane(rng, f0, h, n, tau, fc, g=0.0, gt=0.02, k=12, texp=0.85, edge=1.0):
    R = MEMBRANE[:k]
    A = STRIKE[:k] * hitlp(R * f0, fc * (0.35 + 0.65 * h)) * rng.uniform(0.82, 1.18, k)
    A[1:] *= edge  # a centre hit (toms) leaves the fundamental in front
    return glide(f0, R, A, tau / R ** texp, n, g=g * h, gt=gt)


@lru_cache(maxsize=None)
def room_ir(rt, size, seed):
    """A small drum room: early reflections, then a diffuse tail whose highs die first. Energy 1 per channel."""
    rng = np.random.default_rng(seed)
    n = n_of(rt * 1.3 + 0.05)
    t = tax(n)
    ir = np.zeros((2, n))
    for ch in range(2):
        er = np.zeros(n)
        for _ in range(12):
            d = rng.uniform(0.002, 0.03) * size
            er[n_of(d)] += rng.uniform(0.2, 0.55) * (1 - d / (0.036 * size)) * rng.choice((-1, 1))
        nz = noise(rng, n)
        tail = (lp(nz, 500) * ex(t, rt / 6.9 * 1.25) + bp(nz, 500, 4000) * ex(t, rt / 6.9)
                + hp(nz, 4000) * ex(t, rt / 6.9 * 0.5)) * np.clip((t - 0.006 * size) / (0.03 * size), 0, 1)
        tail *= np.sqrt(1.5 * (er ** 2).sum() / (tail ** 2).sum())
        ir[ch] = lp(er + tail, 7500)
        ir[ch] /= np.sqrt((ir[ch] ** 2).sum())
    return ir


# ---------- the instruments (each returns the dry mono hit; `h` is hit strength 0-1) ----------
def kick(p, rng, h, n):
    t = tax(n)
    dt, dk = jit(rng)
    f0 = p['f0'] * dt
    if p['kind'] == '808':  # one pure sine with a smooth fall in pitch
        return glide(f0, 1, 1, p['tau'] * dk, n, g=p['g'] * (0.7 + 0.3 * h), gt=p['gt'])
    if p['kind'] == 'punch':  # the engine's own quick kick (voices.h kKick), exactly: John's pick for new songs
        x = np.sin(TAU * np.cumsum(48 + 117 * ex(t, 0.035)) / SR) * ex(t, 0.18)
        x[:n_of(0.003)] += 0.4 * rng.uniform(-1, 1, n_of(0.003))
        return x
    if p['kind'] == '909':
        body = glide(f0, [1, 2, 3], [1, 0.05, -0.04], np.array([1, 0.4, 0.3]) * p['tau'] * dk, n,
                     g=p['g'] * (0.6 + 0.4 * h), gt=p['gt'], g2=p['g2'], gt2=p['gt2'])
        click = lp(burst(rng, n, 0.0012), 7000) * 0.3 + lp((t < 0.0004) * 1.0, 4000) * 1.2
        return sat(body + click * h, p['drive'])
    R = np.array([1, 1.47, 1.93, 2.42, 2.9, 3.4])
    A = np.array([1, 0.55, 0.35, 0.22, 0.15, 0.1]) * hitlp(R * f0, p['fc'] * (0.4 + 0.6 * h)) * rng.uniform(0.85, 1.15, 6)
    A[0] = 1
    body = glide(f0, R, A, p['tau'] * dk * np.array([1, 0.45, 0.32, 0.24, 0.19, 0.15]), n, g=p['g'] * h, gt=p['gt'])
    knock = reson(burst(rng, n, 0.006), p['knock'], 2) * p['knock_amt']
    beat = hp(burst(rng, n, p['click_tau']), p['click_hp'])
    beat = beat + reson(beat, p['click_res'], 1.5)
    return sat(body + knock + beat * p['click'] * h ** 1.5, p['drive'])


def snare(p, rng, h, n):
    t = tax(n)
    dt, dk = jit(rng)
    f0 = p['f0'] * dt
    if p['kind'] == '909':
        tone = glide(f0, [1, 1.78], [1, 0.55], [p['tau'], p['tau'] * 0.7], n, g=0.25 * h, gt=0.006)
        snap = lp(hp(noise(rng, n), 1800), 9000) * ex(t, p['snap'] * dk)
        return sat(tone + snap * p['wire'] * (0.6 + 0.4 * h), 1.3)
    head = membrane(rng, f0, h, n, p['tau'] * dk, p['fc'], g=0.08, gt=0.008, k=14)
    follow = lp(np.abs(head), 60)  # the wires rattle with the head's motion
    follow /= follow.max() + 1e-9
    w_env = (1 - ex(t, 0.0015)) * (0.5 * ex(t, 0.035) + 0.5 * ex(t, p['wtau'] * dk))
    wires = lp(hp(noise(rng, n), p['whp']), p['wlp']) * w_env * (0.55 + 0.45 * follow)
    wires = wires + 0.6 * reson(wires, p['wres'], 1.2)
    stick = hp(burst(rng, n, 0.0005), 2500)
    shell = reson(burst(rng, n, 0.004), p['shell'], 6)
    x = head + p['wire'] * (0.75 + 0.25 * h) * wires + 0.35 * stick * h ** 1.5 + 0.3 * shell
    return sat(x, p['drive'])


def clap(p, rng, h, n):
    k = p['kind']
    if k in ('808', '909'):  # a few quick bursts and a tail, through one band-pass
        x = sum(burst(rng, n, p['btau'], at) for at in p['at']) + burst(rng, n, p['tail'], p['at'][-1] + 0.01) * 0.8
        x = bp(x, p['lo'] * (0.93 + 0.1 * h), p['hi'] * (0.93 + 0.1 * h))
        return x if k == '808' else sat(x * 1.5, 1.2)
    x = np.zeros(n)
    for _ in range(p['people']):  # every pair of hands: its own pitch, timing and a micro double-strike
        at = abs(rng.normal(0, p['spread'])) if p['people'] > 1 else 0.0
        fc = rng.uniform(p['flo'], p['fhi']) * (0.92 + 0.12 * h)
        tau = rng.uniform(0.003, 0.007)
        one = burst(rng, n, tau, at) + 0.5 * burst(rng, n, tau * 0.6, at + rng.uniform(0.0008, 0.0016))
        x += reson(one, fc, rng.uniform(2, 4)) * rng.uniform(0.45, 1)
    return hp(x, 400) / np.sqrt(p['people'])


def rimshot(p, rng, h, n):
    t = tax(n)
    if p['kind'] == '808':  # two short pure tones
        return np.sin(TAU * p['f1'] * t) * ex(t, 0.007) + 0.6 * np.sin(TAU * p['f2'] * t) * ex(t, 0.011)
    dt, _ = jit(rng)
    R = np.array([1, 1.52, 2.11, 2.68, 3.4, 4.3])
    rim = bank(p['rim'] * R * dt, p['rtau'] * np.array([1, 0.8, 0.6, 0.5, 0.4, 0.3]),
               np.array([1, 0.7, 0.5, 0.35, 0.25, 0.2]) * rng.uniform(0.8, 1.2, 6), n, rng.uniform(0, TAU, 6))
    crack = bp(burst(rng, n, 0.002), 900, 7000)
    return 0.8 * snare({**p, 'fc': p['fc'] * 1.5}, rng, h, n) + (0.5 * rim + 0.8 * crack) * h ** 1.2


def sidestick(p, rng, h, n):
    dt, dk = jit(rng)
    click = hp(burst(rng, n, 0.0004), 2500)
    if p['kind'] == '909':
        return bank(p['f'] * np.array([1, 2.06, 2.98]), [0.012, 0.008, 0.006], [1, 0.5, 0.3], n) + 0.4 * click * h
    R = np.array([1, 1.63, 2.4, 3.3])
    tok = bank(p['f'] * R * dt, p['tau'] * dk * np.array([1, 0.7, 0.5, 0.4]),
               np.array([1, 0.55, 0.35, 0.2]) * rng.uniform(0.85, 1.15, 4), n, rng.uniform(0, TAU, 4))
    head = glide(p['head'] * dt, [1, 1.59, 2.14], [1, 0.5, 0.3], [0.05, 0.035, 0.025], n) * 0.35
    buzz = lp(hp(noise(rng, n), 2000), 8000) * ex(tax(n), 0.03) * 0.05
    return tok + head + buzz + 1.2 * click * h ** 1.3


METAL_808 = np.array([205.3, 304.4, 369.6, 522.7, 540.0, 800.0])


def six_bit(x):
    """The 909 kept its cymbals as 6-bit samples: that grit is part of the sound."""
    x = x / (np.abs(x).max() + 1e-12)
    return np.round(x * 31) / 31


def partial_cloud(rng, n, K, flo, fhi, fc, w, tau, texp=0.3, low=0.0, flow=700, bright=12000, dens=0.85, spread=0.32,
                  attack=0.0, atau=0.08):
    """Many inharmonic modes (a cymbal's metal): log-spread, a spectral hump at fc, highs decaying first.
    `attack` adds a second, short-lived set: the loud splash right after the hit that the long ring grows out of."""
    def modes(k, t0):
        f = flo * (fhi / flo) ** (rng.random(k) ** dens)
        amp = np.exp(-0.5 * (np.log2(f / fc) / w) ** 2) + low * np.exp(-0.5 * (np.log2(f / flow) / 0.7) ** 2)
        amp *= rng.rayleigh(1, k) * hitlp(f, bright) ** 2 / np.sqrt(k)
        return f, amp, t0 * (f / 1000) ** (-texp) * np.exp(rng.normal(0, spread, k))
    f, amp, taus = modes(K, tau)
    if attack:
        fa, aa, ta = modes(K // 2, atau)
        f, amp, taus = np.concatenate([f, fa]), np.concatenate([amp, aa * attack]), np.concatenate([taus, ta])
    return bank(f, taus, amp, n, rng.uniform(0, TAU, len(f)))


def hat(p, rng, h, n):
    t = tax(n)
    dt, dk = jit(rng)
    if p['kind'] == '808':  # six alias-free square oscillators, band-passed, a smooth decay
        x = hp(bp(squares(METAL_808, n), 6500, 13000), 6000) * ex(t, p['tau'])
        return x * (1 - ex(t, 0.0002))
    if p['kind'] == '909':
        src = partial_cloud(rng, n, 300, 3000, 18000, 9500, 1.0, 10.0, texp=0.0) + 0.3 * hp(squares(METAL_808 * 1.3, n), 5000)
        return lp(hp(six_bit(src), 5000) * ex(t, p['tau'] * dk) * (1 - ex(t, 0.0003)), 16000)
    x = partial_cloud(rng, n, 500, p.get('flo', 300), p.get('fhi', 18000), p['fc'], p.get('w', 1.1), p['tau'] * dk,
                      low=p.get('low', 0.4), bright=5000 + 9000 * h, attack=p.get('attack', 0.0) * h,
                      atau=p.get('tau', 0.1) * 0.12) * p.get('metal', 1.0)
    sizzle = hp(noise(rng, n), 7000) * ex(t, p['tau'] * 0.8 * dk) * p.get('sizzle', 0.2)
    if p.get('rattle'):  # loose plates beating against each other
        am = lp(noise(rng, n), 35)
        sizzle *= 1 + p['rattle'] * am / (am.std() + 1e-9)
    tick = hp(burst(rng, n, 0.0006), 4000) * 0.7 * h
    chick = bp(burst(rng, n, p.get('chick_tau', 0.006)), 220, p.get('chick_hi', 1500)) * p.get('chick', 0.8)
    return x + sizzle + tick + chick


def cymbal(p, rng, h, n):
    t = tax(n)
    dt, dk = jit(rng)
    if p.get('kind') == '808':  # the 808 cymbal: the metal oscillators through two bands with their own decays
        src = squares(METAL_808, n)
        x = bp(src, 3000, 4000) * ex(t, p['tau']) + 0.8 * hp(bp(src, 6500, 7800), 5000) * ex(t, p['tau'] * 0.5)
        return x * (1 - ex(t, 0.0003))
    x = partial_cloud(rng, n, p.get('K', 1200), p.get('flo', 300) * dt, p.get('fhi', 19000), p['fc'], p.get('w', 1.4),
                      p['tau'] * dk, texp=p.get('texp', 0.5), low=p.get('low', 0.3), flow=p.get('flow', 600),
                      bright=p.get('bright', 8000) * (0.35 + 0.65 * h), attack=p.get('attack', 2.5) * h, atau=p.get('atau', 0.08))
    if p.get('bloom'):  # high partials swell a moment after the hit as energy spreads up through the metal
        x = x + hp(x, 3000) * p['bloom'] * h * (1 - ex(t, p.get('brise', 0.03))) * ex(t, p.get('bfall', 0.5))
    if p.get('ping'):  # ride: the stick's ping, a set of brighter, cleaner modes
        k = 40
        f = 2000 * (6.0 ** rng.random(k)) * dt
        x = x + p['ping'] * bank(f, p.get('ptau', 0.45) * np.exp(rng.normal(0, 0.3, k)),
                                 rng.rayleigh(1, k) / np.sqrt(k), n, rng.uniform(0, TAU, k))
    if p.get('bell'):  # the cup: a few strong bell modes that ring long
        R = np.array([1, 2.32, 3.1, 4.0, 5.35, 6.8, 8.3])
        x = x * p.get('cloud', 0.35) + p['bell_amt'] * bank(p['bell'] * R * dt, p['btau'] * dk / R ** 0.4,
                                                            np.array([0.5, 0.9, 1.0, 0.9, 0.7, 0.5, 0.35]) * hitlp(p['bell'] * R, 4000 + 8000 * h),
                                                            n, rng.uniform(0, TAU, 7))
    if p.get('trash'):  # china: the bent edge buzzes, an uneven, noisy distortion of the metal
        y = x / (np.abs(x).max() + 1e-12)
        x = hp(np.tanh(p['trash'] * (y + 0.2)) - np.tanh(p['trash'] * 0.2), 250)
    if p.get('wash'):
        x = x + bp(noise(rng, n), 3000, 15000) * (1 - ex(t, 0.02)) * ex(t, p['tau'] * 0.5 * dk) * p['wash']
    if p.get('quantize'):
        x = six_bit(x) * ex(t, 4.0)
    tick = hp(burst(rng, n, 0.0008), 3000) * p.get('tick', 0.5) * h
    return x + tick


TOM_F0 = {'tom-high': 185.0, 'tom-mid': 147.0, 'tom-low': 117.0, 'tom-floor': 87.0}


def tom(p, rng, h, n):
    t = tax(n)
    dt, dk = jit(rng)
    f0 = TOM_F0[p['slug']] * p['tune'] * dt
    size = (185 / f0) ** 0.5  # bigger drums ring longer
    if p['kind'] == '808':  # a pure sine that bends down a little
        return glide(f0, 1, 1, p['tau'] * size * dk, n, g=0.22 * (0.6 + 0.4 * h), gt=0.06)
    if p['kind'] == 'simmons':  # the 80s "pew": a fast sweep down, with a breath of noise
        body = glide(f0, 1, 1, p['tau'] * size * dk, n, g=1.4 * (0.5 + 0.5 * h), gt=0.05)
        return body + bp(noise(rng, n), f0 * 2, f0 * 8) * ex(t, 0.03) * 0.3
    head = membrane(rng, f0, h, n, p['tau'] * size * dk, p['fc'], g=p['g'], gt=0.04, k=12, texp=0.7, edge=0.6)
    stick = hp(burst(rng, n, 0.0007), 1500) * 0.8 * h ** 1.5
    shell = reson(burst(rng, n, 0.006), f0 * 2.6, 5) * 0.25
    return sat(head + stick + shell, p.get('drive', 1.15))


def tambourine(p, rng, h, n):
    t = tax(n)
    m = n_of(0.3)
    out = np.zeros(n)
    for _ in range(p['jingles']):  # each pair of jingles: a little cymbal, hit, then rattling as it settles
        K = 50
        f = 4000 * (18000 / 4000) ** rng.random(K) * p['pitch']
        ir = bank(f, 0.03 + 0.1 * rng.random(K) * p.get('ring', 1.0), rng.rayleigh(1, K) * hitlp(f, 7000 + 9000 * h) / np.sqrt(K),
                  m, rng.uniform(0, TAU, K))
        hits = np.zeros(n)
        t0 = abs(rng.normal(0, p['spread']))
        hits[n_of(t0)] += 1
        for _ in range(rng.poisson(p['rattles'])):
            tr = t0 + rng.exponential(p['rlen'])
            if tr < n / SR - 0.01:
                hits[n_of(tr)] += rng.uniform(0.1, 0.5) * np.exp(-(tr - t0) / p['rlen'])
        out += fftconvolve(hits, ir)[:n]
    frame = reson(burst(rng, n, 0.004), p['frame'], 4) * p['frame_amt']
    return out + frame


def cowbell(p, rng, h, n):
    t = tax(n)
    if p['kind'] == '808':  # 540 and 800 Hz alias-free squares, two-stage decay
        x = bp(squares([540.0, 800.0], n), 400, 3200)
        return x * (0.6 * ex(t, 0.012) + 0.4 * ex(t, 0.11)) * (1 - ex(t, 0.0003))
    dt, dk = jit(rng)
    R = np.array([1, 1.46, 2.08, 2.71, 3.52, 4.38, 5.2])
    x = bank(p['f0'] * R * dt, p['tau'] * dk * np.array([1, 0.8, 0.6, 0.5, 0.4, 0.35, 0.3]),
             np.array([1, 0.8, 0.5, 0.45, 0.3, 0.25, 0.2]) * hitlp(p['f0'] * R, 2500 + 6000 * h) * rng.uniform(0.85, 1.15, 7),
             n, rng.uniform(0, TAU, 7))
    stick = hp(burst(rng, n, 0.0005), 3000) * 0.4 * h
    return sat(x * 1.3 + stick, 1.3)


def hand(p, rng, h, n):
    """Congas and bongos: a hand on a single head over a long shell."""
    t = tax(n)
    dt, dk = jit(rng)
    f0 = p['f0'] * dt
    if p['kind'] in ('808', 'electro'):
        return glide(f0, 1, 1, p['tau'] * dk, n, g=0.15 * (0.6 + 0.4 * h), gt=0.01)
    R = np.array([1, 1.52, 1.98, 2.44, 2.9, 3.36, 3.82, 4.3])
    A = np.array([1, 0.6, 0.45, 0.3, 0.22, 0.15, 0.12, 0.1]) * hitlp(R * f0, p['fc'] * (0.35 + 0.65 * h)) * rng.uniform(0.85, 1.15, 8)
    head = glide(f0, R, A, p['tau'] * dk / R ** 0.8, n, g=0.04 * h, gt=0.01)
    slap = hp(burst(rng, n, p.get('slap_tau', 0.003)), 1500) * p.get('slap', 0.1) * h
    palm = lp(burst(rng, n, 0.006), 600) * 0.2
    return head + slap + palm


def wood(p, rng, h, n):
    """Claves and wood blocks: a few strong modes of a hard wooden body, plus the strike."""
    t = tax(n)
    dt, dk = jit(rng)
    R = np.asarray(p['ratios'])
    if p.get('kind') == '808':
        return np.sin(TAU * p['f'] * t) * ex(t, p['tau'])
    x = bank(p['f'] * R * dt, p['tau'] * dk / R ** 0.8, np.array(p['amps']) * hitlp(p['f'] * R, 4000 + 8000 * h), n,
             rng.uniform(0, TAU, len(R)))
    return x + hp(burst(rng, n, 0.0004), 3000) * p.get('click', 0.6) * h


def particles(p, rng, h, n):
    """Shakers and cabasa: thousands of tiny collisions whose rate follows the shake, through the shell's resonances."""
    t = tax(n)
    shape = (1 - ex(t, p['rise'])) * ex(t, p['fall'])
    shape /= shape.max()
    hits = (rng.random(n) < p['rate'] * shape / SR) * rng.uniform(0.2, 1, n) * np.sqrt(shape)
    x = reson(hits, p['res'], p['q']) + p.get('res2_amt', 0.0) * reson(hits, p.get('res2', 3000), 2)
    x = hp(x, p['hp'])
    return lp(x, p['lp']) if p.get('lp') else x


def triangle(p, rng, h, n):
    """A steel bar: free-bar modes, each split into a close pair by the bends."""
    t = tax(n)
    dt, dk = jit(rng, 0.002)
    beta = np.array([4.730, 7.853, 10.996] + [(2 * k + 1) * np.pi / 2 for k in range(3, 22)])
    R = (beta / beta[0]) ** 2
    f = np.concatenate([R, R * 1.012]) * p['f0'] * dt
    amp = hitlp(f, p.get('beater', 7000) * (0.5 + 0.5 * h)) * (1 - np.exp(-f / 3000)) ** 2 * rng.rayleigh(1, len(f))
    x = bank(f, p['tau'] * dk * (f / 2000) ** -0.5 * np.exp(rng.normal(0, 0.15, len(f))), amp, n, rng.uniform(0, TAU, len(f)))
    return x + hp(burst(rng, n, 0.002), 4000) * 1.2 * h


def castanets(p, rng, h, n):
    x = np.zeros(n)
    for at, a in p['clicks']:
        b = burst(rng, n, 0.0006, at)
        x += a * (reson(b, p['f'] * rng.uniform(0.95, 1.05), 12) + 0.5 * reson(b, p['f'] * 0.38, 6))
    return x


# ---------- the 27 types x 5 choices ----------
def V(name, **p):
    return {'name': name, **p}


ROOM_S, ROOM_M, ROOM_L = (0.12, 0.4, 0.8), (0.22, 0.6, 1.0), (0.32, 0.8, 1.3)
SNARE = {
    'rock': dict(kind='ac', f0=185, tau=0.055, fc=3000, wtau=0.1, whp=1000, wlp=7000, wres=3000, wire=0.35, shell=480, drive=1.3),
    'funk': dict(kind='ac', f0=255, tau=0.04, fc=4500, wtau=0.07, whp=1500, wlp=9000, wres=4000, wire=0.3, shell=620, drive=1.4),
    'fat': dict(kind='ac', f0=150, tau=0.075, fc=2200, wtau=0.14, whp=800, wlp=6500, wres=2600, wire=0.45, shell=400, drive=1.2),
    'piccolo': dict(kind='ac', f0=330, tau=0.035, fc=6000, wtau=0.08, whp=2000, wlp=11000, wres=5000, wire=0.32, shell=800, drive=1.3),
}
TOM_VARIANTS = [
    V('Rock', kind='ac', tune=1.0, tau=0.2, fc=2500, g=0.12, room=ROOM_M, len=1.8),
    V('Dry', kind='ac', tune=1.05, tau=0.08, fc=3000, g=0.1, room=ROOM_S, len=1.0),
    V('Jazz', kind='ac', tune=1.35, tau=0.28, fc=3500, g=0.05, room=ROOM_M, len=1.8),
    V('Simmons', kind='simmons', tune=1.0, tau=0.3, len=1.5),
    V('808', kind='808', tune=1.0, tau=0.35, len=2.0),
]

TYPES = [
    ('kick', 'Kick', 36, kick, [
        V('Rock', kind='ac', f0=66, g=0.45, gt=0.015, tau=0.1, fc=1400, knock=260, knock_amt=0.8, click_tau=0.0015,
          click_hp=1500, click_res=3200, click=0.45, drive=1.4, room=(0.18, 0.5, 1.0), len=1.2),
        V('Punch', kind='punch', f0=48, len=0.7),
        V('Deep', kind='ac', f0=52, g=0.35, gt=0.02, tau=0.18, fc=900, knock=200, knock_amt=0.5, click_tau=0.003,
          click_hp=800, click_res=1800, click=0.2, drive=1.2, room=(0.22, 0.7, 1.2), len=1.6),
        V('909', kind='909', f0=52, g=2.8, gt=0.006, g2=0.5, gt2=0.045, tau=0.2, drive=1.8, len=1.0),
        V('808', kind='808', f0=49, g=0.35, gt=0.03, tau=0.55, len=2.5),
    ]),
    ('snare', 'Snare', 38, snare, [
        V('Rock', **SNARE['rock'], room=ROOM_M, len=1.3),
        V('Funk', **SNARE['funk'], room=ROOM_S, len=0.9),
        V('Fat', **SNARE['fat'], room=ROOM_L, len=1.6),
        V('Piccolo', **SNARE['piccolo'], room=(0.18, 0.5, 0.9), len=1.0),
        V('909', kind='909', f0=190, tau=0.075, snap=0.16, wire=0.9, len=0.8),
    ]),
    ('clap', 'Clap', 39, clap, [
        V('808', kind='808', at=[0, 0.0105, 0.021], btau=0.0035, tail=0.09, lo=750, hi=1600, len=0.8),
        V('Real', kind='real', people=12, spread=0.007, flo=750, fhi=1900, room=(0.35, 0.7, 1.0), len=1.2),
        V('Single', kind='real', people=1, flo=1300, fhi=1550, room=(0.2, 0.35, 0.7), len=0.6),
        V('909', kind='909', at=[0, 0.011, 0.022, 0.033], btau=0.004, tail=0.15, lo=900, hi=2800, len=0.9),
        V('Big Room', kind='real', people=16, spread=0.009, flo=750, fhi=1900, room=(0.7, 1.6, 1.6), len=2.2),
    ]),
    ('rimshot', 'Rimshot', 40, rimshot, [
        V('Rock', **SNARE['rock'], rim=1150, rtau=0.07, room=ROOM_M, len=1.2),
        V('Funk', **SNARE['funk'], rim=1350, rtau=0.05, room=ROOM_S, len=0.9),
        V('Fat', **SNARE['fat'], rim=980, rtau=0.09, room=ROOM_L, len=1.4),
        V('Piccolo', **SNARE['piccolo'], rim=1500, rtau=0.05, room=(0.18, 0.5, 0.9), len=1.0),
        V('808', kind='808', f1=1700, f2=480, len=0.3),
    ]),
    ('side-stick', 'Side Stick', 37, sidestick, [
        V('Classic', kind='ac', f=1500, tau=0.035, head=200, room=ROOM_S, len=0.7),
        V('Bright', kind='ac', f=1900, tau=0.025, head=240, room=ROOM_S, len=0.6),
        V('Warm', kind='ac', f=1150, tau=0.045, head=170, room=ROOM_M, len=0.9),
        V('Tight', kind='ac', f=1600, tau=0.018, head=220, room=(0.08, 0.35, 0.7), len=0.5),
        V('909', kind='909', f=1700, len=0.3),
    ]),
    ('closed-hat', 'Closed Hat', 42, hat, [
        V('Tight', kind='ac', fc=7000, tau=0.04, sizzle=0.2, room=ROOM_S, len=0.6),
        V('Loose', kind='ac', fc=6500, tau=0.09, sizzle=0.35, rattle=0.3, room=ROOM_S, len=0.8),
        V('Dark', kind='ac', fc=4200, w=1.2, fhi=14000, tau=0.05, room=ROOM_S, len=0.6),
        V('808', kind='808', tau=0.04, len=0.4),
        V('909', kind='909', tau=0.05, len=0.5),
    ]),
    ('pedal-hat', 'Pedal Hat', 44, hat, [
        V('Tight', kind='ac', fc=6500, tau=0.025, metal=0.35, sizzle=0.08, chick=3.0, chick_hi=800, chick_tau=0.012, room=ROOM_S, len=0.5),
        V('Splashy', kind='ac', fc=6500, tau=0.12, metal=0.6, chick=2.0, chick_hi=900, chick_tau=0.012, sizzle=0.2, rattle=0.4, room=ROOM_S, len=0.8),
        V('Dark', kind='ac', fc=4000, w=1.2, fhi=14000, tau=0.03, metal=0.35, sizzle=0.06, chick=3.2, chick_hi=700, chick_tau=0.014, room=ROOM_S, len=0.5),
        V('808', kind='808', tau=0.018, len=0.3),
        V('909', kind='909', tau=0.03, len=0.4),
    ]),
    ('open-hat', 'Open Hat', 46, hat, [
        V('Bright', kind='ac', fc=6000, fhi=16000, tau=0.55, attack=2.0, low=0.6, sizzle=0.25, rattle=0.35, room=ROOM_S, len=2.5),
        V('Loose', kind='ac', fc=5500, fhi=16000, tau=0.9, attack=2.0, low=0.6, sizzle=0.4, rattle=0.6, room=ROOM_S, len=3.0),
        V('Dark', kind='ac', fc=4200, w=1.2, fhi=14000, tau=0.7, attack=2.0, low=0.6, sizzle=0.2, rattle=0.3, room=ROOM_S, len=2.8),
        V('808', kind='808', tau=0.32, len=1.8),
        V('909', kind='909', tau=0.45, len=2.2),
    ]),
    ('crash', 'Crash', 49, cymbal, [
        V('Bright', fc=4500, w=1.5, low=0.6, flow=700, bright=10000, tau=1.0, bloom=1.2, brise=0.03, bfall=0.5, wash=0.15, room=ROOM_S, len=4.0),
        V('Dark', fc=3000, w=1.6, low=0.7, flow=500, bright=6000, tau=1.2, bloom=0.8, wash=0.1, room=ROOM_S, len=4.5),
        V('Thin', fc=5500, w=1.3, low=0.45, bright=11000, tau=0.55, bloom=1.5, brise=0.02, bfall=0.3, wash=0.15, room=ROOM_S, len=3.0),
        V('Big', flo=200, fc=4000, w=1.6, low=0.8, flow=420, bright=9000, tau=1.5, bloom=1.0, brise=0.06, bfall=0.8, wash=0.12, room=ROOM_M, len=4.5),
        V('808', kind='808', tau=0.9, len=3.5),
    ]),
    ('ride', 'Ride', 51, cymbal, [
        V('Classic', fc=4500, w=1.8, low=0.6, bright=14000, tau=1.3, bloom=0.5, brise=0.08, bfall=1.0, wash=0.1, ping=1.2, ptau=0.5, tick=0.7, room=ROOM_S, len=4.0),
        V('Dark Jazz', fc=3000, w=1.8, low=0.8, flow=500, bright=8000, tau=1.7, bloom=0.9, brise=0.1, bfall=1.2, wash=0.12, ping=0.6, ptau=0.45, tick=0.6, room=ROOM_S, len=4.5),
        V('Dry', fc=4500, w=1.7, low=0.5, bright=14000, tau=0.8, bloom=0.2, ping=1.5, ptau=0.35, tick=0.9, room=ROOM_S, len=3.0),
        V('Big', fc=5000, w=1.8, low=0.6, bright=15000, tau=1.4, bloom=0.8, brise=0.06, bfall=1.0, wash=0.2, ping=1.0, ptau=0.5, tick=0.7, room=ROOM_M, len=4.5),
        V('909', fc=8000, w=1.0, low=0.0, flo=2000, tau=0.9, texp=0.1, quantize=True, ping=0.6, ptau=0.4, tick=0.3, len=3.5),
    ]),
    ('china', 'China', 52, cymbal, [
        V('Classic', fc=2800, w=1.4, low=0.5, tau=0.6, texp=0.3, trash=2.0, bloom=1.0, wash=0.25, room=ROOM_S, len=3.5),
        V('Trashy', fc=2400, w=1.4, low=0.5, tau=0.55, trash=3.5, bloom=1.0, wash=0.3, room=ROOM_S, len=3.0),
        V('Small', fc=4000, w=1.3, low=0.3, tau=0.55, trash=2.2, bloom=1.2, wash=0.2, room=ROOM_S, len=2.5),
        V('Dark', fc=2000, w=1.5, low=0.6, flow=500, tau=0.75, trash=1.8, bloom=0.8, wash=0.2, room=ROOM_S, len=3.5),
        V('Big', flo=180, fc=2500, w=1.6, low=0.6, flow=420, tau=0.9, trash=2.5, bloom=1.0, wash=0.25, room=ROOM_M, len=4.0),
    ]),
    ('ride-bell', 'Ride Bell', 53, cymbal, [
        V('Classic', fc=4500, w=1.5, tau=1.2, bell=760, bell_amt=1.0, btau=0.9, cloud=0.35, tick=0.6, room=ROOM_S, len=3.0),
        V('Bright', fc=5500, w=1.4, tau=1.0, bell=1020, bell_amt=1.0, btau=0.8, cloud=0.3, tick=0.7, room=ROOM_S, len=2.8),
        V('Dark', fc=3000, w=1.5, tau=1.4, bell=610, bell_amt=1.0, btau=1.0, cloud=0.35, tick=0.5, room=ROOM_S, len=3.2),
        V('Heavy', fc=4000, w=1.5, tau=1.6, bell=690, bell_amt=1.2, btau=1.3, cloud=0.5, tick=0.7, room=ROOM_M, len=3.5),
        V('Small', fc=6000, w=1.3, tau=0.8, bell=1250, bell_amt=1.0, btau=0.6, cloud=0.25, tick=0.6, room=ROOM_S, len=2.2),
    ]),
    ('splash', 'Splash', 55, cymbal, [
        V('8 inch', flo=600, fc=7500, w=1.2, tau=0.35, bloom=1.2, brise=0.015, bfall=0.2, room=ROOM_S, len=2.0),
        V('10 inch', flo=500, fc=6500, w=1.3, tau=0.5, bloom=1.2, brise=0.02, bfall=0.25, room=ROOM_S, len=2.2),
        V('12 inch Dark', flo=400, fc=4500, w=1.4, tau=0.7, bloom=1.0, brise=0.02, bfall=0.3, room=ROOM_S, len=2.5),
        V('Bright', flo=900, fc=9000, w=1.1, tau=0.25, bloom=1.3, brise=0.012, bfall=0.15, room=ROOM_S, len=1.5),
        V('China Splash', flo=500, fc=4000, w=1.3, tau=0.4, trash=2.2, bloom=1.0, room=ROOM_S, len=2.0),
    ]),
    *[(slug, name, note, tom, [{**v, 'slug': slug} for v in TOM_VARIANTS])
      for slug, name, note in (('tom-high', 'High Tom', 50), ('tom-mid', 'Mid Tom', 47), ('tom-low', 'Low Tom', 45),
                               ('tom-floor', 'Floor Tom', 43))],
    ('tambourine', 'Tambourine', 54, tambourine, [
        V('Bright', jingles=10, spread=0.003, rattles=5, rlen=0.05, pitch=1.0, frame=420, frame_amt=0.2, room=ROOM_S, len=0.9),
        V('Shake', jingles=10, spread=0.03, rattles=14, rlen=0.1, pitch=1.0, frame=420, frame_amt=0.1, room=ROOM_S, len=1.1),
        V('Headed', jingles=8, spread=0.003, rattles=5, rlen=0.05, pitch=0.95, frame=230, frame_amt=0.8, room=ROOM_S, len=0.9),
        V('Dark', jingles=10, spread=0.004, rattles=6, rlen=0.06, pitch=0.75, frame=380, frame_amt=0.2, room=ROOM_S, len=0.9),
        V('Light', jingles=6, spread=0.002, rattles=3, rlen=0.04, pitch=1.15, ring=0.7, frame=500, frame_amt=0.1, room=ROOM_S, len=0.7),
    ]),
    ('cowbell', 'Cowbell', 56, cowbell, [
        V('Classic', kind='ac', f0=545, tau=0.1, room=ROOM_S, len=0.7),
        V('High', kind='ac', f0=800, tau=0.08, room=ROOM_S, len=0.6),
        V('Muted', kind='ac', f0=560, tau=0.035, room=ROOM_S, len=0.4),
        V('Big', kind='ac', f0=420, tau=0.15, room=ROOM_S, len=0.9),
        V('808', kind='808', len=0.8),
    ]),
    ('conga', 'Conga', 63, hand, [
        V('Open', kind='ac', f0=330, tau=0.2, fc=1800, room=ROOM_S, len=1.2),
        V('Slap', kind='ac', f0=340, tau=0.12, fc=5000, slap=0.8, slap_tau=0.004, room=ROOM_S, len=0.8),
        V('Muted', kind='ac', f0=330, tau=0.05, fc=1200, room=ROOM_S, len=0.5),
        V('Tumba', kind='ac', f0=205, tau=0.28, fc=1500, room=ROOM_S, len=1.4),
        V('808', kind='808', f0=370, tau=0.15, len=0.8),
    ]),
    ('bongo', 'Bongo', 60, hand, [
        V('Macho', kind='ac', f0=480, tau=0.1, fc=2500, room=ROOM_S, len=0.8),
        V('Hembra', kind='ac', f0=345, tau=0.13, fc=2200, room=ROOM_S, len=0.9),
        V('Slap', kind='ac', f0=490, tau=0.08, fc=6000, slap=0.7, slap_tau=0.003, room=ROOM_S, len=0.6),
        V('Muted', kind='ac', f0=480, tau=0.04, fc=1500, room=ROOM_S, len=0.4),
        V('Electro', kind='electro', f0=520, tau=0.09, len=0.5),
    ]),
    ('clave', 'Clave', 75, wood, [
        V('Classic', f=2450, tau=0.055, ratios=[1, 2.71, 5.2], amps=[1, 0.15, 0.06], room=ROOM_S, len=0.6),
        V('Low', f=1900, tau=0.065, ratios=[1, 2.71, 5.2], amps=[1, 0.15, 0.06], room=ROOM_S, len=0.6),
        V('Bright', f=2900, tau=0.045, ratios=[1, 2.71, 5.2], amps=[1, 0.18, 0.08], room=ROOM_S, len=0.5),
        V('Dry', f=2500, tau=0.025, ratios=[1, 2.71, 5.2], amps=[1, 0.15, 0.06], room=(0.06, 0.3, 0.6), len=0.4),
        V('808', kind='808', f=2450, tau=0.018, ratios=[1], amps=[1], len=0.25),
    ]),
    ('wood-block', 'Wood Block', 76, wood, [
        V('High', f=1250, tau=0.045, ratios=[1, 2.4, 3.9], amps=[1, 0.35, 0.15], room=ROOM_S, len=0.6),
        V('Low', f=850, tau=0.055, ratios=[1, 2.4, 3.9], amps=[1, 0.35, 0.15], room=ROOM_S, len=0.6),
        V('Temple', f=620, tau=0.12, ratios=[1, 1.95, 3.1], amps=[1, 0.3, 0.1], click=0.15, room=ROOM_S, len=0.9),
        V('Dry', f=1100, tau=0.02, ratios=[1, 2.4, 3.9], amps=[1, 0.35, 0.15], room=(0.06, 0.3, 0.6), len=0.4),
        V('Jam Block', f=1750, tau=0.035, ratios=[1, 2.05, 3.6], amps=[1, 0.4, 0.2], click=0.5, room=ROOM_S, len=0.5),
    ]),
    ('shaker', 'Shaker', 70, particles, [
        V('Egg', rate=4000, rise=0.012, fall=0.045, res=5500, q=1.0, hp=2500, room=ROOM_S, len=0.5),
        V('Maracas', rate=3000, rise=0.02, fall=0.06, res=3200, q=1.2, hp=1500, res2=6000, res2_amt=0.5, room=ROOM_S, len=0.6),
        V('Long', rate=3500, rise=0.15, fall=0.22, res=5000, q=1.0, hp=2500, room=ROOM_S, len=1.3),
        V('Soft', rate=2000, rise=0.02, fall=0.06, res=3500, q=0.8, hp=1500, lp=7000, room=ROOM_S, len=0.6),
        V('Big', rate=6000, rise=0.03, fall=0.12, res=2800, q=1.0, hp=1200, res2=5500, res2_amt=0.6, room=ROOM_S, len=0.9),
    ]),
    ('cabasa', 'Cabasa', 69, particles, [
        V('Classic', rate=9000, rise=0.004, fall=0.03, res=7000, q=0.6, hp=5000, room=ROOM_S, len=0.4),
        V('Long', rate=9000, rise=0.05, fall=0.12, res=7000, q=0.6, hp=5000, room=ROOM_S, len=0.8),
        V('Bright', rate=9000, rise=0.004, fall=0.035, res=9000, q=0.6, hp=6000, room=ROOM_S, len=0.4),
        V('Soft', rate=5000, rise=0.006, fall=0.035, res=5500, q=0.7, hp=4000, lp=10000, room=ROOM_S, len=0.4),
        V('Dark', rate=8000, rise=0.005, fall=0.04, res=4200, q=0.7, hp=2500, room=ROOM_S, len=0.45),
    ]),
    ('triangle', 'Triangle', 81, triangle, [
        V('Classic', f0=430, tau=0.6, room=ROOM_S, len=3.0),
        V('Small', f0=620, tau=0.45, room=ROOM_S, len=2.5),
        V('Large', f0=330, tau=0.8, room=ROOM_S, len=3.5),
        V('Muted', f0=430, tau=0.08, room=ROOM_S, len=0.6),
        V('Orchestral', f0=390, tau=1.0, beater=4500, room=ROOM_M, len=4.0),
    ]),
    ('castanets', 'Castanets', 85, castanets, [
        V('Single', f=2600, clicks=[(0, 1.0)], room=ROOM_S, len=0.4),
        V('Double', f=2600, clicks=[(0, 0.7), (0.055, 1.0)], room=ROOM_S, len=0.5),
        V('Roll', f=2600, clicks=[(0, 0.5), (0.022, 0.55), (0.044, 0.6), (0.066, 0.65), (0.1, 1.0)], room=ROOM_S, len=0.6),
        V('Dark', f=1900, clicks=[(0, 1.0)], room=ROOM_S, len=0.4),
        V('Bright', f=3300, clicks=[(0, 1.0)], room=ROOM_S, len=0.4),
    ]),
]


def index():
    return [{'id': f'drum-{slug}-{i + 1}', 'dir': f'{slug}-{i + 1}', 'name': f'{name} {i + 1} · {v["name"]}', 'note': note}
            for slug, name, note, _, vs in TYPES for i, v in enumerate(vs)]


# ---------- rendering ----------
def render(slug, i, layer, rr):
    _, _, _, make, vs = next(t for t in TYPES if t[0] == slug)
    p = vs[i]
    seed = zlib.crc32(f'{slug}-{i}-{layer}-{rr}'.encode())
    rng = np.random.default_rng(seed)
    h = min(1.0, LAYERS[layer] * (1 + rng.normal(0, 0.03)))
    n = n_of(p['len'])
    dry = hp(make(p, rng, h, n), 20) * h  # harder hits are louder
    fade = n_of(min(0.3, p['len'] * 0.15))
    dry[-fade:] *= np.linspace(1, 0, fade) ** 2
    out = np.vstack([dry, dry])
    if p.get('room'):
        wet, rt, size = p['room']
        ir = room_ir(rt, size, zlib.crc32(f'{slug}-{i}'.encode()))  # one room per sound
        for ch in range(2):
            out[ch] += wet * fftconvolve(dry, ir[ch])[:n]
    return out


def job(args):
    out_dir, slug, i = args
    d = Path(out_dir) / f'{slug}-{i + 1}'
    d.mkdir(parents=True, exist_ok=True)
    takes = {(l, r): render(slug, i, l, r) for l in range(len(LAYERS)) for r in range(RRS)}
    peak = max(np.abs(x).max() for x in takes.values())
    assert peak > 1e-3 and all(np.isfinite(x).all() for x in takes.values()), f'{d.name} came out silent or broken'
    for (l, r), x in takes.items():  # one gain for the whole sound keeps soft layers soft
        wavfile.write(d / f'{slug}-{i + 1}_v{l + 1}_rr{r + 1}.wav', SR, (x * 0.89 / peak).T.astype(np.float32))
    return d.name


def main():
    args = sys.argv[1:]
    if not args:
        sys.exit(__doc__)
    if args[0] == '--list':
        print(json.dumps(index()))
        return
    only = set(args[1:])
    unknown = only - {t[0] for t in TYPES}
    if unknown:
        sys.exit(f'Unknown drum type(s): {", ".join(sorted(unknown))}')
    jobs = [(args[0], slug, i) for slug, _, _, _, vs in TYPES if not only or slug in only for i in range(len(vs))]
    with Pool() as pool:
        for k, name in enumerate(pool.imap_unordered(job, jobs), 1):
            print(f'  {k}/{len(jobs)} {name}', flush=True)


if __name__ == '__main__':
    main()
