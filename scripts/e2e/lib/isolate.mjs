// Cô lập 100% cho mỗi lần chạy app trong E2E/soak (M11). Phần THUẦN (buildEnv, isInside, assertIsolated, mergeConfig) có test ở
// tests/qa/e2e-lib; phần có tác dụng phụ (makeIsolation) chỉ tạo thư mục tạm mới.
//
// Quy tắc: mọi đường dẫn mà app có thể đọc/ghi dữ liệu người dùng đều trỏ vào thư mục tạm của lần chạy:
//   AGENT_ISLAND_HOME, --user-data-dir, USERPROFILE/HOME, APPDATA, LOCALAPPDATA, CLAUDE_CONFIG_DIR, CODEX_HOME.
// PATH rút gọn (System32 + PowerShell) để app không thấy `claude`/`codex`/`node` của máy này.
// Không ghi registry: config luôn `autostart:false`; đăng ký giao thức island:// mặc định tắt (la.protocol=false).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";

/** Biến môi trường trỏ tới thư mục dữ liệu (mọi giá trị phải nằm trong thư mục tạm). */
export const PATH_ENV_KEYS = ["AGENT_ISLAND_HOME", "USERPROFILE", "HOME", "APPDATA", "LOCALAPPDATA", "CLAUDE_CONFIG_DIR", "CODEX_HOME"];
/** Biến phải XÓA khỏi môi trường con (cờ dev/đo, chế độ Node, nhãn VS Code làm lệch nhãn ứng dụng). */
export const SCRUB_ENV_KEYS = ["AGENT_ISLAND_DEV", "AGENT_ISLAND_PERF_OUT", "AGENT_ISLAND_PERF_SECS", "AGENT_ISLAND_PERF_WARM", "AGENT_ISLAND_SETTINGS", "CLAUDE_CODE_ENTRYPOINT", "VSCODE_PID", "ELECTRON_RUN_AS_NODE", "NODE_OPTIONS", "AGENT_ISLAND_HOST", "AGENT_ISLAND_PORT", "AGENT_ISLAND_ENV_ID", "AGENT_ISLAND_ENV_TOKEN"];

/** `child` nằm TRONG `parent` (so sánh đã chuẩn hóa, không phân biệt hoa/thường và dấu gạch trên Windows). */
export function isInside(child, parent) {
  const norm = (p) => resolve(String(p)).replace(/[\\/]+/g, sep).toLowerCase();
  const c = norm(child), p = norm(parent);
  return c === p || c.startsWith(p.endsWith(sep) ? p : p + sep);
}

/** Cấu trúc thư mục của một lần chạy. */
export function layoutOf(tmp) {
  return {
    tmp,
    home: join(tmp, "data"), userData: join(tmp, "userdata"), profile: join(tmp, "profile"),
    claude: join(tmp, "claude"), codex: join(tmp, "codex"), appdata: join(tmp, "appdata"), local: join(tmp, "local"),
  };
}

/** Môi trường tiến trình con. `base` thường là process.env. Thuần: không đụng đĩa. */
export function buildEnv(base, L, { platform = process.platform, systemRoot = base.SystemRoot || "C:\\Windows", extra = {} } = {}) {
  const env = { ...base };
  for (const k of SCRUB_ENV_KEYS) delete env[k];
  Object.assign(env, {
    AGENT_ISLAND_HOME: L.home, USERPROFILE: L.profile, HOME: L.profile, APPDATA: L.appdata, LOCALAPPDATA: L.local,
    CLAUDE_CONFIG_DIR: L.claude, CODEX_HOME: L.codex,
  });
  if (platform === "win32") env.PATH = [join(systemRoot, "System32"), systemRoot, join(systemRoot, "System32", "WindowsPowerShell", "v1.0")].join(";");
  return { ...env, ...extra };
}

/**
 * Chốt chặn an toàn TRƯỚC khi chạy app: ném lỗi nếu có đường dẫn dữ liệu nằm ngoài thư mục tạm hoặc trùng thư mục thật của người dùng.
 * `args` là danh sách đối số dòng lệnh của app (kiểm --user-data-dir). `allow`: biến thuộc danh sách "phải vắng" mà kịch bản CÓ CHỦ ĐÍCH đặt (vd thử fuse: ELECTRON_RUN_AS_NODE).
 */
export function assertIsolated(env, args, tmp, { realHome = [], allow = [] } = {}) {
  const errs = [];
  for (const k of PATH_ENV_KEYS) {
    if (!env[k]) errs.push(`${k} chưa đặt`);
    else if (!isInside(env[k], tmp)) errs.push(`${k}=${env[k]} nằm ngoài thư mục tạm`);
  }
  const ud = args.find((a) => a.startsWith("--user-data-dir="));
  if (!ud) errs.push("thiếu --user-data-dir");
  else if (!isInside(ud.slice("--user-data-dir=".length), tmp)) errs.push("--user-data-dir nằm ngoài thư mục tạm");
  for (const r of realHome) for (const k of PATH_ENV_KEYS) if (env[k] && isInside(env[k], r)) errs.push(`${k} trỏ vào thư mục thật ${r}`);
  // AGENT_ISLAND_SETTINGS do kịch bản chủ động đặt (mở sẵn trang Cài đặt) nên không nằm trong danh sách phải vắng mặt.
  for (const k of SCRUB_ENV_KEYS) if (k !== "AGENT_ISLAND_SETTINGS" && !allow.includes(k) && env[k] !== undefined) errs.push(`${k} chưa được xóa khỏi môi trường`);
  if (errs.length) throw new Error("Cô lập KHÔNG đạt: " + errs.join("; "));
  return true;
}

/** Cấu hình tối thiểu, xác định: bỏ hướng dẫn làm quen, tắt tự khởi động, tắt module đọc trạng thái máy thật. `override` thắng. */
export function baseConfig({ port, language = "vi" }) {
  return {
    // Bóng nói nhỏ thay viên thuốc: các kịch bản sẵn có dò viên thuốc nên tắt ở đây.
    features: { orbchat: { persist: false } },
    port, onboarded: true, language, languageAuto: false, approveFromIsland: true, motion: "reduced", sound: false, autostart: false, theme: "classic",
    modules: { agents: true, media: false, calls: false, system: false, pomodoro: true, notes: true, clipboard: false, assistant: true, codex: false, calendar: false, controls: false, peeks: false, notifications: false, lyrics: false, updater: false, inbox: true, profile: false, audio: false, game: false, chips: false, study: false },
  };
}
/** Trộn cấu hình: `override.modules` được trộn vào `base.modules` (không thay cả khối). */
export function mergeConfig(base, override = {}) {
  const out = { ...base, ...override };
  if (base.modules || override.modules) out.modules = { ...(base.modules ?? {}), ...(override.modules ?? {}) };
  return out;
}

export const REAL_HOME_DIRS = () => {
  const h = process.env.USERPROFILE || process.env.HOME || "";
  return h ? [join(h, ".agent-island"), join(h, ".claude"), join(h, ".codex"), join(process.env.LOCALAPPDATA || join(h, "AppData", "Local"), "Programs", "Agent Island")] : [];
};

/** Tạo thư mục tạm + cấu hình. Gọi `cleanup()` ở cuối (an toàn: chỉ xóa đúng thư mục mình tạo, tên bắt đầu `ai-e2e-`). */
export function makeIsolation({ prefix = "ai-e2e-", config = {}, port, language = "vi", files = {}, minimal = false } = {}) {
  const tmp = mkdtempSync(join(tmpdir(), prefix));
  const L = layoutOf(tmp);
  for (const d of ["home", "userData", "profile", "claude", "codex", "appdata", "local"]) mkdirSync(L[d], { recursive: true });
  // `config` có thể là hàm (L, port) => ghi đè, để cấu hình tham chiếu thư mục tạm (vd thư mục ghi chú).
  const over = typeof config === "function" ? config(L, port) : config;
  // minimal: cấu hình MẶC ĐỊNH của app (chỉ bỏ hướng dẫn làm quen, đặt cổng, tắt tự khởi động) — dùng cho đo hiệu năng/soak thay vì cấu hình rút gọn của E2E.
  const cfg = minimal ? { port, onboarded: true, autostart: false, approveFromIsland: true, ...over } : mergeConfig(baseConfig({ port, language }), over);
  writeFileSync(join(L.home, "config.json"), JSON.stringify(cfg));
  for (const [rel, content] of Object.entries(files)) { const f = join(tmp, rel); mkdirSync(join(f, ".."), { recursive: true }); writeFileSync(f, content); }
  const cleanup = () => {
    if (!isInside(tmp, tmpdir()) || !/^ai-/.test(tmp.split(/[\\/]/).pop())) return; // chỉ xóa thư mục tạm do chính mình tạo
    try { rmSync(tmp, { recursive: true, force: true, maxRetries: 6, retryDelay: 300 }); } catch { /* tệp còn bị giữ: bỏ qua */ }
  };
  return { ...L, config: cfg, cleanup };
}
