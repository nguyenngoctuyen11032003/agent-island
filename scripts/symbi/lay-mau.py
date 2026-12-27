"""Cắt và làm sạch các bản thu thú cưng (offline, chỉ người phát triển chạy).

  python -I scripts/symbi/lay-mau.py <thư mục bản thu gốc>

Cần ffmpeg, numpy, scipy. Đọc nguồn ở nguon-am-thanh.json; ghi WAV 16-bit mono vào src/renderer/symbi/sounds/<con>/ và bảng độ dài, độ mở miệng
vào src/core/symbi/takes.data.ts, sổ nguồn của từng mẫu vào mau-am-thanh.json. Cùng đầu vào thì ra cùng tệp.
Mỗi mẫu: lọc nền dưới, khử ồn theo phổ của đoạn lặng ngay trong bản thu, đổi cao độ cho nhỏ con hơn, cắt sát chỗ bật tiếng, êm hai đầu.
Tiếng meo, ăng ẳng còn được hát lại (`toon`): giữ âm sắc và nhịp của bản thu, đặt cao độ cao và trong như con non.
Vòng nền (gừ, ngủ, thở) được ép phổ về số đo của tiếng mẫu (`match`) và cho phập phồng đúng chu kỳ thở trên hình (`breathe`).
"""
import hashlib, json, math, subprocess, sys
from pathlib import Path
import numpy as np
from scipy.io import wavfile
from scipy.ndimage import median_filter, uniform_filter1d
from scipy.signal import butter, fftconvolve, istft, resample_poly, sosfiltfilt, stft, welch

sys.stdout.reconfigure(encoding="utf-8")
HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
OUT = ROOT / "src/renderer/symbi/sounds"
W = 48_000  # làm việc ở 48 kHz rồi mới hạ xuống
STEP = 0.025  # giây mỗi mốc độ mở miệng

# con, tên, nguồn, từ, đến (giây trong bản gốc), cao độ ×, tần số ra, lọc dưới (Hz), đoạn lặng để học ồn, mức khử (dB), tắt đuôi (giây), tùy chọn
def K(*p, **o):
    """Hát lại bằng cao độ mới: p là các mốc (phần của tiếng, Hz); o: dai (giây), mieng (hệ số cộng hưởng), eq ((Hz, dB)…), khan (lẫn tiếng thật)."""
    return {"toon": {"f0": p, "hoa": MEO_HOA if o.get("eq") is MEO else CUN_HOA, **o}}


MEO = ((300, -14), (700, -2), (1100, 3), (1800, 5), (2600, 2), (3600, -9), (5000, -22), (7500, -36))
CUN = ((300, -12), (800, 0), (1300, 2), (1900, -5), (2600, -9), (3600, -16), (5000, -28), (7500, -40))
# khung cho từng họa âm (thấp nhất, cao nhất) so với họa âm mạnh nhất, đo theo tiếng mẫu: giọng chỉ còn một họa âm thì nghe thành "bíp" và mất cao độ
MEO_HOA = ((0.42, 0.75), (0.7, 1), (0.36, 0.6), (0.1, 0.24), (0, 0.12))
CUN_HOA = ((1, 1), (0.45, 0.65), (0.12, 0.2), (0.03, 0.07), (0, 0.05))

T = [
    ("cat", "call-1", "meo-duc-goi", 4.18, 5.02, 1, 16000, 300, (6.2, 6.9), 16, 0.16, K((0, 800), (0.2, 930), (0.45, 1000), (0.75, 940), (1, 820), dai=0.8, mieng=1.25, eq=MEO)),
    ("cat", "call-2", "meo-jorge", 32.72, 33.20, 1, 16000, 420, (31.4, 32.0), 20, 0.2, K((0, 630), (0.25, 720), (0.55, 748), (0.8, 690), (1, 610), dai=0.86, mieng=1.15, eq=MEO)),
    ("cat", "call-3", "meo-xiem", 0.30, 1.04, 1, 16000, 200, (0.0, 0.1), 0, 0.16, K((0, 800), (0.3, 890), (0.65, 920), (1, 790), dai=0.82, mieng=1.3, eq=MEO)),
    ("cat", "call-4", "meo-jorge", 5.88, 6.60, 1, 16000, 420, (6.9, 7.9), 20, 0.14, K((0, 700), (0.35, 850), (0.7, 960), (1, 1070), dai=0.68, mieng=1.2, eq=MEO)),
    ("cat", "call-5", "meo-duc-doi", 14.97, 16.00, 1, 16000, 260, (17.7, 18.0), 14, 0.18, K((0, 860), (0.2, 1000), (0.55, 950), (1, 740), dai=0.74, mieng=1.3, eq=MEO)),
    ("cat", "mew-1", "meo-jorge", 26.90, 27.40, 1, 16000, 420, (27.6, 27.95), 20, 0.1, K((0, 820), (0.4, 920), (1, 960), dai=0.36, mieng=1.3, eq=MEO)),
    ("cat", "mew-2", "meo-jorge", 33.82, 34.38, 1, 16000, 420, (34.65, 35.1), 20, 0.12, K((0, 540), (0.5, 560), (1, 660), dai=0.44, mieng=1.15, eq=MEO)),
    ("cat", "mew-3", "meo-jorge", 1.38, 1.86, 1, 16000, 420, (6.9, 7.9), 20, 0.1, K((0, 780), (0.6, 910), (1, 870), dai=0.4, mieng=1.25, eq=MEO)),
    ("cat", "mew-4", "meo-jorge", 41.97, 42.48, 1, 16000, 420, (42.7, 43.2), 20, 0.1, K((0, 880), (0.3, 1000), (1, 820), dai=0.34, mieng=1.3, eq=MEO)),
    ("cat", "hiss-1", "meo-khe", 1.32, 1.90, 1.06, 24000, 300, (0.1, 0.6), 10, 0.3, {"decay": 3.2}),
    ("cat", "hiss-2", "meo-khe", 1.52, 2.05, 1.16, 24000, 300, (0.1, 0.6), 10, 0.22, {"decay": 4.2}),
    ("cat", "hiss-3", "meo-khe", 1.40, 2.05, 0.96, 24000, 300, (0.1, 0.6), 10, 0.3, {"decay": 2.6}),
    ("dog", "bark-1", "cho-sua", 2.56, 2.90, 1, 16000, 220, (3.3, 3.6), 10, 0.07, K((0, 920), (0.25, 1190), (0.6, 1140), (1, 900), dai=0.21, mieng=1.3, eq=CUN, khan=0.22)),
    ("dog", "bark-2", "cho-sua", 3.73, 3.96, 1, 16000, 220, (3.3, 3.6), 10, 0.06, K((0, 980), (0.3, 1220), (1, 1020), dai=0.17, mieng=1.3, eq=CUN, khan=0.2)),
    ("dog", "bark-3", "cho-sua", 8.30, 8.66, 1, 16000, 220, (3.3, 3.6), 10, 0.07, K((0, 880), (0.3, 1130), (0.7, 1100), (1, 860), dai=0.22, mieng=1.25, eq=CUN, khan=0.22)),
    ("dog", "bark-4", "cho-sua", 6.26, 6.53, 1, 16000, 220, (3.3, 3.6), 10, 0.06, K((0, 1050), (0.3, 1180), (1, 940), dai=0.18, mieng=1.3, eq=CUN, khan=0.2)),
    ("dog", "bark-5", "cho-sua", 4.04, 4.24, 1, 16000, 220, (3.3, 3.6), 10, 0.05, K((0, 1000), (0.35, 1240), (1, 1100), dai=0.16, mieng=1.35, eq=CUN, khan=0.18)),
    ("dog", "yap-1", "cho-sua", 2.56, 2.90, 1, 16000, 360, (3.3, 3.6), 10, 0.06, K((0, 1080), (0.4, 1340), (1, 1180), dai=0.2, mieng=1.45, eq=CUN, khan=0.14)),
    ("dog", "yap-2", "cho-con", 3.52, 3.86, 1, 16000, 760, (24.4, 25.1), 20, 0.08, K((0, 1150), (0.25, 1280), (0.6, 1200), (1, 1330), dai=0.3, mieng=1.1, eq=CUN, khan=0.1)),
    ("dog", "yap-3", "cho-con", 4.62, 4.94, 1, 16000, 760, (24.4, 25.1), 20, 0.07, K((0, 1000), (0.3, 1260), (1, 1050), dai=0.24, mieng=1.15, eq=CUN, khan=0.12)),
    ("dog", "whine-1", "cho-con", 21.77, 22.06, 0.86, 16000, 760, (24.4, 25.1), 20, 0.1, {"top": 5200}),
    ("dog", "whine-2", "cho-con", 22.72, 23.12, 0.84, 16000, 760, (24.4, 25.1), 20, 0.12, {"top": 5200}),
    ("dog", "whine-3", "cho-con", 25.70, 26.28, 0.84, 16000, 760, (24.4, 25.1), 20, 0.16, {"top": 5200}),
    ("dog", "whine-4", "cho-con", 26.40, 26.92, 0.86, 16000, 760, (24.4, 25.1), 20, 0.16, {"top": 5200}),
    ("dog", "pant-1", "cho-tho", 1.14, 1.44, 1.45, 16000, 260, (13.2, 13.4), 8, 0.09, {"in": 0.02, "top": 4400}),
    ("dog", "pant-2", "cho-tho", 2.75, 3.10, 1.55, 16000, 260, (13.2, 13.4), 8, 0.1, {"in": 0.02, "top": 4400}),
    ("dog", "pant-3", "cho-tho", 3.55, 3.86, 1.45, 16000, 260, (13.2, 13.4), 8, 0.09, {"in": 0.02, "top": 4400}),
    ("dog", "pant-4", "cho-tho", 16.17, 16.48, 1.45, 16000, 260, (13.2, 13.4), 8, 0.09, {"in": 0.02, "top": 4400}),
]


T += [
    ("cat", "yawn-1", "meo-ngap", 0.235, 1.46, 1.05, 16000, 260, (0.95, 1.05), 14, 0.35, {"in": 0.008, "top": 4200, "even": 0.55, "dip": (0.265, 0.045)}),
    ("dog", "sniff-1", "cho-khit", 0.068, 0.225, 1.0, 16000, 260, (0.55, 0.68), 10, 0.06, {"in": 0.008, "top": 5200}),
    ("dog", "sniff-2", "cho-khit", 0.30, 0.45, 1.0, 16000, 260, (0.55, 0.68), 10, 0.06, {"in": 0.012, "top": 5200}),
    ("dog", "sniff-3", "cho-khit", 1.68, 2.16, 1.0, 16000, 260, (0.55, 0.68), 10, 0.12, {"in": 0.12, "top": 5200}),
]


# Vòng lặp nền: 12 kHz là đủ (bản thu gần như không có gì trên 5,5 kHz). Mỗi vòng dài đúng bội số 3 mẫu để đổi sang 32 kHz vẫn tròn mẫu.
LOOP_RATE = 12_000


def calm(x, over, k, ms=4):
    """Bẻ bớt đỉnh nhọn: chỗ nào vọt quá `over` lần độ to chung thì ép lại theo cỡ `k`. Tiếng gừ thu sát mic nghe lách tách, ép xong mới tròn."""
    n = int(ms / 1000 * W) | 1; w = np.hanning(n + 2)[1:-1]; w /= w.sum()
    e = np.sqrt(np.convolve(x**2, w, "same")); top = np.sqrt(np.mean(x**2)) * over
    return x * np.convolve((top / np.maximum(e, top)) ** k, w, "same")


def stretch(x, k, win=0.1, look=0.03):
    """Giãn dài `k` lần mà giữ nguyên cao độ và nhịp rung (WSOLA): mỗi khúc nối vào chỗ giống khúc trước nhất."""
    n = int(win * W) & ~1; h = n // 2; s = int(look * W); w = np.hanning(n + 1)[:-1]
    out = np.zeros(int(len(x) * k) + n); at = 0; o = 0
    while True:
        want = int(o / k)
        if want + n + s + h >= len(x): break
        if o:
            ref = x[at + h: at + h + n]; lo = max(0, want - s); seg = x[lo: want + s + n]
            c = np.correlate(seg, ref, "valid"); q = np.sqrt(np.convolve(seg**2, np.ones(n), "valid")) + 1e-9; at = lo + int(np.argmax(c / q))
        else: at = want
        out[o: o + n] += x[at: at + n] * w; o += h
    return out[h: o]


def seam(x, sec, fade, slack=0.35):
    """Vòng lặp không mối nối: thử mọi chỗ bắt đầu và độ dài quanh `sec`, lấy cặp có bao hình của cả ba dải (rền, thân, hơi) giống nhau nhất ở
    hai đầu lẫn đoạn ngay trước đó, dóng sóng cho khớp rồi trộn chéo `fade` giây."""
    f = int(fade * W); hop = W // 200; pre = 40; m = f // hop + pre
    env = np.log(np.array([np.sqrt(np.convolve(band(x, lo, hi) ** 2, np.ones(hop * 6) / (hop * 6), "same"))[::hop] for lo, hi in ((None, 500), (500, 1600), (2200, 5400))]) + 1e-4 * np.std(x)); best = (-9, 0, 0)
    for i in range(0, env.shape[1] - int((sec + slack) * 200) - m - 1, 3):
        for d in range(int((sec - slack) * 200), int((sec + slack) * 200)):
            r = -np.abs(env[:, i: i + m] - env[:, i + d: i + d + m]).mean()
            if r > best[0]: best = (r, (i + pre) * hop, d * hop)
    _, a, d = best; ref = x[a: a + f]; lo = a + d - hop * 3; seg = x[lo: lo + f + hop * 6]
    c = np.correlate(seg, ref, "valid"); q = np.sqrt(np.convolve(seg**2, np.ones(f), "valid") * np.sum(ref**2)) + 1e-9; j = int(np.argmax(c / q)); rho = float((c / q)[j]); size = lo + j - a
    y = x[a: a + size].copy(); t = np.sin(np.linspace(0, math.pi / 2, f)) ** 2
    y[:f] = (y[:f] * t + x[a + size: a + size + f] * (1 - t)) / np.sqrt(t**2 + (1 - t) ** 2 + 2 * t * (1 - t) * max(0, rho))
    return y, rho


def ring(x, n):
    """Đưa vòng lặp về đúng `n` mẫu, coi đầu nối đuôi nên không sinh gờ ở mối nối."""
    return np.fft.irfft(np.fft.rfft(x)[: n // 2 + 1], n) * n / len(x)


def body(x, ms, k):
    """Thân mèo: mỗi nhịp gừ thu sát mic là một xung nhọn; cho nó ngân tắt trong lồng ngực vài mili giây thì thành "rừ" chứ không lách tách."""
    n = int(ms / 1000 * W * 5); h = np.random.default_rng(7).standard_normal(n) * np.exp(-np.arange(n) / (ms / 1000 * W))
    # ngân mà không ngả màu: ép mọi tần số to bằng nhau, giữ hình tắt dần
    for _ in range(12): H = np.fft.rfft(h, n * 2); h = np.fft.irfft(H / (np.abs(H) + 1e-9), n * 2)[:n] * np.minimum(1, np.exp(-(np.arange(n) - ms / 1000 * W) / (ms / 1000 * W)))
    h /= np.sqrt(np.sum(h**2))
    return x * (1 - k) + fftconvolve(x, h)[: len(x)] * k


def match(x, pts, wide=70, lift=18):
    """Ép phổ dài hạn về đường đích (Hz, dB): giữ nhịp và thớ của bản thu, chỉ đổi âm sắc. Lọc vòng tròn nên không sinh gờ."""
    f, S = welch(x, W, nperseg=16384)
    cum = np.concatenate([[0], np.cumsum(S)])
    half = np.maximum(wide, f * 0.12) / 2; lo = np.searchsorted(f, f - half); hi = np.maximum(np.searchsorted(f, f + half), lo + 1)
    have = 10 * np.log10((cum[hi] - cum[lo]) / (hi - lo) + 1e-20)
    want = np.interp(np.log(np.maximum(f, 1)), np.log([q[0] for q in pts]), [q[1] for q in pts])
    g = want - have; g = np.minimum(g, np.percentile(g[(f > 150) & (f < 1500)], 90) + lift)
    n = len(x); G = np.interp(np.fft.rfftfreq(n, 1 / W), f, g)
    return np.fft.irfft(np.fft.rfft(x) * 10 ** ((G - G.max()) / 20), n)


def flat(x, sec=0.3, k=0.9):
    """San bằng độ to chậm (nhịp thở của bản thu) để thay bằng nhịp thở khớp hình; chỗ gần im thì không nâng quá."""
    e = np.sqrt(np.maximum(uniform_filter1d(uniform_filter1d(x**2, int(sec * W / 2)), int(sec * W / 2)), 0)); top = np.percentile(e, 60)
    return x * (top / np.maximum(e, top * 0.35)) ** k


def mellow(x):
    """Ép xung gừ còn nhọn mà giữ nguyên phổ: êm như tiếng mẫu, không lách tách. Tính vòng tròn nên không sinh gờ."""
    pad = W // 10; z = calm(np.concatenate([x[-pad:], x, x[:pad]]), 1.0, 0.9, 6)[pad:-pad]
    have, want = (np.sqrt(np.maximum(uniform_filter1d(np.abs(np.fft.rfft(v)) ** 2, 61, mode="nearest"), 0)) for v in (z, x))
    return np.fft.irfft(np.fft.rfft(z) * np.minimum(want / (have + 1e-6 * want.max()), 4), len(z))


def breathe(x, period, deep):
    """Vòng tiếng phập phồng theo nhịp thở: mỗi chu kỳ hít (nhẹ) rồi thở ra (đầy). Vòng dài đúng số nguyên chu kỳ, bắt đầu ở đầu hơi hít."""
    u = (np.arange(len(x)) / W / period) % 1
    puff = lambda at, long: np.where((u > at) & (u < at + long), np.sin(math.pi * np.clip((u - at) / long, 0, 1)) ** 2, 0)
    return x * (1 + deep * (0.75 * puff(0.0, 0.46) + puff(0.47, 0.53) - 0.45))


def closed(x, sec, fade):
    """Vòng kín dài đúng `sec`: chọn chỗ bắt đầu mà đầu vòng và đoạn ngay sau vòng giống nhau nhất rồi trộn chéo."""
    n, f = int(round(sec * W)), int(fade * W); room = len(x) - n - f; best = (-2, 0)
    for a in range(0, max(1, room), 97):
        p, q = x[a: a + f], x[a + n: a + n + f]; r = float(p @ q / math.sqrt((p @ p) * (q @ q) + 1e-20))
        if r > best[0]: best = (r, a)
    rho, a = best; y = x[a: a + n].copy(); t = np.sin(np.linspace(0, math.pi / 2, f)) ** 2
    y[:f] = (y[:f] * t + x[a + n: a + n + f] * (1 - t)) / np.sqrt(t**2 + (1 - t) ** 2 + 2 * t * (1 - t) * max(0, rho))
    return y, rho


# chu kỳ thở trên hình lúc ngủ: mèo 1,7 rad/s, chó 1,6 rad/s (beast.ts)
CAT_BREATH, DOG_BREATH = 2 * math.pi / 1.7, 2 * math.pi / 1.6


def cat_purr(raw):
    x = raw["meo-gu"][int(224 * W): int(262 * W)]; x = body(calm(band(x, 110, 5400), 1.1, 0.85), 8, 0.72)
    y, rho = closed(flat(x, 0.5, 0.6), 8.0, 0.45)
    # đích đo từ tiếng mẫu: đỉnh 277, 398, 531 và 883 Hz, phía trên rất ít
    y = match(y, ((90, -40), (180, -20), (277, -2), (335, -12), (398, -4), (460, -11), (531, 0), (640, -14), (883, -10), (1100, -20), (1600, -21), (2600, -25), (4000, -33), (5800, -45)), 55)
    return breathe(mellow(y), 8.0 / 3, 0.42), rho


def cat_sleep(raw):
    x = raw["meo-gu"][int(138 * W): int(158 * W)]; x = body(stretch(calm(band(x, 110, 5400), 1.5, 0.7), 1.45), 7, 0.62)
    y, rho = closed(flat(x), 2 * CAT_BREATH, 0.5)
    # hai đỉnh bằng nhau ở 281 và 547 Hz, còn lại thấp hơn 12 dB trở lên
    y = match(y, ((90, -46), (180, -26), (240, -12), (268, -1), (294, -1), (335, -14), (440, -18), (500, -13), (534, -1), (562, -1), (620, -15), (900, -25), (1500, -34), (3000, -44), (5800, -55)), 60)
    return breathe(mellow(y), CAT_BREATH, 0.66), rho


def dog_pant(raw):
    x = raw["cho-hong-hoc"]; y = band(x[int(7.6 * W): int(15.2 * W)], 180, 5600); y = denoise(y, band(x[int(4.7 * W): int(5.5 * W)], 180, 5600), 10)
    y, rho = seam(calm(y, 1.4, 0.6), 4.4, 0.12)
    # hơi thở thì thầm, sáng và nhẹ: phần lớn ở 1,5–4 kHz
    return match(y, ((150, -40), (500, -22), (1000, -9), (1700, -3), (2800, 0), (3800, -3), (4800, -4), (5900, -8)), 250, 34), rho


def dog_sleep(raw):
    x = raw["tho-mui"]; y = band(x[int(0.4 * W): int(15.6 * W)], 200, 5600); y = denoise(y, band(x[int(7.62 * W): int(7.75 * W)], 200, 5600), 8)
    # chỉ lấy các đoạn đang thở, nối liền nhau, rồi tự đặt nhịp thở khớp hình
    e = np.sqrt(uniform_filter1d(y**2, int(0.12 * W))); on = e > np.percentile(e, 75) * 0.35; f = int(0.04 * W); ramp = np.sin(np.linspace(0, math.pi / 2, f)) ** 2
    runs = np.flatnonzero(np.diff(np.concatenate([[0], on.astype(int), [0]]))).reshape(-1, 2); long = np.zeros(f)
    for a, b in runs:
        if b - a < 4 * f: continue
        part = y[a:b].copy(); part[:f] *= ramp; part[-f:] *= ramp[::-1]; long[-f:] += part[:f]; long = np.concatenate([long, part[f:]])
    while len(long) < (2 * DOG_BREATH + 1.5) * W: long = np.concatenate([long, long[f:]])
    y, rho = closed(flat(calm(long[f:], 0.9, 0.6, 160)), 2 * DOG_BREATH, 0.3)
    # ngáy khe khẽ ở hơi hít vào: mấy hơi khịt của chó pug, kéo dài và hạ giọng
    y /= np.sqrt(np.mean(y**2))
    pug = raw["cho-pug"]; cut = [stretch(np.pad(band(resample_poly(pug[int(a * W): int(b * W)], 5, 4), 120, 2200), int(0.05 * W)), 3, 0.07, 0.02) for a, b in ((15.93, 16.18), (15.52, 15.79))]
    for i, c in enumerate(cut):
        c = c / np.sqrt(np.mean(c**2)) * np.sin(np.linspace(0, math.pi, len(c))) ** 1.5; p = int((i * DOG_BREATH + 0.45) * W); n = min(len(c), len(y) - p); y[p: p + n] += c[:n] * 0.5
    y = match(y, ((100, -40), (200, -18), (270, -7), (316, 0), (370, -10), (440, -5), (500, -1), (550, -9), (613, -2), (690, -11), (900, -17), (1500, -25), (3000, -36), (5800, -50)), 70)
    return breathe(y, DOG_BREATH, 1.15), rho


# con, tên, các nguồn, cách dựng
L = [
    ("cat", "purr", ("meo-gu",), cat_purr), ("cat", "sleep", ("meo-gu",), cat_sleep),
    ("dog", "pant", ("cho-hong-hoc",), dog_pant), ("dog", "sleep", ("tho-mui", "cho-pug"), dog_sleep),
]


def load(path: Path) -> np.ndarray:
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-vn", "-ac", "1", "-ar", str(W), "-f", "f32le", "-"], check=True, capture_output=True).stdout
    return np.frombuffer(raw, dtype="<f4").astype(np.float64)


def band(x, lo=None, hi=None, order=4):
    if lo: x = sosfiltfilt(butter(order, lo, "highpass", fs=W, output="sos"), x)
    if hi and hi < W * 0.49: x = sosfiltfilt(butter(order, hi, "lowpass", fs=W, output="sos"), x)
    return x


def denoise(x, noise, db):
    """Trừ ồn nhẹ: hệ số từng ô phổ không bao giờ thấp hơn -db nên không để lại tiếng lanh canh."""
    n = 2048
    _, _, N = stft(noise, W, nperseg=n, noverlap=n * 3 // 4)
    _, _, X = stft(x, W, nperseg=n, noverlap=n * 3 // 4)
    level = np.mean(np.abs(N) ** 2, axis=1, keepdims=True) * 2.2
    power = np.abs(X) ** 2
    k = np.ones(3) / 3
    power = np.apply_along_axis(lambda r: np.convolve(r, k, "same"), 1, power)
    g = np.maximum(np.sqrt(np.maximum(0, 1 - level / (power + 1e-15))), 10 ** (-db / 20))
    g = np.apply_along_axis(lambda r: np.convolve(r, k, "same"), 0, g)
    _, y = istft(X * g, W, nperseg=n, noverlap=n * 3 // 4)
    return y[: len(x)]


def even(x, rate, k):
    """San độ to chậm: phòng dội làm giọng lúc to lúc nhỏ; nâng chỗ hụt lên theo cỡ `k`, chỗ gần im thì để yên."""
    n = int(0.05 * rate) | 1; w = np.hanning(n + 2)[1:-1]; w /= w.sum()
    e = np.sqrt(np.convolve(x**2, w, "same")); top = np.percentile(e, 90)
    g = (top / np.maximum(e, top * 0.12)) ** k
    return x * np.convolve(np.pad(g, n // 2, mode="edge"), w, "valid")


def pitch_of(x, lo, hi, hop):
    """Cao độ từng khung (tự tương quan, lấy chu kỳ ngắn nhất đủ khớp), lọc trung vị cho khỏi nhảy quãng tám."""
    w = int(0.03 * W); out = []; top = int(W / lo); pad = np.pad(x, (w // 2, w + top))
    for o in range(0, len(x), hop):
        a = pad[o: o + w]; seg = pad[o: o + w + top]
        c = np.correlate(seg, a, "valid"); q = np.sqrt(np.convolve(seg**2, np.ones(w), "valid") * np.sum(a**2)) + 1e-12; r = (c / q)[int(W / hi):]
        best = r.max(); i = next((i for i in range(1, len(r) - 1) if r[i] > 0.85 * best and r[i] >= r[i - 1] and r[i] >= r[i + 1]), int(np.argmax(r)))
        out.append(W / (i + int(W / hi)))
    return median_filter(np.array(out), 7, mode="nearest")


def toon(x, o):
    """Hát lại một tiếng thu: âm sắc (bao phổ lấy ở từng họa âm) và nhịp to nhỏ theo bản thu, cao độ theo các mốc mới, cộng hưởng đẩy lên
    cho nhỏ con. Sạch và trong vì không còn nền ồn; khan > 0 thì lẫn chút tiếng thật cho có chất gâu."""
    hop = W // 200; w = int(0.032 * W); win = np.hanning(w); t = np.arange(w) / W
    e = np.sqrt(uniform_filter1d(x**2, int(0.02 * W))); live = np.flatnonzero(e > e.max() * 0.12); x = x[live[0]: live[-1] + 1]
    src = pitch_of(x, 150, 900, hop); pad = np.pad(x, (w // 2, w))
    # rung nhẹ của giọng thật; chỗ dò nhầm quãng thì chặn lại, không thành tiếng ọc
    wob = uniform_filter1d(np.clip(src / uniform_filter1d(src, 15, mode="nearest"), 0.97, 1.03), 3, mode="nearest")
    n = int(o["dai"] * W); frames = n // hop + 2; u = np.linspace(0, 1, frames); at = u * (len(src) - 1)
    f0 = np.interp(u, *zip(*o["f0"])) * np.interp(at, np.arange(len(src)), wob) * (1 + 0.012 * np.sin(2 * math.pi * 7 * u * o["dai"]) * np.clip(u * 3 - 0.5, 0, 1))
    # miệng "m-i-a-u": mở dần cho họa âm trên sáng lên, cuối tiếng khép lại
    open_ = np.interp(u, (0, 0.22, 0.65, 1), (0.45, 1, 0.9, 0.5))
    most = int(7600 / f0.min()) + 1; amp = np.zeros((frames, most)); loud = np.zeros(frames); eq = o["eq"]
    for i in range(frames):
        j = int(round(at[i])); seg = pad[j * hop: j * hop + w] * win; base = src[j]; k = np.arange(1, int(7800 / base) + 1)
        have = np.abs(np.exp(-2j * math.pi * np.outer(k * base, t)) @ seg) + 1e-7
        loud[i] = math.sqrt(np.sum(seg**2) / np.sum(win**2))
        fk = f0[i] * np.arange(1, most + 1)
        a = np.interp(fk / o["mieng"], k * base, np.log(have)); a = np.exp(a * 0.65) * open_[i] ** (np.minimum(np.arange(most), 4) * 0.8)
        a *= 10 ** (np.interp(np.log(fk), np.log([q[0] for q in eq]), [q[1] for q in eq]) / 20)
        # đầu và cuối tiếng miệng khép ("m…u") nên mức sàn của họa âm trên cũng hạ theo
        top = a[:4].max(); lo, hi = np.array(o["hoa"]).T; lo = lo * np.where(np.arange(len(lo)), open_[i], 1) * top; hi = hi * top; m = len(lo)
        a[:m] = np.clip(a[:m], lo, hi); a[m:] = np.minimum(a[m:], hi[-1]); a[fk > 7600] = 0
        amp[i] = a / math.sqrt(np.sum(a**2) / 2 + 1e-20)
    amp = uniform_filter1d(amp, 5, axis=0, mode="nearest")
    loud = uniform_filter1d(loud / loud.max(), 5, mode="nearest") ** 0.5; sec = u * o["dai"]
    # vào tiếng ngay (không có quãng lặng đầu), ra êm
    loud = np.maximum(loud, 0.45 * np.exp(-sec / 0.07))
    s = np.arange(n) / hop; i0 = s.astype(int); k = s - i0
    f = f0[i0] * (1 - k) + f0[i0 + 1] * k; ph = 2 * math.pi * np.cumsum(f) / W; y = np.zeros(n)
    for h in range(most):
        a = amp[i0, h] * (1 - k) + amp[i0 + 1, h] * k
        if a.max() > 1e-4: y += a * np.sin((h + 1) * ph + 0.6 * h * h)
    env = np.interp(s, np.arange(frames), loud)
    if o.get("khan"):
        real = band(np.interp(np.linspace(0, len(x) - 1, n), np.arange(len(x)), x), 900, 3600); real /= np.sqrt(uniform_filter1d(real**2, int(0.02 * W)) + 1e-9)
        y = y * (1 + 0.8 * o["khan"] * np.sin(ph / 2)) + real * o["khan"] * np.exp(-np.arange(n) / W / 0.09)
    return y * env


def main() -> None:
    src = Path(sys.argv[1]); meta = json.loads((HERE / "nguon-am-thanh.json").read_text("utf-8"))["nguon"]
    raw = {k: load(src / v["tep"]) for k, v in meta.items()}
    bad = [k for k, v in meta.items() if v["giayPhep"] != "CC0 1.0"]
    if bad: raise SystemExit(f"Nguồn không phải CC0 1.0: {bad}")
    rows, total, cuts = [], 0, {}
    for kind, name, who, a, b, pitch, rate, lo, quiet, db, tail, o in T:
        x = raw[who]; pad = int(0.15 * W); i, j = max(0, int(a * W) - pad), min(len(x), int(b * W) + pad)
        y = band(x[i:j], lo, o.get("top")); head = int(a * W) - i; size = int((b - a) * W)
        if db: y = denoise(y, band(x[int(quiet[0] * W): int(quiet[1] * W)], lo, o.get("top")), db)
        y = y[head: head + size]
        # nhanh lên bao nhiêu thì cao lên bấy nhiêu, như con vật nhỏ hơn; tiếng hát lại thì đã có cao độ riêng
        if "toon" in o: y = toon(y, o["toon"])
        y = resample_poly(y, round(rate / pitch), W) if rate != W else y
        if "dip" in o: at, wide = o["dip"]; y = y - (1 - 0.15) * y * np.exp(-(((np.arange(len(y)) / rate - at) / (wide / 2)) ** 4))
        if "even" in o: y = even(y, rate, o["even"])
        y = y / (np.abs(y).max() + 1e-9); t = np.arange(len(y)) / rate
        # cắt sát chỗ bật tiếng: tiếng vang lên đúng lúc hình bắt đầu
        if "in" not in o and "toon" not in o:
            first = int(np.argmax(np.abs(y) > 0.06)); y = y[max(0, first - int(0.004 * rate)):]; t = np.arange(len(y)) / rate
        if "decay" in o: y = y * np.exp(-o["decay"] * np.maximum(0, t - o.get("hold", 0.06)))
        rise = max(3, int(o.get("in", 0.012 if "toon" in o else 0.005) * rate)); fall = int(tail * rate)
        y[:rise] *= np.sin(np.linspace(0, math.pi / 2, rise)) ** 2; y[-fall:] *= np.cos(np.linspace(0, math.pi / 2, fall)) ** 2
        y = y - np.mean(y) * np.sin(np.linspace(0, math.pi, len(y))) ** 2
        y = y / np.abs(y).max() * 0.89
        hop = int(STEP * rate); e = np.array([np.sqrt(np.mean(y[k: k + hop] ** 2)) for k in range(0, len(y), hop)]); e = np.convolve(np.pad(e, 1, mode="edge"), [0.25, 0.5, 0.25], "valid"); e = np.clip(e / e.max(), 0, 1) ** 0.7
        dest = OUT / kind / f"{name}.wav"; dest.parent.mkdir(parents=True, exist_ok=True)
        wavfile.write(dest, rate, np.round(y * 32767).astype("<i2")); total += dest.stat().st_size; cuts[f"{kind}/{name}.wav"] = {"nguon": who, "sha256": hashlib.sha256(dest.read_bytes()).hexdigest()}
        rows.append((kind, name, len(y) / rate, " ".join(str(int(round(v * 99))) for v in e)))
        S = np.abs(np.fft.rfft(y)) ** 2; f = np.fft.rfftfreq(len(y), 1 / rate)
        print(f"{kind}/{name:8s} {len(y)/rate:5.2f}s  trọng tâm {(S*f).sum()/S.sum():5.0f} Hz  rms {20*np.log10(np.sqrt(np.mean(y**2))):6.1f} dB  {dest.stat().st_size/1024:5.0f} KB  {who}")
    for kind, name, who, make in L:
        y, rho = make(raw); n = int(round(len(y) / W * LOOP_RATE / 3)) * 3; y = ring(y, n); y -= y.mean(); y = y / np.abs(y).max() * 0.89
        dest = OUT / kind / f"{name}.wav"; wavfile.write(dest, LOOP_RATE, np.round(y * 32767).astype("<i2")); total += dest.stat().st_size; cuts[f"{kind}/{name}.wav"] = {"nguon": "+".join(who), "sha256": hashlib.sha256(dest.read_bytes()).hexdigest()}
        rows.append((kind, name, len(y) / LOOP_RATE, ""))
        S = np.abs(np.fft.rfft(y)) ** 2; f = np.fft.rfftfreq(len(y), 1 / LOOP_RATE)
        print(f"{kind}/{name:8s} {len(y)/LOOP_RATE:5.2f}s  trọng tâm {(S*f).sum()/S.sum():5.0f} Hz  rms {20*np.log10(np.sqrt(np.mean(y**2))):6.1f} dB  {dest.stat().st_size/1024:5.0f} KB  vòng lặp, mối nối giống {rho:.2f}  {'+'.join(who)}")
    lines = ["// Sinh bởi scripts/symbi/lay-mau.py, đừng sửa tay. Độ dài (giây) và độ mở miệng (0..99, mỗi mốc 25 ms) của từng mẫu thu.", "export const TAKE_DATA = {"]
    for kind in ("cat", "dog"):
        lines.append(f"  {kind}: {{"); lines += [f'    "{n}": [{s:.4f}, "{m}"],' for k, n, s, m in rows if k == kind]; lines.append("  },")
    lines.append("} as const satisfies Record<string, Record<string, readonly [sec: number, mouth: string]>>;\n")
    (ROOT / "src/core/symbi/takes.data.ts").write_text("\n".join(lines), "utf-8", newline="\n")
    (HERE / "mau-am-thanh.json").write_text(json.dumps(cuts, indent=2) + "\n", "utf-8", newline="\n")
    print(f"tổng {total/1024:.0f} KB, {len(rows)} mẫu")


main()
