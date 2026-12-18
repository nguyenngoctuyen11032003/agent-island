import { captureSources, type CaptureSource } from "../../core/smart-capture";
import { decideSmart, expandSmart, initialSmartMemory, sameSmartState, type SmartInput, type SmartMemory } from "../../core/smart-decide";
import { applyCaptureKey, keyEvidenceActive, keyEvidenceExpiry, NO_KEY_EVIDENCE, type CaptureKeyKind, type KeyEvidence } from "../../core/smart-keys";
import type { SmartSettings } from "../../core/smart-settings";
import { DEFAULT_SMART_STATE, type SmartAssistantState, type SmartState } from "../../core/smart-types";

/**
 * Dịch vụ Island thông minh (main). KHÔNG import electron: mọi thứ ngoài đi qua SmartDeps nên kiểm bằng đối tượng giả + đồng hồ giả.
 *
 * Nguyên tắc tài nguyên: công tắc tổng tắt → không timer, không tiến trình, không nghe tiền cảnh. Bật → chỉ dựng đúng phần cần:
 *  - nghe tiền cảnh (probe PowerShell DÙNG CHUNG với hồ sơ ngữ cảnh/tránh toàn màn hình, không thêm vòng dò): khi có quy tắc cần biết ứng dụng đang dùng;
 *  - dò tiến trình công cụ quay (tasklist, mỗi pollMs, tạm dừng khi máy khóa/ngủ): chỉ khi "ẩn khi chụp/quay" bật;
 *  - nghe phím chụp: chỉ khi "ẩn khi chụp/quay" + "nhận biết phím" bật;
 *  - MỘT hẹn giờ đánh thức, chỉ tồn tại khi có chuyển trạng thái đang chờ (trễ chống nhấp nháy) hoặc bằng chứng chụp sắp hết hạn.
 */
export interface SmartDeps {
  now(): number;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(h: unknown): void;
  settings(): SmartSettings;
  /** Nghe ứng dụng tiền cảnh; trả hàm hủy. `ignored` = chính Agent Island/taskbar/desktop. */
  watchForeground(cb: (fg: { exe: string; ignored: boolean } | null) => void): () => void;
  /** Hồ sơ ngữ cảnh hiện tại: có đang chơi game không, và lúc hồ sơ sắp đổi (để hẹn giờ đọc lại). */
  readProfile(): { game: boolean; pendingAt: number | null };
  listProcesses(): Promise<Set<string> | null>;
  /** Dựng bộ nghe phím; onKey phải được gọi đồng bộ trước khi hook cho phím đi tiếp. */
  startKeys(onKey: (kind: CaptureKeyKind) => void): { stop(): void } | null;
  /** Máy đang khóa/ngủ: tạm dừng dò tiến trình. */
  paused(): boolean;
  applyProtection(on: boolean): void;
  applyHidden(hidden: boolean): void;
  emit(s: SmartState): void;
  log(m: string): void;
  /** Nhịp dò tiến trình (ms). Mặc định 5000. */
  pollMs?(): number;
}

export interface SmartService {
  start(): void;
  stop(): void;
  /** Cài đặt đổi: dựng/dỡ các phần cho khớp và tính lại. Gọi lại an toàn. */
  refresh(): void;
  state(): SmartState;
  /** Renderer báo: ghim, trạng thái trợ lý, mức khẩn thông báo. */
  input(i: { pinned?: boolean; assistant?: SmartAssistantState; assistantLive?: boolean; fullscreen?: boolean; attention?: number }): void;
  /** Người dùng bấm Orb. */
  expand(): void;
  recentApps(): string[];
  sources(): CaptureSource[];
}

const ASSISTANT: readonly string[] = ["idle", "listening", "speaking", "thinking"];
/** Kiểm tra dữ liệu `unknown` từ renderer. null = sai. */
export function parseSmartInput(v: unknown): { pinned?: boolean; assistant?: SmartAssistantState; assistantLive?: boolean; fullscreen?: boolean; attention?: number } | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const r = v as Record<string, unknown>;
  const out: { pinned?: boolean; assistant?: SmartAssistantState; assistantLive?: boolean; fullscreen?: boolean; attention?: number } = {};
  if ("pinned" in r) { if (typeof r.pinned !== "boolean") return null; out.pinned = r.pinned; }
  if ("assistantLive" in r) { if (typeof r.assistantLive !== "boolean") return null; out.assistantLive = r.assistantLive; }
  if ("fullscreen" in r) { if (typeof r.fullscreen !== "boolean") return null; out.fullscreen = r.fullscreen; }
  if ("assistant" in r) { if (typeof r.assistant !== "string" || !ASSISTANT.includes(r.assistant)) return null; out.assistant = r.assistant as SmartAssistantState; }
  if ("attention" in r) { if (typeof r.attention !== "number" || !Number.isFinite(r.attention) || r.attention < 0 || r.attention > 4) return null; out.attention = Math.round(r.attention); }
  return out;
}

const MAX_RECENT = 12;

export function createSmartService(d: SmartDeps): SmartService {
  let running = false;
  let mem: SmartMemory = initialSmartMemory(d.now());
  let cur: SmartState = { ...DEFAULT_SMART_STATE };
  let fg: { exe: string; ignored: boolean } | null = null;
  let procs: Set<string> | null = null;
  let keyEv: KeyEvidence = NO_KEY_EVIDENCE;
  let pinned = false, assistant: SmartAssistantState = "idle", attention = 0;
  let assistantLive = false, fullscreen = false;
  let unwatchFg: (() => void) | undefined;
  let keys: { stop(): void } | null = null;
  let pollTimer: unknown = null;
  let polling = false;
  let wakeTimer: unknown = null;
  let appliedProtect = false, appliedHidden = false;
  let extra: number[] = [];
  let srcs: CaptureSource[] = [];
  const recent: string[] = [];

  const wantFg = (s: SmartSettings) => s.enabled && (s.hideOnCapture || s.orbOnGame || s.overrides.length > 0);
  const wantProcs = (s: SmartSettings) => s.enabled && s.hideOnCapture;
  const wantKeys = (s: SmartSettings) => s.enabled && s.hideOnCapture && s.captureKeys;

  function setProtect(on: boolean) { if (on === appliedProtect) return; appliedProtect = on; try { d.applyProtection(on); } catch (e) { d.log(`applyProtection lỗi: ${(e as Error).message}`); } }
  function setHidden(on: boolean) { if (on === appliedHidden) return; appliedHidden = on; try { d.applyHidden(on); } catch (e) { d.log(`applyHidden lỗi: ${(e as Error).message}`); } }

  function evaluate(): void {
    if (!running) return;
    const now = d.now();
    const s = d.settings();
    srcs = s.enabled && s.hideOnCapture ? captureSources(procs, fg?.exe ?? "", s.overrides) : [];
    const prof = s.enabled && s.orbOnGame ? d.readProfile() : { game: false, pendingAt: null };
    const input: SmartInput = {
      settings: s, fgExe: fg?.exe ?? "", game: prof.game, pinned, assistant, assistantLive, fullscreen,
      captureNow: srcs.length > 0 || keyEvidenceActive(keyEv, now), attention,
    };
    const r = decideSmart(input, mem, now);
    mem = r.memory;
    // Bảo vệ chụp bật NGAY trong cùng lượt tính (đồng bộ), trước khi phát sự kiện cho renderer.
    setProtect(r.state.captureProtected);
    setHidden(r.state.mode === "hidden");
    if (!sameSmartState(cur, r.state)) { cur = r.state; try { d.emit(cur); } catch (e) { d.log(`emit lỗi: ${(e as Error).message}`); } }
    else cur = { ...cur, level: r.state.level };
    // Một hẹn giờ duy nhất: sớm nhất trong (đang chờ trễ, hết hạn phím, hồ sơ sắp đổi, đọc lại sau đổi tiền cảnh).
    extra = extra.filter((t) => t > now);
    const cands: number[] = [...extra];
    if (r.wakeAt !== null) cands.push(r.wakeAt);
    const ke = keyEvidenceExpiry(keyEv, now);
    if (ke !== null) cands.push(ke + 5);
    if (prof.pendingAt !== null && prof.pendingAt > now - 1000) cands.push(Math.max(prof.pendingAt, now) + 60);
    schedule(cands.length ? Math.min(...cands) : null, now);
  }

  function schedule(at: number | null, now: number): void {
    if (wakeTimer !== null) { d.clearTimer(wakeTimer); wakeTimer = null; }
    if (at === null || !running) return;
    wakeTimer = d.setTimer(() => { wakeTimer = null; evaluate(); }, Math.max(20, at - now));
  }

  function onFg(f: { exe: string; ignored: boolean } | null): void {
    const exe = f?.exe ?? "";
    fg = f && exe ? { exe, ignored: f.ignored } : null;
    if (fg && !fg.ignored) {
      const i = recent.indexOf(exe);
      if (i >= 0) recent.splice(i, 1);
      recent.unshift(exe);
      if (recent.length > MAX_RECENT) recent.length = MAX_RECENT;
    }
    // Hồ sơ ngữ cảnh tự tính lại sau khi tiền cảnh đổi (cùng nguồn): đọc lại hai lần sau đó để bắt kết quả.
    const now = d.now();
    extra.push(now + 300, now + 1500);
    evaluate();
  }

  function pollProcs(): void {
    pollTimer = null;
    if (!running || !wantProcs(d.settings())) return;
    const again = () => { if (running && wantProcs(d.settings()) && pollTimer === null) pollTimer = d.setTimer(pollProcs, Math.max(1000, d.pollMs?.() ?? 5000)); };
    if (d.paused()) return again();
    if (polling) return;
    polling = true;
    void d.listProcesses().then((p) => {
      if (running && wantProcs(d.settings())) { procs = p; evaluate(); }
    }, () => { /* lỗi: giữ kết quả cũ */ }).finally(() => { polling = false; again(); });
  }

  function sync(): void {
    const s = d.settings();
    // Nghe tiền cảnh
    if (wantFg(s) && !unwatchFg) { try { unwatchFg = d.watchForeground(onFg); } catch (e) { d.log(`không nghe được tiền cảnh: ${(e as Error).message}`); } }
    else if (!wantFg(s) && unwatchFg) { unwatchFg(); unwatchFg = undefined; fg = null; }
    // Dò tiến trình công cụ quay
    if (wantProcs(s)) { if (pollTimer === null && !polling) pollProcs(); }
    else { if (pollTimer !== null) { d.clearTimer(pollTimer); pollTimer = null; } procs = null; }
    // Nghe phím
    if (wantKeys(s) && !keys) {
      try {
        keys = d.startKeys((kind) => { keyEv = applyCaptureKey(keyEv, kind, d.now()); evaluate(); });
      } catch (e) { d.log(`không nghe được phím chụp: ${(e as Error).message}`); }
    } else if (!wantKeys(s) && keys) { keys.stop(); keys = null; keyEv = NO_KEY_EVIDENCE; }
  }

  return {
    start() {
      if (running) return;
      running = true;
      mem = initialSmartMemory(d.now());
      sync();
      evaluate();
    },
    stop() {
      if (!running) return;
      running = false;
      if (wakeTimer !== null) { d.clearTimer(wakeTimer); wakeTimer = null; }
      if (pollTimer !== null) { d.clearTimer(pollTimer); pollTimer = null; }
      unwatchFg?.(); unwatchFg = undefined;
      keys?.stop(); keys = null;
      fg = null; procs = null; keyEv = NO_KEY_EVIDENCE; extra = []; srcs = [];
      setProtect(false); setHidden(false);
      if (cur.mode !== "normal" || cur.captureProtected) { cur = { ...DEFAULT_SMART_STATE, assistant: cur.assistant }; try { d.emit(cur); } catch { /* đang tắt */ } }
    },
    refresh() {
      if (!running) return;
      sync();
      evaluate();
    },
    state: () => cur,
    input(i) {
      if (!running) return;
      if (i.pinned !== undefined) pinned = i.pinned;
      if (i.assistant !== undefined) assistant = i.assistant;
      if (i.assistantLive !== undefined) assistantLive = i.assistantLive;
      if (i.fullscreen !== undefined) fullscreen = i.fullscreen;
      if (i.attention !== undefined) attention = i.attention;
      evaluate();
    },
    expand() {
      if (!running) return;
      mem = expandSmart(mem, d.now());
      evaluate();
    },
    recentApps: () => [...recent],
    sources: () => [...srcs],
  };
}
