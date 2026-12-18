"""Generates every Twenty One sound effect as an mp3 (names match SOUND_FILES in script.js).
Run: python3 gen.py OUT_DIR
Everything is synthesized from scratch (tones, filtered noise, sweeps), so there are no
licenses to worry about. To replace one, drop an mp3 with the same name into sounds/."""
import sys, os, subprocess, tempfile
import numpy as np
from scipy import signal
from scipy.io import wavfile

SR = 44100
rng = np.random.default_rng(21)

# ---------- building blocks ----------
def T(d): return np.arange(int(SR * d)) / SR
def pad(x, d): return np.concatenate([x, np.zeros(max(0, int(SR * d) - len(x)))])
def place(buf, x, at):
    i = int(SR * at); end = min(len(buf), i + len(x)); buf[i:end] += x[:end - i]; return buf
def mix(*xs):
    n = max(len(x) for x in xs); out = np.zeros(n)
    for x in xs: out[:len(x)] += x
    return out
def noise(d): return rng.uniform(-1, 1, int(SR * d))
def brown(d):
    x = np.cumsum(rng.normal(0, 1, int(SR * d))); x = signal.detrend(x)
    return x / (np.max(np.abs(x)) + 1e-9)
def sos(kind, f, order=2):
    return signal.butter(order, f, btype=kind, fs=SR, output='sos')
def lp(x, f, o=2): return signal.sosfilt(sos('lowpass', f, o), x)
def hp(x, f, o=2): return signal.sosfilt(sos('highpass', f, o), x)
def bp(x, lo, hi, o=2): return signal.sosfilt(sos('bandpass', [lo, hi], o), x)
def decay(d, k, attack=0.002):
    t = T(d); e = np.exp(-t * k)
    a = np.minimum(1, t / max(attack, 1e-4)); return e * a
def adsr(d, a=0.01, dk=0.1, s=0.6, r=0.2):
    n = int(SR * d); e = np.zeros(n); t = T(d)
    for i, tt in enumerate(t):
        if tt < a: e[i] = tt / a
        elif tt < a + dk: e[i] = 1 - (1 - s) * (tt - a) / dk
        elif tt < d - r: e[i] = s
        else: e[i] = s * max(0, (d - tt) / r)
    return e
def sweep_phase(f0, f1, d, curve='exp'):
    t = T(d)
    f = f0 * (f1 / f0) ** (t / d) if curve == 'exp' else f0 + (f1 - f0) * t / d
    return 2 * np.pi * np.cumsum(f) / SR
def sine(f, d): return np.sin(2 * np.pi * f * T(d))
def saw(f, d, harm=12):
    t = T(d); return sum(((-1) ** (k + 1)) * np.sin(2 * np.pi * f * k * t) / k for k in range(1, harm + 1)) * 0.6
def square(f, d, harm=9):
    t = T(d); return sum(np.sin(2 * np.pi * f * k * t) / k for k in range(1, harm + 1, 2)) * 0.8
def bell(f, d, k=6, bright=1.0):
    """Struck bell / chime: FM with inharmonic partials."""
    t = T(d); mod = np.sin(2 * np.pi * f * 1.4 * t) * bright * np.exp(-t * k * 1.5)
    return (np.sin(2 * np.pi * f * t + 2.2 * mod) + 0.3 * np.sin(2 * np.pi * f * 2.76 * t) * np.exp(-t * k * 2)) * decay(d, k, 0.002)
def thump(f0, f1, d, k=18):
    return np.sin(sweep_phase(f0, f1, d)) * decay(d, k, 0.001)
def crackle(d, density=300, lo=1500, hi=9000):
    x = np.zeros(int(SR * d)); n = int(density * d)
    for _ in range(n):
        i = rng.integers(0, len(x) - 200); L = rng.integers(20, 160)
        x[i:i + L] += rng.uniform(-1, 1, L) * np.exp(-np.arange(L) / (L / 4)) * rng.uniform(0.3, 1)
    return bp(x, lo, hi)
def room(x, size=0.25, mix=0.18):
    """Small plate-ish reverb from a decaying noise impulse response."""
    L = int(SR * size); ir = rng.normal(0, 1, L) * np.exp(-np.arange(L) / (L / 5)); ir = lp(ir, 6000)
    dry = np.concatenate([x, np.zeros(L)])
    wet = np.zeros(len(dry)); c = signal.fftconvolve(x, ir); wet[:min(len(c), len(dry))] = c[:len(dry)]
    wet /= (np.max(np.abs(wet)) + 1e-9)
    return dry * (1 - mix) + wet * mix * np.max(np.abs(x))
def softclip(x, drive=2.0): return np.tanh(x * drive) / np.tanh(drive)
def fades(x, fi=0.002, fo=0.01):
    a, b = int(SR * fi), int(SR * fo)
    if a: x[:a] *= np.linspace(0, 1, a)
    if b: x[-b:] *= np.linspace(1, 0, b)
    return x
def norm(x, peak=0.89):
    m = np.max(np.abs(x)); return x * (peak / m) if m > 0 else x
def trim(x, thresh=1e-4):
    idx = np.where(np.abs(x) > thresh)[0]
    return x[:idx[-1] + int(SR * 0.01)] if len(idx) else x

def swoosh(d, f0, f1, q=0.7):
    n = noise(d); out = np.zeros_like(n); zi = None
    f = np.geomspace(f0, f1, len(n))
    for i in range(0, len(n), 256):
        fc = f[i]; s = sos('bandpass', [fc * q, min(fc / q, 20000)])
        out[i:i + 256], zi = signal.sosfilt(s, n[i:i + 256], zi=zi if zi is not None else signal.sosfilt_zi(s) * 0)
    return out * np.sin(np.pi * T(d) / d) ** 1.2

# ---------- the sounds ----------
S = {}

def click():
    x = hp(noise(0.006), 2500) * decay(0.006, 600) * 0.7
    x = pad(x, 0.05) + bell(2100, 0.05, 90, 0.3) * 0.35
    return x
S['click'] = click

def invalid():
    x = np.zeros(int(SR * 0.32))
    place(x, lp(square(196, 0.11), 2200) * adsr(0.11, 0.004, 0.02, 0.8, 0.03), 0)
    place(x, lp(square(147, 0.15), 2000) * adsr(0.15, 0.004, 0.02, 0.8, 0.06), 0.13)
    return x * 0.8
S['invalid'] = invalid

def toggle():
    x = np.zeros(int(SR * 0.12))
    place(x, sine(740, 0.045) * decay(0.045, 70), 0)
    place(x, sine(1110, 0.06) * decay(0.06, 60), 0.035)
    return x + pad(hp(noise(0.004), 3000) * 0.3, 0.12)
S['toggle'] = toggle

def screen_transition():
    up = swoosh(0.28, 300, 3200); down = swoosh(0.3, 3200, 700)
    x = np.zeros(int(SR * 0.52)); place(x, up * 0.9, 0); place(x, down * 0.7, 0.2)
    return x
S['screenTransition'] = screen_transition

def card_slide(d=0.11, bright=1.0):
    n = noise(d); x = bp(n, 1800 * bright, 7500)
    env = np.minimum(1, T(d) / (d * 0.35)) * np.exp(-np.maximum(0, T(d) - d * 0.35) * 45)
    return x * env
def card_snap(level=1.0):
    return mix(hp(noise(0.008), 1200) * decay(0.008, 500), thump(260, 150, 0.04, 70) * 0.5) * level
def card_deal():
    x = np.zeros(int(SR * 0.17))
    place(x, card_slide(0.1) * 0.8, 0); place(x, card_snap(0.9), 0.095)
    return x
S['cardDeal'] = card_deal

def card_hit():
    x = np.zeros(int(SR * 0.24))
    place(x, card_slide(0.09, 1.1) * 0.7, 0); place(x, card_snap(0.8), 0.085)
    place(x, card_snap(1.0) * 1.1, 0.14)   # flip over
    return x
S['cardHit'] = card_hit

def bust():
    d = 0.75; x = np.zeros(int(SR * d))
    place(x, thump(120, 45, 0.35, 9) * 0.9, 0)
    wah = lp(saw(1, 0.6, 1) * 0, 1000)   # placeholder for shape
    ph = sweep_phase(330, 110, 0.6)
    tone = sum(np.sin(ph * k) / k for k in range(1, 8)) * 0.5
    tone = lp(tone, 1400) * adsr(0.6, 0.02, 0.1, 0.7, 0.3)
    place(x, tone * 0.7, 0.05)
    place(x, crackle(0.25, 200, 800, 5000) * 0.3, 0)
    return x
S['bust'] = bust

def stand():
    x = np.zeros(int(SR * 0.35))
    knock = mix(thump(160, 90, 0.16, 26), lp(noise(0.02), 2500) * decay(0.02, 180) * 0.5)
    place(x, knock, 0); place(x, knock * 0.75, 0.12)
    return room(x, 0.15, 0.12)
S['stand'] = stand

def target_change():
    x = np.zeros(int(SR * 0.7))
    for i, f in enumerate([660, 880, 1320, 1760]):
        place(x, bell(f, 0.5, 8, 0.8) * (0.8 - i * 0.12), i * 0.06)
    return room(x, 0.3, 0.2)
S['targetChange'] = target_change

def chip():
    d = 0.05; t = T(d)
    ring = (np.sin(2 * np.pi * 2650 * t) + 0.6 * np.sin(2 * np.pi * 3870 * t) + 0.3 * np.sin(2 * np.pi * 5230 * t)) * decay(d, 110)
    return ring * 0.6 + bp(noise(d), 2500, 6000) * decay(d, 200) * 0.6
def bet_change():
    x = np.zeros(int(SR * 0.22))
    place(x, chip(), 0); place(x, chip() * 0.8, 0.055); place(x, chip() * 0.55, 0.1)
    return x
S['betChange'] = bet_change

def your_turn():
    x = np.zeros(int(SR * 0.9))
    place(x, bell(659.3, 0.6, 5, 0.6), 0); place(x, bell(880, 0.7, 4.5, 0.6), 0.14)
    return room(x, 0.4, 0.25)
S['yourTurn'] = your_turn

def trump_grant():
    d = 0.9; x = np.zeros(int(SR * d))
    for i in range(18):
        f = 1100 * 2 ** (i / 8 + rng.uniform(-0.05, 0.05))
        place(x, bell(f, 0.25, 18, 0.4) * (0.35 + 0.02 * i), i * 0.028)
    sw = np.sin(sweep_phase(400, 1600, 0.5)) * adsr(0.5, 0.05, 0.1, 0.5, 0.3) * 0.25
    place(x, sw, 0)
    return room(x, 0.35, 0.25)
S['trumpGrant'] = trump_grant

def trump_play():
    d = 0.8; x = np.zeros(int(SR * d))
    rise = hp(noise(0.22), 800) * (T(0.22) / 0.22) ** 2 * 0.5
    place(x, rise, 0)
    place(x, thump(140, 50, 0.4, 10), 0.2)
    chord = sum(bell(f, 0.5, 6, 0.9) for f in [523.3, 659.3, 784, 1046.5]) * 0.3
    place(x, chord, 0.2)
    return room(x, 0.3, 0.2)
S['trumpPlay'] = trump_play

def trump_fail():
    d = 0.6; x = np.zeros(int(SR * d))
    fz = bp(noise(0.35), 1500, 6000) * np.exp(-T(0.35) * 7) * 0.4
    place(x, fz, 0)
    place(x, lp(square(233, 0.14), 1500) * adsr(0.14, 0.005, 0.03, 0.7, 0.05) * 0.6, 0.05)
    place(x, lp(square(175, 0.25), 1200) * adsr(0.25, 0.005, 0.05, 0.7, 0.15) * 0.6, 0.2)
    return x
S['trumpFail'] = trump_fail

def table_trump_land():
    x = np.zeros(int(SR * 0.25))
    place(x, lp(noise(0.03), 2200) * decay(0.03, 120) * 0.8, 0)
    place(x, thump(110, 55, 0.2, 22) * 0.9, 0)
    return x
S['tableTrumpLand'] = table_trump_land

def trump_removed():
    return swoosh(0.38, 3000, 400) * 0.9 + pad(sine(500, 0.12) * decay(0.12, 25) * 0.2, 0.38)
S['trumpRemoved'] = trump_removed

def drawer_open():
    x = pad(swoosh(0.22, 500, 2600) * 0.7, 0.28); place(x, card_snap(0.35), 0.2); return x
def drawer_close():
    x = pad(swoosh(0.2, 2600, 500) * 0.7, 0.26); place(x, card_snap(0.45), 0.18); return x
S['drawerOpen'] = drawer_open
S['drawerClose'] = drawer_close

def motor(d, f0, f1, grind=0.3):
    ph = sweep_phase(f0, f1, d)
    tone = sum(np.sin(ph * k) * (1 / k) for k in range(1, 14))
    am = 1 + 0.35 * np.sin(ph * 0.25)               # teeth chatter
    g = bp(noise(d), 2500, 9000) * grind
    return softclip((tone * am * 0.5 + g), 2.5)
def saw_idle():
    d = 2.3; x = motor(d, 70, 95, 0.15)
    env = np.minimum(1, T(d) / 0.35) * np.minimum(1, (d - T(d)) / 0.5)
    return lp(x, 4000) * env * 0.7
S['sawIdle'] = saw_idle

def saw_tick():
    d = 0.4; x = motor(d, 110, 190, 0.45)
    env = adsr(d, 0.02, 0.05, 0.8, 0.2)
    return lp(x, 6000) * env * 0.8
S['sawTick'] = saw_tick

def saw_near_death():
    d = 1.3; x = motor(d, 140, 420, 0.7)
    env = adsr(d, 0.05, 0.1, 0.9, 0.35)
    scream = np.sin(sweep_phase(900, 2400, d)) * 0.15 * env
    return (lp(x, 8000) * env + scream) * 0.85
S['sawNearDeath'] = saw_near_death

def buzz(d, f=60, harm=25):
    t = T(d); x = sum(np.sin(2 * np.pi * f * k * t + rng.uniform(0, 6)) / (k ** 0.7) for k in range(1, harm))
    return softclip(x * 0.3, 3)
def chair_spark():
    return crackle(0.3, 260, 1800, 10000) * np.exp(-T(0.3) * 6) * 1.2
S['chairSpark'] = chair_spark

def chair_shock():
    d = 0.8; x = np.zeros(int(SR * d))
    place(x, bp(buzz(0.6, 58), 120, 5000) * adsr(0.6, 0.01, 0.05, 0.8, 0.25) * 0.7, 0)
    place(x, crackle(0.7, 500) * 0.8, 0)
    place(x, hp(noise(0.02), 3000) * decay(0.02, 150), 0)
    return x
S['chairShock'] = chair_shock

def chair_overload():
    d = 1.9; x = np.zeros(int(SR * d))
    t = T(1.2); f = 50 * (1 + 2.5 * (t / 1.2) ** 2)
    ph = 2 * np.pi * np.cumsum(f) / SR
    rising = softclip(sum(np.sin(ph * k) / (k ** 0.7) for k in range(1, 20)) * 0.3, 3) * np.minimum(1, t / 0.1)
    place(x, bp(rising, 100, 7000) * 0.6, 0)
    place(x, crackle(1.3, 900) * np.linspace(0.4, 1.2, int(SR * 1.3)), 0)
    place(x, thump(90, 30, 0.7, 5) * 1.0, 1.15)
    place(x, lp(noise(0.6), 1500) * decay(0.6, 6) * 0.8, 1.15)
    return room(x, 0.4, 0.15)
S['chairOverload'] = chair_overload

def wire_snip():
    x = np.zeros(int(SR * 0.15))
    for at, lv in [(0, 0.7), (0.045, 1.0)]:
        d = 0.03; t = T(d)
        ring = (np.sin(2 * np.pi * 4200 * t) + 0.5 * np.sin(2 * np.pi * 6100 * t)) * decay(d, 160)
        place(x, mix(ring * 0.5, hp(noise(d), 4000) * decay(d, 250)) * lv, at)
    return x
S['wireSnip'] = wire_snip

def wire_good():
    x = np.zeros(int(SR * 0.6))
    place(x, bell(784, 0.4, 7, 0.5) * 0.8, 0); place(x, bell(1046.5, 0.5, 6, 0.5) * 0.8, 0.09)
    return room(x, 0.3, 0.2)
S['wireGood'] = wire_good

def wire_bad():
    x = np.zeros(int(SR * 0.6))
    for at in (0, 0.16):
        place(x, lp(square(110, 0.13), 3000) * adsr(0.13, 0.003, 0.02, 0.9, 0.03) * 0.7, at)
    place(x, crackle(0.35, 600) * 0.6, 0)
    return x
S['wireBad'] = wire_bad

def explosion(d=2.4):
    x = np.zeros(int(SR * d))
    body = lp(noise(d), 900, 4) * decay(d, 2.2, 0.004) * 1.4
    place(x, body, 0)
    place(x, np.sin(sweep_phase(85, 28, 1.2)) * decay(1.2, 3, 0.002) * 1.1, 0)
    place(x, hp(noise(0.05), 1500) * decay(0.05, 60) * 0.7, 0)
    place(x, crackle(1.8, 120, 600, 6000) * np.exp(-T(1.8) * 1.6) * 0.5, 0.15)
    return softclip(room(x, 0.6, 0.2), 1.6)
S['bombFinalStrike'] = explosion

def game_start():
    d = 1.8; x = np.zeros(int(SR * d))
    place(x, thump(70, 32, 1.0, 4), 0)
    place(x, lp(noise(0.5), 600) * decay(0.5, 7) * 0.6, 0)
    swell = sum(lp(saw(f, 1.6, 10), 1800) for f in [110, 164.8, 220, 261.6]) * adsr(1.6, 0.6, 0.3, 0.8, 0.6) * 0.22
    place(x, swell, 0.1)
    return room(x, 0.5, 0.25)
S['gameStart'] = game_start

def ambience():
    """Seamless 12 s dark room tone: low rumble + a quiet drone that breathes."""
    d = 12.0; t = T(d)
    rumble = lp(brown(d + 1)[:len(t)], 220, 2) * 0.6
    lfo = 0.6 + 0.4 * np.sin(2 * np.pi * t / d * 2)    # 2 full cycles: loops cleanly
    drone = (np.sin(2 * np.pi * 55 * t) + 0.5 * np.sin(2 * np.pi * 82.5 * t) + 0.25 * np.sin(2 * np.pi * 110.2 * t)) * 0.18 * lfo
    air = bp(noise(d), 300, 1200) * 0.04 * (0.7 + 0.3 * np.sin(2 * np.pi * t / d * 3))
    x = rumble + drone + air
    # crossfade the tail into the head so the loop point is invisible
    cf = int(SR * 1.0); head = x[:cf].copy(); tail = x[-cf:].copy()
    w = np.linspace(0, 1, cf); x = x[cf:].copy(); x[-cf:] = tail * (1 - w) + head * w
    return x
S['ambience'] = ambience

def killer_reveal():
    d = 2.2; x = np.zeros(int(SR * d))
    brass = sum(lp(saw(f, 1.9, 14), 900) for f in [73.4, 87.3, 110, 146.8]) * adsr(1.9, 0.25, 0.4, 0.7, 0.8) * 0.25
    place(x, brass, 0)
    place(x, thump(95, 40, 0.6, 6) * 0.9, 0)
    hit = sum(np.sin(2 * np.pi * f * T(1.2)) for f in [523, 791, 1113, 1597]) * decay(1.2, 4) * 0.12
    place(x, hit, 0.0)
    return room(x, 0.7, 0.3)
S['killerReveal'] = killer_reveal

def round_suspense():
    d = 1.45; x = np.zeros(int(SR * d))
    trem = (0.55 + 0.45 * np.sin(2 * np.pi * np.cumsum(np.linspace(6, 16, int(SR * d))) / SR))
    tone = lp(saw(110, d, 8), 1200) * trem * np.linspace(0.15, 0.6, int(SR * d))
    place(x, tone, 0)
    for at in (0.0, 0.55, 1.0):   # heartbeats
        place(x, thump(70, 45, 0.12, 30) * 0.9, at); place(x, thump(65, 42, 0.1, 35) * 0.6, at + 0.16)
    return x
S['roundSuspense'] = round_suspense

def victory():
    d = 2.4; x = np.zeros(int(SR * d))
    for i, f in enumerate([523.3, 659.3, 784, 1046.5]):
        place(x, bell(f, 1.2, 3.5, 0.6) * 0.6, i * 0.11)
    pad_ = sum(lp(saw(f, 1.6, 8), 2500) for f in [261.6, 329.6, 392, 523.3]) * adsr(1.6, 0.2, 0.3, 0.6, 0.8) * 0.12
    place(x, pad_, 0.4)
    place(x, thump(120, 60, 0.3, 12) * 0.4, 0.4)
    return room(x, 0.6, 0.3)
S['victory'] = victory

def defeat():
    d = 2.6; x = np.zeros(int(SR * d))
    for i, f in enumerate([440, 349.2, 293.7]):
        place(x, lp(saw(f, 0.8, 10), 1100) * adsr(0.8, 0.04, 0.2, 0.6, 0.4) * 0.35, i * 0.42)
    place(x, lp(saw(146.8, 1.4, 10), 700) * adsr(1.4, 0.05, 0.3, 0.6, 0.9) * 0.4, 1.2)
    place(x, thump(80, 35, 0.8, 4) * 0.6, 1.2)
    return room(x, 0.8, 0.3)
S['defeat'] = defeat

def forfeit():
    d = 1.0; ph = sweep_phase(620, 70, d)
    x = sum(np.sin(ph * k) / k for k in range(1, 6)) * 0.5
    return lp(x, 2500) * adsr(d, 0.01, 0.1, 0.8, 0.5)
S['forfeit'] = forfeit

def reconnect():
    x = np.zeros(int(SR * 0.35))
    place(x, sine(880, 0.07) * decay(0.07, 40), 0); place(x, sine(1318.5, 0.12) * decay(0.12, 30), 0.08)
    return x
S['reconnect'] = reconnect

def timer_low():
    """5 seconds of ticks that speed up (stopped by the game as soon as you act)."""
    d = 5.0; x = np.zeros(int(SR * d)); at = 0.0; gap = 0.5; i = 0
    while at < d - 0.05:
        f = 1500 if i % 2 == 0 else 1150
        tick = mix(sine(f, 0.03) * decay(0.03, 140), hp(noise(0.01), 2000) * decay(0.01, 400) * 0.4) * (0.5 + 0.5 * at / d)
        place(x, tick, at); at += gap; gap = max(0.16, gap * 0.9); i += 1
    return x
S['timerLow'] = timer_low

def timer_expired():
    d = 0.6; x = lp(square(140, d, 15), 3500) * adsr(d, 0.005, 0.05, 0.85, 0.12)
    return softclip(x * 0.8, 1.5)
S['timerExpired'] = timer_expired

def tutorial_text_blip():
    return sine(920, 0.035) * decay(0.035, 110) * 0.6 + pad(sine(1840, 0.02) * decay(0.02, 200) * 0.15, 0.035)
S['tutorialTextBlip'] = tutorial_text_blip

def tutorial_step_ready():
    x = np.zeros(int(SR * 0.5)); place(x, bell(1174.7, 0.4, 7, 0.4) * 0.7, 0); return room(x, 0.25, 0.2)
S['tutorialStepReady'] = tutorial_step_ready

def tutorial_highlight():
    x = np.zeros(int(SR * 0.55))
    for i, f in enumerate([1568, 2093]):
        place(x, bell(f, 0.35, 10, 0.3) * 0.45, i * 0.07)
    place(x, np.sin(sweep_phase(600, 1400, 0.3)) * adsr(0.3, 0.05, 0.05, 0.4, 0.2) * 0.12, 0)
    return room(x, 0.3, 0.25)
S['tutorialHighlight'] = tutorial_highlight

FILE = {  # key -> filename (matches SOUND_FILES in script.js)
    'click': 'click', 'invalid': 'invalid', 'toggle': 'toggle', 'screenTransition': 'screen-transition',
    'cardDeal': 'card-deal', 'cardHit': 'card-hit', 'bust': 'bust', 'stand': 'stand',
    'targetChange': 'target-change', 'betChange': 'bet-change', 'yourTurn': 'your-turn',
    'trumpGrant': 'trump-grant', 'trumpPlay': 'trump-play', 'trumpFail': 'trump-fail',
    'tableTrumpLand': 'table-trump-land', 'trumpRemoved': 'trump-removed',
    'drawerOpen': 'drawer-open', 'drawerClose': 'drawer-close',
    'sawIdle': 'saw-idle', 'sawTick': 'saw-tick', 'sawNearDeath': 'saw-near-death',
    'chairSpark': 'chair-spark', 'chairShock': 'chair-shock', 'chairOverload': 'chair-overload',
    'wireSnip': 'wire-snip', 'wireGood': 'wire-good', 'wireBad': 'wire-bad', 'bombFinalStrike': 'bomb-final-strike',
    'gameStart': 'game-start', 'ambience': 'ambience', 'killerReveal': 'killer-reveal', 'roundSuspense': 'round-suspense',
    'victory': 'victory', 'defeat': 'defeat', 'forfeit': 'forfeit', 'reconnect': 'reconnect',
    'timerLow': 'timer-low', 'timerExpired': 'timer-expired',
    'tutorialTextBlip': 'tutorial-text-blip', 'tutorialStepReady': 'tutorial-step-ready', 'tutorialHighlight': 'tutorial-highlight',
}

if __name__ == '__main__':
    out = sys.argv[1]; os.makedirs(out, exist_ok=True)
    only = set(sys.argv[2:])
    tmp = tempfile.mkdtemp()
    for key, fn in S.items():
        if only and key not in only: continue
        x = np.asarray(fn(), dtype=np.float64)
        loop = key == 'ambience'
        if not loop: x = trim(x)
        x = norm(x, 0.6 if key == 'ambience' else 0.89)
        if not loop: x = fades(x)
        if len(x) < int(SR * 0.15): x = pad(x, 0.15)   # tiny mp3s can fail to decode
        wav = os.path.join(tmp, key + '.wav')
        wavfile.write(wav, SR, (x * 32767).astype(np.int16))
        mp3 = os.path.join(out, FILE[key] + '.mp3')
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', wav, '-ac', '1', '-codec:a', 'libmp3lame', '-b:a', '96k', mp3], check=True)
        print(f'{FILE[key]:22} {len(x) / SR:5.2f}s')
