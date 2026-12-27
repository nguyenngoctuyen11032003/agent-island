"""Cắt và làm sạch các bản thu thú cưng (offline, chỉ người phát triển chạy).

  python -I scripts/symbi/lay-mau.py <thư mục bản thu gốc>

Cần ffmpeg, numpy, scipy. Đọc nguồn ở nguon-am-thanh.json; ghi WAV 16-bit mono vào src/renderer/symbi/sounds/<con>/ và bảng độ dài, độ mở miệng
vào src/core/symbi/takes.data.ts, sổ nguồn của từng mẫu vào mau-am-thanh.json. Cùng đầu vào thì ra cùng tệp.
Mỗi mẫu: lọc nền dưới, khử ồn theo phổ của đoạn lặng ngay trong bản thu, đổi cao độ cho nhỏ con hơn, cắt sát chỗ bật tiếng, êm hai đầu.
"""
import hashlib, json, math, subprocess, sys
from pathlib import Path
import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, fftconvolve, istft, resample_poly, sosfiltfilt, stft

sys.stdout.reconfigure(encoding="utf-8")
HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
OUT = ROOT / "src/renderer/symbi/sounds"
W = 48_000  # làm việc ở 48 kHz rồi mới hạ xuống
STEP = 0.025  # giây mỗi mốc độ mở miệng

# con, tên, nguồn, từ, đến (giây trong bản gốc), cao độ ×, tần số ra, lọc dưới (Hz), đoạn lặng để học ồn, mức khử (dB), tắt đuôi (giây), tùy chọn
T = [
    ("cat", "call-1", "meo-duc-goi", 3.98, 5.12, 1.22, 16000, 300, (6.2, 6.9), 16, 0.22, {"even": 0.6, "top": 2700, "air": 0.25}),
    ("cat", "call-2", "meo-jorge", 32.42, 33.22, 0.94, 16000, 420, (31.4, 32.0), 20, 0.2, {"even": 0.6, "top": 5200}),
    ("cat", "call-3", "meo-xiem", 0.26, 1.06, 1.06, 24000, 200, (0.0, 0.1), 0, 0.12, {}),
    ("cat", "call-4", "meo-jorge", 5.86, 6.62, 0.92, 16000, 420, (6.9, 7.9), 20, 0.18, {"even": 0.6, "top": 5200}),
    ("cat", "call-5", "meo-duc-doi", 14.95, 16.18, 1.32, 16000, 260, (17.7, 18.0), 14, 0.2, {"even": 0.6, "top": 2700, "air": 0.25}),
    ("cat", "mew-1", "meo-jorge", 26.86, 27.42, 1.08, 16000, 420, (27.6, 27.95), 20, 0.16, {"even": 0.6, "top": 5200}),
    ("cat", "mew-2", "meo-jorge", 33.78, 34.40, 1.22, 16000, 420, (34.65, 35.1), 20, 0.18, {"even": 0.6, "top": 5200}),
    ("cat", "mew-3", "meo-jorge", 1.32, 1.88, 1.16, 16000, 420, (6.9, 7.9), 20, 0.16, {"even": 0.6, "top": 5200}),
    ("cat", "mew-4", "meo-jorge", 41.95, 42.50, 1.26, 16000, 420, (42.7, 43.2), 20, 0.12, {"even": 0.6, "top": 5200}),
    ("cat", "hiss-1", "meo-khe", 1.32, 1.90, 1.06, 24000, 300, (0.1, 0.6), 10, 0.3, {"decay": 3.2}),
    ("cat", "hiss-2", "meo-khe", 1.52, 2.05, 1.16, 24000, 300, (0.1, 0.6), 10, 0.22, {"decay": 4.2}),
    ("cat", "hiss-3", "meo-khe", 1.40, 2.05, 0.96, 24000, 300, (0.1, 0.6), 10, 0.3, {"decay": 2.6}),
    ("dog", "bark-1", "cho-sua", 2.54, 2.98, 1.42, 16000, 220, (3.3, 3.6), 10, 0.14, {"decay": 9, "hold": 0.12, "air": 0.35}),
    ("dog", "bark-2", "cho-sua", 3.71, 3.98, 1.34, 16000, 220, (3.3, 3.6), 10, 0.1, {"decay": 9, "hold": 0.12, "air": 0.35}),
    ("dog", "bark-3", "cho-sua", 8.27, 8.70, 1.50, 16000, 220, (3.3, 3.6), 10, 0.14, {"decay": 9, "hold": 0.12, "air": 0.35}),
    ("dog", "bark-4", "cho-sua", 6.24, 6.55, 1.38, 16000, 220, (3.3, 3.6), 10, 0.1, {"decay": 9, "hold": 0.12, "air": 0.35}),
    ("dog", "bark-5", "cho-sua", 4.02, 4.26, 1.46, 16000, 220, (3.3, 3.6), 10, 0.09, {"decay": 9, "hold": 0.12, "air": 0.35}),
    ("dog", "yap-1", "cho-sua", 2.54, 2.98, 2.05, 24000, 360, (3.3, 3.6), 10, 0.1, {"decay": 7, "hold": 0.1, "air": 0.35}),
    ("dog", "yap-2", "cho-con", 3.36, 3.86, 1.12, 16000, 760, (24.4, 25.1), 20, 0.14, {"top": 5200}),
    ("dog", "yap-3", "cho-con", 4.60, 4.96, 0.96, 16000, 760, (24.4, 25.1), 20, 0.14, {"top": 5200}),
    ("dog", "whine-1", "cho-con", 21.77, 22.06, 0.86, 16000, 760, (24.4, 25.1), 20, 0.1, {"top": 5200}),
    ("dog", "whine-2", "cho-con", 22.72, 23.12, 0.84, 16000, 760, (24.4, 25.1), 20, 0.12, {"top": 5200}),
    ("dog", "whine-3", "cho-con", 25.70, 26.28, 0.84, 16000, 760, (24.4, 25.1), 20, 0.16, {"top": 5200}),
    ("dog", "whine-4", "cho-con", 26.40, 26.92, 0.86, 16000, 760, (24.4, 25.1), 20, 0.16, {"top": 5200}),
    ("dog", "pant-1", "cho-tho", 1.14, 1.44, 1.45, 16000, 260, (13.2, 13.4), 8, 0.09, {"in": 0.035, "top": 4400}),
    ("dog", "pant-2", "cho-tho", 2.75, 3.10, 1.55, 16000, 260, (13.2, 13.4), 8, 0.1, {"in": 0.035, "top": 4400}),
    ("dog", "pant-3", "cho-tho", 3.55, 3.86, 1.45, 16000, 260, (13.2, 13.4), 8, 0.09, {"in": 0.035, "top": 4400}),
    ("dog", "pant-4", "cho-tho", 16.17, 16.48, 1.45, 16000, 260, (13.2, 13.4), 8, 0.09, {"in": 0.035, "top": 4400}),
    ("dog", "pant-5", "cho-tho", 16.81, 17.03, 1.15, 16000, 260, (13.2, 13.4), 8, 0.08, {"in": 0.035, "top": 4400}),
]


T += [
    ("cat", "yawn-1", "meo-ngap", 0.235, 1.46, 1.05, 16000, 260, (0.95, 1.05), 14, 0.35, {"in": 0.06, "top": 4200, "even": 0.55, "dip": (0.265, 0.045)}),
    ("dog", "sniff-1", "cho-khit", 0.05, 0.225, 1.0, 16000, 260, (0.55, 0.68), 10, 0.06, {"in": 0.03, "top": 5200}),
    ("dog", "sniff-2", "cho-khit", 0.30, 0.45, 1.0, 16000, 260, (0.55, 0.68), 10, 0.06, {"in": 0.03, "top": 5200}),
    ("dog", "sniff-3", "cho-khit", 1.68, 2.16, 1.0, 16000, 260, (0.55, 0.68), 10, 0.12, {"in": 0.12, "top": 5200}),
]


# Vòng lặp nền: 12 kHz là đủ (bản thu gần như không có gì trên 5,5 kHz). Mỗi vòng dài đúng bội số 3 mẫu để đổi sang 32 kHz vẫn tròn mẫu.
LOOP_RATE = 12_000


def tone(x, *p):
    """Chỉnh âm sắc không lệch pha: p là các cặp (Hz, dB), nối thẳng theo thang log."""
    f = np.fft.rfftfreq(len(x), 1 / W); g = np.interp(np.log(np.maximum(f, 1)), np.log([q[0] for q in p]), [q[1] for q in p])
    return np.fft.irfft(np.fft.rfft(x) * 10 ** (g / 20), len(x))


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


def cat_purr(raw):
    x = raw["meo-gu"][int(224 * W): int(262 * W)]; x = body(calm(band(x, 110, 5400), 1.1, 0.85), 8, 0.72)
    return seam(tone(x, (100, -7), (250, -4), (500, 1), (900, 6), (1800, 6), (2800, 3), (4500, -3), (5600, -16)), 7.6, 0.45)


def cat_sleep(raw):
    x = raw["meo-gu"][int(138 * W): int(158 * W)]; x = body(stretch(calm(band(x, 110, 5400), 1.5, 0.7), 1.45), 7, 0.62)
    return seam(tone(x, (100, -9), (250, -5), (450, 1), (800, 7), (1500, 9), (3000, 8), (5000, 6), (5600, -10)), 7.4, 0.5)


def dog_pant(raw):
    x = raw["cho-hong-hoc"]; y = band(x[int(7.6 * W): int(15.2 * W)], 180, 4600); y = denoise(y, band(x[int(4.7 * W): int(5.5 * W)], 180, 4600), 10)
    return seam(tone(calm(y, 1.4, 0.6), (180, -4), (400, 0), (1200, 1), (2500, 0), (4600, -10)), 4.4, 0.12)


def dog_sleep(raw):
    x = raw["tho-mui"]; y = band(x[int(0.4 * W): int(15.6 * W)], 230, 5600); y = denoise(y, band(x[int(7.62 * W): int(7.75 * W)], 230, 5600), 8)
    # hơi ra dịu lại, hơi vào nghe rõ hơn: con vật ngủ thở đều chứ không phì
    y = tone(calm(y, 0.7, 0.6, 160), (200, 5), (450, 7), (900, 4), (1500, -5), (2500, -14), (4000, -24), (5600, -36)); y /= np.sqrt(np.mean(y**2))
    # ngáy khe khẽ ở hơi hít vào: mấy hơi khịt của chó pug, kéo dài và hạ giọng
    pug = raw["cho-pug"]; cut = [stretch(np.pad(band(resample_poly(pug[int(a * W): int(b * W)], 5, 4), 120, 2200), int(0.05 * W)), 3, 0.07, 0.02) for a, b in ((15.93, 16.18), (15.52, 15.79), (16.35, 16.60), (17.20, 17.46))]
    for i, at in enumerate((2.95, 6.05, 9.2, 12.45)):
        s = cut[i % len(cut)]; s = s / np.sqrt(np.mean(s**2)) * np.sin(np.linspace(0, math.pi, len(s))) ** 1.5; p = int((at - 0.35) * W); n = min(len(s), len(y) - p); y[p: p + n] += s[:n] * 0.75
    return seam(y, 6.35, 0.18, 0.3)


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


def sparkle(x, k, top):
    """Bản thu chỉ tới khoảng 4 kHz: sinh lại chút họa âm phía trên từ chính dải 2–4 kHz cho bớt như qua điện thoại."""
    h = band(x, 1700, 3900)
    e = np.abs(h) * h / (np.sqrt(np.mean(h**2)) * 3 + 1e-9)
    s = band(e + np.maximum(h, 0) * 0.8, 3900, min(top, 7600))
    return x + s * k


def even(x, rate, k):
    """San độ to chậm: phòng dội làm giọng lúc to lúc nhỏ; nâng chỗ hụt lên theo cỡ `k`, chỗ gần im thì để yên."""
    n = int(0.05 * rate) | 1; w = np.hanning(n + 2)[1:-1]; w /= w.sum()
    e = np.sqrt(np.convolve(x**2, w, "same")); top = np.percentile(e, 90)
    g = (top / np.maximum(e, top * 0.12)) ** k
    return x * np.convolve(np.pad(g, n // 2, mode="edge"), w, "valid")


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
        if "air" in o: y = sparkle(y, o["air"], rate * 0.46)
        # nhanh lên bao nhiêu thì cao lên bấy nhiêu, như con vật nhỏ hơn
        q = round(rate / pitch); y = resample_poly(y, q, W) if rate != W else y
        if "dip" in o: at, wide = o["dip"]; y = y - (1 - 0.15) * y * np.exp(-(((np.arange(len(y)) / rate - at) / (wide / 2)) ** 4))
        if "even" in o: y = even(y, rate, o["even"])
        y = y / (np.abs(y).max() + 1e-9); t = np.arange(len(y)) / rate
        # cắt sát chỗ bật tiếng: tiếng vang lên đúng lúc hình bắt đầu
        if "in" not in o:
            first = int(np.argmax(np.abs(y) > 0.06)); y = y[max(0, first - int(0.004 * rate)):]; t = np.arange(len(y)) / rate
        if "decay" in o: y = y * np.exp(-o["decay"] * np.maximum(0, t - o.get("hold", 0.06)))
        rise = max(3, int(o.get("in", 0.005) * rate)); fall = int(tail * rate)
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
