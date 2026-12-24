/**
 * Danh tính app gửi thông báo (AUMID) → khóa icon và luật dùng tên hiển thị. Thuần (renderer cũng biên dịch được).
 * AUMID chỉ ở main; giao diện chỉ nhận `iconKey` (băm, không đảo ngược ra AUMID) rồi hỏi ảnh qua kênh `notif:icon`.
 */
import { sha256Hex } from "./inbox-normalize";

/**
 * AUMID dùng để mở app (shell:AppsFolder\<AUMID>). Chỉ nhận ký tự an toàn; cấm "..", "/", ":" và dấu nháy
 * để không thành đường dẫn/URI khác.
 */
export function validAumid(s: unknown): s is string {
  return typeof s === "string" && s.length > 0 && s.length <= 256 && /^[A-Za-z0-9._\-{}\\!]+$/.test(s) && !s.includes("..");
}

export const ICON_KEY = /^[0-9a-f]{16}$/;

export function iconKeyOf(aumid: string): string {
  return sha256Hex(aumid.toLowerCase()).slice(0, 16);
}

/** AUMID của chính app (bản cài và bản chạy từ mã nguồn "…dev"). */
export const SELF_AUMID = "vn.ics.agent-island";
export const SELF_NAME = "Agent Island";

/** Icon do chính app cấp, không phải tra theo AUMID: logo Agent Island và nơi agent đang chạy. */
export type BuiltinIcon = "island" | "vscode" | "desktop" | "cli";
const BUILTINS: readonly BuiltinIcon[] = ["island", "vscode", "desktop", "cli"];
export const builtinIconKey = (b: BuiltinIcon): string => iconKeyOf(`agent-island.builtin.${b}`);
export const builtinOfKey = (key: string): BuiltinIcon | undefined => BUILTINS.find((b) => builtinIconKey(b) === key);

/** Toast do chính Agent Island phát: nhận theo AUMID; bản chạy từ mã nguồn có thể không có AUMID nên nhận thêm theo tên. */
export function isSelfToast(aumid: string | undefined, name: string | undefined): boolean {
  return !!aumid?.toLowerCase().startsWith(SELF_AUMID) || name === SELF_NAME;
}

/** Nơi agent đang chạy, đọc từ đường của mục hộp thư ("agent|vscode"). Không rõ nơi thì không đoán. */
export function agentPlaceOfRoutes(route: string, routes: readonly string[] = []): "vscode" | "desktop" | "cli" | undefined {
  for (const r of [route, ...routes]) {
    const m = /^agent\|(vscode|desktop|cli)$/.exec(r);
    if (m) return m[1] as "vscode" | "desktop" | "cli";
  }
  return undefined;
}

const TOAST_ROUTE = "windows-toast|";

/** AUMID của một mục hộp thư. Xét `routes` trước: khi gộp, kênh hạng cao hơn thay `route` nhưng `routes` vẫn giữ đường toast. */
export function aumidOfRoutes(route: string, routes: readonly string[] = []): string | undefined {
  const hit = [...routes, route].find((r) => r.startsWith(TOAST_ROUTE));
  const aumid = hit?.slice(TOAST_ROUTE.length);
  return validAumid(aumid) ? aumid : undefined;
}

/**
 * Có dùng tên thật của app thay nhãn nguồn không (CHỈ để hiển thị): app lạ ("app:<tên thường>") và ứng dụng web cài
 * từ trình duyệt (PWA, AUMID dạng "…._crx_…") vốn bị gộp thành "Trình duyệt".
 */
export function showsAppName(logicalSource: string, aumid: string): boolean {
  return logicalSource.startsWith("app:") || (logicalSource === "browser" && /\._crx_/i.test(aumid));
}
