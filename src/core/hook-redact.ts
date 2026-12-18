/**
 * Che bí mật trong các trường ĐỊNH DANH của phong bì hook (`cwd`, `transcript_path`, `agent_id`, `workspace_roots`) ngay tại cửa máy chủ hook.
 * Một agent (hoặc kẻ gửi cục bộ có token) có thể đưa bí mật vào đường dẫn/định danh (`C:\work\token=ghp_…`, `agent_id` = JWT…); các trường này đi tiếp vào
 * trạng thái phiên, nhật ký quyết định quyền, hộp thư, gói chẩn đoán… nên che MỘT lần ở cổng vào (nợ Gói 11, `NOTES/qa-fuzz.md`).
 *
 * Luật (thuần, không electron/fs; có test):
 *  - Bỏ ký tự điều khiển (chống chèn dòng giả vào nhật ký) và cắt độ dài.
 *  - `redact()` theo TỪNG ĐOẠN đường dẫn (tách ở `\` và `/`): đường dẫn bình thường — kể cả thư mục dài, tên có dấu, UNC `\\wsl$\…`,
 *    UUID của transcript, `node_modules\.pnpm\…` — giữ NGUYÊN (mẫu "chuỗi base64 dài trần" vốn lan qua dấu `/` nên không áp lên cả đường dẫn).
 *  - Giá trị không phải chuỗi: giữ nguyên (adapter đã có kiểm kiểu riêng).
 */
import { redact } from "./redact";

export const HOOK_PATH_MAX = 1024;
export const HOOK_ID_MAX = 200;
const CTRL = /[\u0000-\u001f\u007f]/g;

/** Che một đường dẫn: giữ dấu phân tách, che từng đoạn. */
export function redactPathText(text: string, max = HOOK_PATH_MAX): string {
  const flat = text.replace(CTRL, "");
  const cut = flat.length > max ? flat.slice(0, max) : flat;
  return cut.split(/([\\/])/).map((part, i) => (i % 2 === 1 || part === "" ? part : redact(part))).join("");
}

/** Che một định danh (không có dấu phân tách ý nghĩa): che toàn chuỗi. */
export function redactIdText(text: string, max = HOOK_ID_MAX): string {
  const flat = text.replace(CTRL, "");
  return redact(flat.length > max ? flat.slice(0, max) : flat);
}

const PATH_KEYS = ["cwd", "transcript_path", "transcriptPath"] as const;
const ID_KEYS = ["agent_id", "agentId"] as const;
const LIST_KEYS = ["workspace_roots", "workspaceRoots"] as const;

/** Số trường đã bị đổi (để đếm/ghi nhật ký KHÔNG kèm giá trị). Sửa tại chỗ. */
export function redactHookIdentity(payload: Record<string, unknown> | undefined): number {
  if (!payload || typeof payload !== "object") return 0;
  let changed = 0;
  const set = (k: string, v: string) => { if (payload[k] !== v) { payload[k] = v; changed++; } };
  for (const k of PATH_KEYS) { const v = payload[k]; if (typeof v === "string") set(k, redactPathText(v)); }
  for (const k of ID_KEYS) { const v = payload[k]; if (typeof v === "string") set(k, redactIdText(v)); }
  for (const k of LIST_KEYS) {
    const v = payload[k];
    if (!Array.isArray(v)) continue;
    const next = v.slice(0, 50).map((x) => (typeof x === "string" ? redactPathText(x) : x));
    if (next.length !== v.length || next.some((x, i) => x !== v[i])) { payload[k] = next; changed++; }
  }
  return changed;
}
