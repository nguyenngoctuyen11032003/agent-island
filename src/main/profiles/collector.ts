import { CONSENT_SAFETY_MS, consentWatch, type ConsentWatch } from "./consent-watch";
import type { ForegroundFacts, ScreenShare, Signals } from "../../core/profile-types";
import { realRegQuery, readCapture, type CaptureResult } from "./capture";
import { sharedForegroundProbe } from "./foreground-shared";
import { createForegroundWatch, type ForegroundProbe, type ForegroundWatch, type Rect } from "./foreground";
import { createGameLibrary, type GameLibrary } from "./game-library";

/**
 * Bộ gom tín hiệu cho bộ nhận diện hồ sơ (M4): ghép tiền cảnh (probe thường trú) + chụp màn hình (ConsentStore) + thư viện game
 * + các đầu vào do người tích hợp tiêm (lịch, mic/camera, media, focus, idle, khóa, pin, che riêng tư, đồng hồ).
 * Phát `Signals` ngay khi tiền cảnh/chụp màn hình đổi, và nhịp tim mỗi ≤ heartbeatMs (mặc định 2 s) để bắt đầu vào kéo (idle, giờ, lịch).
 * Electron-free. Mọi phụ thuộc tiêm được; không có thì dùng bản thật (chỉ Windows).
 */

/** Đầu vào kiểu kéo: đọc đồng bộ tại thời điểm phát. Thiếu = giá trị trung tính. */
export interface CollectorInputs {
  calendarMeeting?(): Signals["calendarMeeting"];
  callApps?(): Signals["callApps"];
  media?(): Signals["media"];
  focusSession?(): boolean;
  idleSec?(): number | null;
  locked?(): boolean;
  battery?(): Signals["battery"];
  manualPrivacy?(): boolean;
  /** Có quét thư viện game không (settings.profiles.scanLibraries). Mặc định true. */
  scanLibraries?(): boolean;
  /** Danh sách app họp để phân loại chụp màn hình "yes" (settings.profiles.meetingApps). */
  meetingApps?(): readonly string[];
  now?(): number;
}

export interface CollectorDeps {
  inputs?: CollectorInputs;
  onSignals(s: Signals): void;
  /** Probe tiền cảnh (mặc định: PowerShell thật trên Windows). */
  probe?: ForegroundProbe;
  /** Dựng watch tiền cảnh (tiêm để test hoàn toàn; mặc định createForegroundWatch với probe). */
  createForeground?: (onChange: (facts: ForegroundFacts | null, qns: number) => void) => ForegroundWatch;
  islandMonitor?(): Rect | undefined;
  /** Đọc chụp màn hình (mặc định readCapture() thật; chỉ Windows). */
  readCapture?: (meetingApps: readonly string[]) => Promise<CaptureResult>;
  library?: GameLibrary;
  heartbeatMs?: number;
  captureEveryMs?: number;
  /** Báo đổi của registry ConsentStore (mặc định: bộ theo dõi chung của app). */
  consent?: ConsentWatch;
  foregroundIntervalMs?: number;
  /** Chỉ đọc registry chụp màn hình khi hàm này true (vd khi không ở chế độ tiết kiệm pin). Mặc định luôn đọc. */
  captureEnabled?(): boolean;
  log?(msg: string): void;
}

export interface SignalCollector {
  start(): void;
  stop(): void;
  /** Phát ngay một Signals (khi đầu vào kéo đổi, vd lịch). */
  poke(): void;
  /** Tính lại onIslandMonitor với mẫu tiền cảnh cuối (khi màn hình/vị trí island đổi); phát nếu có đổi. */
  refreshForeground(): void;
  /** Đổi nhịp poll cửa sổ trước mặt (ms); null = tạm dừng (máy ngủ). */
  setForegroundPace(ms: number | null): void;
  /** Signals tại thời điểm này (không phát). */
  snapshot(): Signals;
  /** Thư mục gốc thư viện game đã quét (cache; rỗng nếu tắt quét hoặc chưa xong). */
  getLibraries(): string[];
  /** Quét lại thư viện game ngay. */
  refreshLibraries(): Promise<string[]>;
}

const NEUTRAL_SHARE: CaptureResult = { screenShare: "no", apps: [] };

export function createSignalCollector(deps: CollectorDeps): SignalCollector {
  const inp = deps.inputs ?? {};
  const now = () => (inp.now ?? Date.now)();
  const library = deps.library ?? createGameLibrary({ log: deps.log });
  const heartbeatMs = deps.heartbeatMs ?? 2000;
  const captureEveryMs = deps.captureEveryMs ?? 5000;
  const safe = <T>(f: (() => T) | undefined, fallback: T): T => { if (!f) return fallback; try { return f(); } catch { return fallback; } };

  let fg: ForegroundFacts | null = null;
  let qns = 0;
  let cap: CaptureResult = NEUTRAL_SHARE;
  let running = false;
  let capBusy = false;
  let hb: ReturnType<typeof setInterval> | undefined;
  let capTimer: ReturnType<typeof setInterval> | undefined;
  let libTimer: ReturnType<typeof setInterval> | undefined;
  let watch: ForegroundWatch | undefined;

  const snapshot = (): Signals => {
    const t = now();
    const d = new Date(t);
    const idle = safe(inp.idleSec, null);
    return {
      now: t,
      minuteOfDay: d.getHours() * 60 + d.getMinutes(),
      weekday: d.getDay(),
      calendarMeeting: safe(inp.calendarMeeting, "none"),
      callApps: safe(inp.callApps, []),
      foreground: fg,
      qns,
      media: safe(inp.media, null),
      focusSession: safe(inp.focusSession, false),
      screenShare: cap.screenShare as ScreenShare,
      captureApps: cap.apps,
      idleSec: typeof idle === "number" && Number.isFinite(idle) && idle >= 0 ? Math.floor(idle) : null,
      locked: safe(inp.locked, false),
      battery: safe(inp.battery, null),
      manualPrivacy: safe(inp.manualPrivacy, false),
    };
  };
  const emit = () => {
    if (!running) return;
    try { deps.onSignals(snapshot()); } catch (e) { deps.log?.(`onSignals lỗi: ${(e as Error).message}`); }
  };

  /** Lần đọc gần nhất; -Infinity = phải đọc ở nhịp tới (chưa đọc, hoặc vừa bị tắt vì tiết kiệm pin nên có thể đã bỏ lỡ thay đổi). */
  let capAt = -Infinity;
  /** Có báo đổi đúng lúc đang đọc: đọc thêm một lượt, không để kết quả cũ nằm lại tới lượt dự phòng. */
  let capAgain = false;
  const doCapture = async () => {
    if (!running) return;
    if (capBusy) { capAgain = true; return; }
    // Đang thấy có chia sẻ thì vẫn đọc tới lúc hết, không thì hồ sơ kẹt ở "đang chia sẻ màn hình" suốt thời gian tiết kiệm pin.
    if (cap.screenShare === "no" && deps.captureEnabled && !safe(deps.captureEnabled, true)) { capAt = -Infinity; return; }
    capBusy = true; capAt = now();
    try {
      const meeting = safe(inp.meetingApps, undefined);
      let unknown = false;
      const query = (k: string) => realRegQuery(k).catch((e) => { unknown = true; throw e; });
      const r = deps.readCapture ? await deps.readCapture(meeting ?? []) : await readCapture({ query, ...(meeting ? { meetingApps: meeting } : {}) });
      if (!running) return;
      if (unknown) { capAt = -Infinity; return; } // không đọc được ≠ hết chia sẻ: giữ kết quả cũ, nhịp tới đọc lại
      const changed = r.screenShare !== cap.screenShare || r.apps.join("|") !== cap.apps.join("|");
      cap = r;
      if (changed) emit();
    } catch (e) { deps.log?.(`đọc chụp màn hình lỗi: ${(e as Error).message}`); }
    finally { capBusy = false; if (capAgain) { capAgain = false; void doCapture(); } }
  };
  const doLibrary = () => {
    if (safe(inp.scanLibraries, true)) void library.get().catch(() => { /* quét lỗi: giữ cache cũ */ });
  };

  // Có theo dõi registry (consent-watch): đọc khi có báo đổi, chỉ đọc dự phòng mỗi phút. Không có thì hỏi theo nhịp cũ.
  const consent = deps.consent ?? consentWatch;
  let offConsent: (() => void) | undefined;
  const pollCapture = () => { if (!capBusy && !(consent.live() && now() - capAt < CONSENT_SAFETY_MS)) void doCapture(); };

  let lastPace: number | null | undefined;
  return {
    start() {
      if (running) return;
      running = true;
      const onFg = (f: ForegroundFacts | null, q: number) => { fg = f; qns = q; emit(); };
      watch = deps.createForeground
        ? deps.createForeground(onFg)
        : createForegroundWatch({ probe: deps.probe ?? (process.platform === "win32" ? sharedForegroundProbe() : undefined), onChange: onFg, intervalMs: deps.foregroundIntervalMs, islandMonitor: deps.islandMonitor, log: deps.log });
      watch.start();
      if (lastPace !== undefined) watch.setPace?.(lastPace);
      hb = setInterval(emit, heartbeatMs);
      capTimer = setInterval(pollCapture, captureEveryMs);
      offConsent = consent.on(() => { void doCapture(); });
      libTimer = setInterval(doLibrary, 10 * 60_000);
      for (const t of [hb, capTimer, libTimer]) (t as { unref?: () => void }).unref?.();
      void doCapture();
      doLibrary();
      emit();
    },
    stop() {
      running = false;
      for (const t of [hb, capTimer, libTimer]) if (t) clearInterval(t);
      hb = capTimer = libTimer = undefined;
      offConsent?.(); offConsent = undefined; capAt = -Infinity;
      watch?.stop(); watch = undefined;
      fg = null; qns = 0; cap = NEUTRAL_SHARE;
    },
    poke: emit,
    refreshForeground: () => watch?.refresh(),
    setForegroundPace: (ms) => { lastPace = ms; watch?.setPace?.(ms); },
    snapshot,
    getLibraries: () => (safe(inp.scanLibraries, true) ? library.cached() : []),
    refreshLibraries: () => library.refresh(),
  };
}
