import { sameAccelerator } from "./hotkey";
import { isMediaApp } from "./profile-detect";
import { makeResult, type CheckResult, type Finding, type TroubleId } from "./trouble-model";

/**
 * Khắc phục sự cố: HÀM THUẦN biến sự kiện đã dò thật (xem trouble-facts.ts / features/trouble.ts) thành danh sách phát hiện.
 * Không đọc đồng hồ, không IO: test bằng sự kiện giả. Thứ tự phát hiện = thứ tự hiển thị (điều quan trọng nhất đứng trước).
 */

// ---------------------------------------------------------------- Thông báo không hiện

export interface NotificationsFacts {
  /** Module "notifications" bật. */
  moduleOn: boolean;
  /** Lỗi của module (nếu đang ở trạng thái error). */
  moduleError?: string;
  /** Chép thông báo Windows lên island: đã đồng ý và đang bật. */
  mirrorOn: boolean;
  /** Quyền đọc thông báo Windows: Allowed | Denied | Unspecified | starting | off | unsupported | error. */
  access: string;
  /** Không làm phiền do người dùng đặt (tạm tắt 30 phút/1 giờ) còn hiệu lực. */
  dndManual: boolean;
  /** Một module khác đang giữ Không làm phiền (họp, gọi, tập trung…). */
  dndHost: boolean;
  /** Đang trong phiên tập trung. */
  focusSession: boolean;
  /** SHQueryUserNotificationState: 1..7; 0 = không đọc được. 6 = Windows đang ở chế độ Không làm phiền/Focus Assist. */
  qns: number;
  /** Kết quả thông báo thử: null = không chạy (module tắt). */
  test: { pushed: boolean; listed: boolean } | null;
  /** Nguồn hộp thư đang lỗi (đã lọc). */
  sourceProblems: Array<{ label: string; status: string }>;
  /** Chế độ riêng tư (ẩn nội dung). */
  privacyMode: boolean;
}

export function evalNotifications(f: NotificationsFacts): Finding[] {
  const out: Finding[] = [];
  if (f.moduleError) out.push({ code: "moduleError", level: "bad", params: { error: f.moduleError }, fix: ["goto-health"] });
  if (!f.moduleOn) out.push({ code: "moduleOff", level: "warn", fix: ["goto-features"] });
  else if (f.test) {
    if (f.test.pushed && f.test.listed) out.push({ code: "testOk", level: "ok" });
    else out.push({ code: "testFail", level: "bad", fix: ["goto-health"] });
  }
  if (f.dndManual) out.push({ code: "dndManual", level: "warn" });
  if (f.dndHost) out.push({ code: "dndHost", level: "info" });
  if (f.focusSession) out.push({ code: "focusSession", level: "info" });
  if (f.qns === 6) out.push({ code: "focusAssist", level: "warn", fix: ["open-win-notifications"] });
  else if (f.qns === 3 || f.qns === 4) out.push({ code: "winFullscreen", level: "info" });
  else if (f.qns === 2) out.push({ code: "winBusy", level: "info" });
  else if (f.qns >= 1) out.push({ code: "winAccepts", level: "ok" });
  else out.push({ code: "qnsUnknown", level: "info" });
  if (f.mirrorOn) {
    if (f.access === "Allowed") out.push({ code: "accessOk", level: "ok" });
    else if (f.access === "Denied") out.push({ code: "accessDenied", level: "bad", fix: ["open-win-privacy-notifications"] });
    else if (f.access === "Unspecified") out.push({ code: "accessUnspecified", level: "warn", fix: ["open-win-privacy-notifications"] });
    else if (f.access === "error") out.push({ code: "accessError", level: "warn", fix: ["goto-health"] });
    else out.push({ code: "accessPending", level: "info" });
  } else if (f.moduleOn) {
    out.push({ code: "mirrorOff", level: "info", fix: ["goto-notify"] });
  }
  for (const s of f.sourceProblems.slice(0, 3)) out.push({ code: "sourceBad", level: "warn", params: { label: s.label, status: s.status }, fix: ["goto-inbox"] });
  if (f.privacyMode) out.push({ code: "privacyBody", level: "info" });
  return out;
}

// ---------------------------------------------------------------- Hook không hoạt động

export interface HookAgentFacts {
  id: string;
  name: string;
  /** Công cụ có trên máy? null = chưa biết. */
  found: boolean | null;
  /** App cài được hook cho agent này. */
  canInstall: boolean;
  installed: boolean;
  outdated: boolean;
  /** Claude Code/Codex: hook đã cài chạy bằng PowerShell, không cần Node.js. */
  powershell?: boolean;
  error?: string;
}
export interface HooksFacts {
  agentsOn: boolean;
  moduleError?: string;
  agents: HookAgentFacts[];
  /** Node.js chạy được (hook là script Node). null = không dò được. */
  nodeOk: boolean | null;
  /** Thiếu Node.js thì hook Claude Code/Codex chạy bằng PowerShell được (Windows). */
  psFallback?: boolean;
  /** Máy chủ nhận sự kiện hook đang nghe. null = không dò được. */
  serverOk: boolean | null;
  port: number;
  /** Số byte sự kiện hook đang xếp hàng trong spool (hook ghi vào đó khi không gửi được cho app). */
  spoolBytes: number;
  /** Lần cuối nhận sự kiện từ một agent (ms epoch) và số phiên còn sống. */
  lastEventAt?: number;
  now: number;
  liveSessions: number;
}

export function evalHooks(f: HooksFacts): Finding[] {
  const out: Finding[] = [];
  if (f.moduleError) out.push({ code: "moduleError", level: "bad", params: { error: f.moduleError }, fix: ["goto-health"] });
  if (!f.agentsOn) out.push({ code: "agentsOff", level: "warn", fix: ["goto-features"] });
  if (f.serverOk === false) out.push({ code: "serverDown", level: "bad", params: { port: f.port }, fix: ["goto-advanced"] });
  else if (f.serverOk === true) out.push({ code: "serverOk", level: "ok", params: { port: f.port } });
  if (f.nodeOk === false) {
    // Còn hook đang gọi `node` (hoặc hệ không có đường PowerShell) mới là lỗi.
    const needsNode = !f.psFallback || f.agents.some((a) => a.canInstall && a.installed && !a.powershell);
    out.push(needsNode ? { code: "nodeMissing", level: "bad" } : { code: "nodeFallback", level: "info" });
  }
  const installable = f.agents.filter((a) => a.canInstall);
  const missing: string[] = [];
  for (const a of installable) {
    if (a.error) out.push({ code: "agentError", level: "warn", params: { name: a.name, error: a.error }, fix: ["goto-agents"] });
    else if (a.installed && a.outdated) out.push({ code: "hookOutdated", level: "warn", params: { name: a.name }, fix: ["goto-agents"] });
    else if (a.installed) out.push({ code: "hookOk", level: "ok", params: { name: a.name } });
    else if (a.found === false) missing.push(a.name);
    else out.push({ code: "hookMissing", level: "warn", params: { name: a.name }, fix: ["goto-agents"] });
  }
  // Nhiều agent không có trên máy → MỘT dòng (không để chục dòng "không tìm thấy" lấn át điều quan trọng).
  if (missing.length) out.push({ code: "agentNotFound", level: "info", params: { name: missing.join(", ") }, fix: ["goto-agents"] });
  if (f.spoolBytes > 0) out.push({ code: "spool", level: "warn", params: { kb: Math.max(1, Math.round(f.spoolBytes / 1024)) }, fix: ["goto-agents"] });
  const anyInstalled = installable.some((a) => a.installed);
  if (anyInstalled) {
    if (f.lastEventAt === undefined) out.push({ code: "noEvents", level: "info" });
    else out.push({ code: "lastEvent", level: "ok", params: { min: Math.max(0, Math.round((f.now - f.lastEventAt) / 60_000)), live: f.liveSessions } });
  }
  return out;
}

// ---------------------------------------------------------------- Island ở sai màn hình

export interface DisplayFact { id: number; label: string; primary: boolean; scale: number; w: number; h: number; internal: boolean }
export interface DisplayFacts {
  islandAlive: boolean;
  islandVisible: boolean;
  displays: DisplayFact[];
  /** Lựa chọn trong Cài đặt: "primary" | "cursor" | id màn hình. */
  choice: "primary" | "cursor" | number;
  /** Lần đặt vị trí gần nhất: màn hình đã đặt và có phải màn hình dự phòng không. */
  placedId?: number;
  fellBack?: boolean;
  /** Màn hình đang chứa tâm cửa sổ island; null = tâm nằm ngoài mọi màn hình. */
  islandDisplayId: number | null;
}

export function evalDisplay(f: DisplayFacts): Finding[] {
  const out: Finding[] = [];
  const name = (id: number | null | undefined) => f.displays.find((d) => d.id === id)?.label ?? `#${id ?? "?"}`;
  if (!f.islandAlive) return [{ code: "islandGone", level: "bad", fix: ["goto-health"] }];
  if (f.displays.length === 0) return [{ code: "noDisplays", level: "info" }];
  if (f.islandDisplayId === null) out.push({ code: "offscreen", level: "bad", fix: ["replace-island", "goto-general"] });
  if (f.fellBack && typeof f.choice === "number") out.push({ code: "chosenMissing", level: "warn", params: { id: f.choice, now: name(f.placedId) }, fix: ["goto-general"] });
  if (f.islandDisplayId !== null && f.placedId !== undefined && f.choice !== "cursor" && f.islandDisplayId !== f.placedId) {
    out.push({ code: "movedAway", level: "warn", params: { expected: name(f.placedId), actual: name(f.islandDisplayId) }, fix: ["replace-island"] });
  }
  if (f.islandDisplayId !== null && !(f.fellBack && typeof f.choice === "number")) {
    const d = f.displays.find((x) => x.id === f.islandDisplayId)!;
    const where = f.choice === "cursor" ? "cursor" : f.choice === "primary" ? "primary" : "picked";
    out.push({ code: where === "cursor" ? "onCursorDisplay" : "placedOk", level: "ok", params: { name: d.label, w: d.w, h: d.h, scale: Math.round(d.scale * 100), primary: d.primary ? 1 : 0 } });
  }
  if (f.displays.length > 1) out.push({ code: "manyDisplays", level: "info", params: { n: f.displays.length, list: f.displays.map((d) => `${d.label}${d.primary ? "*" : ""}`).join(", ") }, fix: ["open-win-display"] });
  if (!f.islandVisible) out.push({ code: "islandHidden", level: "info" });
  return out;
}

// ---------------------------------------------------------------- Trùng phím tắt

export interface HotkeyFact {
  /** Khóa cài đặt (hotkey, assistantHotkey…). */
  key: string;
  accelerator: string;
  /** Tính năng của phím đang bật (phím của module tắt thì không đăng ký). */
  active: boolean;
  /** Chuỗi đã hợp lệ theo Electron. */
  valid: boolean;
  /** globalShortcut.isRegistered; null = không hỏi được. */
  registered: boolean | null;
}
export interface HotkeysFacts {
  items: HotkeyFact[];
  /** ctx.hotkeyFailed: phím app đã thử đăng ký nhưng thất bại (bị app khác chiếm). */
  failed: string[];
  /** Ctrl hai lần bật (không phải phím tắt toàn cục; chỉ để biết). */
  doubleCtrl: boolean;
}

export function evalHotkeys(f: HotkeysFacts): Finding[] {
  const out: Finding[] = [];
  const act = f.items.filter((i) => i.active && i.accelerator);
  const bad = new Set<string>();
  for (const i of act) {
    if (!i.valid) { out.push({ code: "invalid", level: "bad", params: { key: i.key, acc: i.accelerator }, fix: ["goto-hotkeys"] }); bad.add(i.key); }
  }
  for (let a = 0; a < act.length; a++) {
    for (let b = a + 1; b < act.length; b++) {
      const x = act[a]!, y = act[b]!;
      if (x.valid && y.valid && sameAccelerator(x.accelerator, y.accelerator)) { out.push({ code: "duplicate", level: "bad", params: { a: x.key, b: y.key, acc: x.accelerator }, fix: ["goto-hotkeys"] }); bad.add(x.key); bad.add(y.key); }
    }
  }
  for (const i of act) {
    if (bad.has(i.key) || !i.valid) continue;
    if (f.failed.some((k) => sameAccelerator(k, i.accelerator))) { out.push({ code: "taken", level: "bad", params: { key: i.key, acc: i.accelerator }, fix: ["goto-hotkeys"] }); bad.add(i.key); }
    else if (i.registered === false) { out.push({ code: "notRegistered", level: "warn", params: { key: i.key, acc: i.accelerator }, fix: ["goto-hotkeys"] }); bad.add(i.key); }
  }
  const okCount = act.filter((i) => !bad.has(i.key) && i.valid && i.registered === true).length;
  if (okCount > 0) out.push({ code: "registeredOk", level: "ok", params: { n: okCount } });
  if (act.length === 0) out.push({ code: "noHotkeys", level: "info", fix: ["goto-hotkeys"] });
  if (f.doubleCtrl) out.push({ code: "doubleCtrl", level: "info" });
  return out;
}

// ---------------------------------------------------------------- Game chặn island

export interface FullscreenFacts {
  /** "Nhường chỗ khi toàn màn hình" bật (Cài đặt › Island thông minh, mặc định TẮT). */
  avoid: boolean;
  /** Island đang nhường chỗ ngay lúc này. */
  yielding: boolean;
  /** Mẫu cửa sổ trước mặt (null = dò không ra / không có cửa sổ). */
  fg: { exe: string; covers: boolean; zoomed: boolean; ignored: boolean } | null;
  /** SHQueryUserNotificationState (3 = game Direct3D độc quyền, 4 = trình chiếu). 0 = không đọc được. */
  qns: number;
  exceptions: string[];
  /** "Cả trình duyệt/trình phát video" (mặc định tắt): bật thì video toàn màn hình cũng làm island ẩn. */
  includeMedia?: boolean;
  /** Island thông minh đang giữ island ở chế độ nào. */
  smartMode: "normal" | "orb" | "hidden";
  /** Tiến trình dò chạy được (false = PowerShell bị chặn…). */
  probeOk: boolean;
  /** Cửa sổ phía trước chính là Agent Island (ví dụ cửa sổ Cài đặt đang chứa nút bấm): không biết được game/app khác có chặn island không. */
  selfFg?: boolean;
}

export function evalFullscreen(f: FullscreenFacts): Finding[] {
  const out: Finding[] = [];
  if (!f.probeOk) out.push({ code: "probeFail", level: "warn", fix: ["goto-health"] });
  const exe = f.fg?.exe ?? "";
  const excepted = !!exe && f.exceptions.some((e) => e.trim().toLowerCase().replace(/\.exe$/, "") === exe);
  const exclusive = f.qns === 3 || f.qns === 4;
  const covering = !!f.fg && f.fg.covers && !f.fg.zoomed && !f.fg.ignored;
  const shown = exclusive || covering;
  const p = { exe: exe || "?" };
  if (f.yielding) out.push({ code: "yielding", level: "info", params: p, fix: ["goto-smart"] });
  else if (shown) {
    if (f.avoid && !f.includeMedia && !excepted && !exclusive && isMediaApp(exe)) out.push({ code: "mediaExempt", level: "info", params: p, fix: ["goto-smart"] });
    else if (excepted) out.push({ code: "excepted", level: "info", params: p, fix: ["goto-smart"] });
    else if (!f.avoid) out.push({ code: exclusive ? "exclusiveAvoidOff" : "avoidOff", level: exclusive ? "warn" : "info", params: p, fix: ["goto-smart"] });
    else out.push({ code: exclusive ? "exclusiveNotYielding" : "fullscreenNotYielding", level: "warn", params: p, fix: ["goto-smart"] });
  } else if (f.selfFg) out.push({ code: "selfForeground", level: "info" });
  else out.push({ code: "noFullscreenNow", level: "ok", params: p });
  if (f.smartMode === "orb") out.push({ code: "orbMode", level: "info" });
  else if (f.smartMode === "hidden") out.push({ code: "smartHidden", level: "info" });
  if (!f.avoid && !shown) out.push({ code: "avoidDisabled", level: "info", fix: ["goto-smart"] });
  return out;
}

// ---------------------------------------------------------------- Gộp

export type EvalFacts = {
  notifications: NotificationsFacts; hooks: HooksFacts; display: DisplayFacts; hotkeys: HotkeysFacts; fullscreen: FullscreenFacts;
};
export function evaluate<K extends TroubleId>(id: K, facts: EvalFacts[K], at: number, ms: number): CheckResult {
  const fn = { notifications: evalNotifications, hooks: evalHooks, display: evalDisplay, hotkeys: evalHotkeys, fullscreen: evalFullscreen }[id] as (f: EvalFacts[K]) => Finding[];
  return makeResult(id, fn(facts), at, ms);
}
