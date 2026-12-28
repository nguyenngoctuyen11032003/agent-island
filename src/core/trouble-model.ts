/**
 * Khắc phục sự cố (Gói 12 — g12-docs): kiểu dùng chung giữa main (dò thật) và renderer (hiển thị). THUẦN: không electron, không node.
 *
 * Mỗi mục (TroubleId) có một lần "Kiểm tra tự động": main thu SỰ KIỆN thật của máy (trạng thái module, hook đã cài, màn hình, phím tắt đã đăng ký,
 * app toàn màn hình…), hàm thuần ở trouble-eval.ts biến sự kiện thành danh sách phát hiện (Finding). Renderer chỉ dịch `code` ra câu vi/en
 * (khóa `f_<code>` = điều tìm thấy, `x_<code>` = cách sửa) và vẽ nút cho từng hành động sửa (FixAction).
 */

export const TROUBLE_IDS = ["notifications", "hooks", "display", "hotkeys", "fullscreen"] as const;
export type TroubleId = (typeof TROUBLE_IDS)[number];
export const isTroubleId = (v: unknown): v is TroubleId => typeof v === "string" && (TROUBLE_IDS as readonly string[]).includes(v);

/** ok: ổn · info: chỉ để biết · warn: nên xem · bad: đang hỏng. */
export type Level = "ok" | "info" | "warn" | "bad";
export const LEVEL_RANK: Readonly<Record<Level, number>> = { ok: 0, info: 1, warn: 2, bad: 3 };

/**
 * Hành động sửa. Hai nhóm:
 *  - `open-*` / `replace-island`: main làm thật qua `trouble:fix` (URI cố định, không nhận chuỗi từ renderer).
 *  - `goto-*`: renderer chuyển sang đúng trang Cài đặt (kênh `app:settings`, hash chữ thường không dấu).
 */
export const MAIN_FIXES = ["open-win-notifications", "open-win-privacy-notifications", "open-win-display", "replace-island"] as const;
export type MainFix = (typeof MAIN_FIXES)[number];
export const isMainFix = (v: unknown): v is MainFix => typeof v === "string" && (MAIN_FIXES as readonly string[]).includes(v);

/** Trang đích của nút "Mở trang …" (hash dạng #id, id là trang Cài đặt có thật). */
export const GOTO_PAGES = { "goto-features": "#features", "goto-notify": "#notify", "goto-inbox": "#inbox", "goto-agents": "#agents", "goto-hotkeys": "#hotkeys", "goto-peeks": "#peeks", "goto-smart": "#smart", "goto-general": "#general", "goto-advanced": "#advanced", "goto-health": "#health" } as const;
export type GotoFix = keyof typeof GOTO_PAGES;
export type FixAction = MainFix | GotoFix;
export const isGotoFix = (v: string): v is GotoFix => Object.prototype.hasOwnProperty.call(GOTO_PAGES, v);

export type FindingParams = Record<string, string | number>;
export interface Finding {
  /** Mã ổn định, dùng làm khóa i18n (`f_<code>`, `x_<code>`). */
  code: string;
  level: Level;
  params?: FindingParams;
  /** Hành động sửa gợi ý (tối đa 2). */
  fix?: FixAction[];
}

export interface CheckResult {
  id: TroubleId;
  /** Mức tệ nhất trong các phát hiện. */
  level: Level;
  findings: Finding[];
  /** Lúc chạy xong (ms epoch) và thời gian chạy. */
  at: number;
  ms: number;
}

export const TROUBLE_CHANNELS = { run: "trouble:run", fix: "trouble:fix", list: "trouble:list" } as const;

export const worst = (fs: readonly Finding[]): Level => fs.reduce<Level>((m, f) => (LEVEL_RANK[f.level] > LEVEL_RANK[m] ? f.level : m), "ok");

/** Ghép kết quả; không có phát hiện nào → một dòng "ok" chung để trang luôn có điều để nói. */
export function makeResult(id: TroubleId, findings: Finding[], at: number, ms: number): CheckResult {
  const list = findings.length ? findings : [{ code: "nothing", level: "ok" as const }];
  return { id, level: worst(list), findings: list, at, ms };
}

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const LEVELS = new Set<string>(["ok", "info", "warn", "bad"]);
const CODE_RE = /^[a-zA-Z][a-zA-Z0-9]{0,40}$/;

/**
 * Kiểm lại một kết quả nhận từ main (renderer không tin dữ liệu lạ): trả null nếu sai dạng; cắt độ dài; chỉ giữ hành động hợp lệ.
 */
export function parseResult(v: unknown): CheckResult | null {
  const r = rec(v);
  if (!isTroubleId(r.id) || !Array.isArray(r.findings)) return null;
  const findings: Finding[] = [];
  for (const x of r.findings.slice(0, 30)) {
    const o = rec(x);
    if (typeof o.code !== "string" || !CODE_RE.test(o.code) || typeof o.level !== "string" || !LEVELS.has(o.level)) continue;
    const params: FindingParams = {};
    for (const [k, val] of Object.entries(rec(o.params)).slice(0, 8)) {
      if (typeof val === "string") params[k.slice(0, 20)] = val.slice(0, 120);
      else if (typeof val === "number" && Number.isFinite(val)) params[k.slice(0, 20)] = val;
    }
    const fix = Array.isArray(o.fix) ? (o.fix.filter((a): a is FixAction => typeof a === "string" && (isMainFix(a) || isGotoFix(a))).slice(0, 2)) : [];
    findings.push({ code: o.code, level: o.level as Level, ...(Object.keys(params).length ? { params } : {}), ...(fix.length ? { fix } : {}) });
  }
  if (!findings.length) return null;
  const num = (n: unknown) => (typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : 0);
  return { id: r.id, level: worst(findings), findings, at: num(r.at), ms: num(r.ms) };
}

/**
 * Mọi mã phát hiện mà trouble-eval.ts có thể trả, theo mục, kèm mức. Nguồn sự thật cho test i18n (mỗi mã cần `f_<mã>` ở vi+en,
 * mã warn/bad cần thêm `x_<mã>`) và cho tài liệu docs/troubleshooting.md. Test tests/trouble/eval.test.ts kiểm eval không trả mã ngoài bảng này.
 */
export const CODE_LEVELS: Readonly<Record<TroubleId, Readonly<Record<string, Level>>>> = {
  notifications: {
    moduleError: "bad", moduleOff: "warn", testOk: "ok", testFail: "bad", dndManual: "warn", dndHost: "info", focusSession: "info", focusAssist: "warn",
    winFullscreen: "info", winBusy: "info", winAccepts: "ok", qnsUnknown: "info", accessOk: "ok", accessDenied: "bad", accessUnspecified: "warn",
    accessError: "warn", accessPending: "info", mirrorOff: "info", sourceBad: "warn", privacyBody: "info",
  },
  hooks: {
    moduleError: "bad", agentsOff: "warn", serverDown: "bad", serverOk: "ok", nodeMissing: "bad", nodeFallback: "info", agentError: "warn", hookOutdated: "warn", hookOk: "ok",
    agentNotFound: "info", hookMissing: "warn", spool: "warn", noEvents: "info", lastEvent: "ok",
  },
  display: {
    islandGone: "bad", noDisplays: "info", offscreen: "bad", chosenMissing: "warn", movedAway: "warn", onCursorDisplay: "ok", placedOk: "ok", manyDisplays: "info", islandHidden: "info",
  },
  hotkeys: { invalid: "bad", duplicate: "bad", taken: "bad", notRegistered: "warn", registeredOk: "ok", noHotkeys: "info", doubleCtrl: "info" },
  fullscreen: {
    probeFail: "warn", yielding: "info", excepted: "info", exclusiveAvoidOff: "warn", avoidOff: "info", mediaExempt: "info", exclusiveNotYielding: "warn", fullscreenNotYielding: "warn",
    noFullscreenNow: "ok", selfForeground: "info", orbMode: "info", smartHidden: "info", avoidDisabled: "info",
  },
};
