import { createHash } from "node:crypto";
import { shorten } from "../core/redact";

/** Tiện ích nhỏ dùng chung cho adapter mới (thuần, không IO). */

export const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
export const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);
export const tail = (p: string): string => p.split(/[\\/]/).slice(-2).join("/");
export const isAbs = (p: string): boolean => /^[a-zA-Z]:[\\/]/.test(p) || p.startsWith("/") || p.startsWith("\\\\");

/** Đối số công cụ có thể là object hoặc chuỗi JSON (Copilot `toolArgs`, Cursor `tool_input` đôi khi là chuỗi). Không phân tích được → {}. */
export function argsOf(v: unknown): Record<string, unknown> {
  if (typeof v === "string") {
    if (v.length > 200_000) return {};
    try { return obj(JSON.parse(v)); } catch { return {}; }
  }
  return obj(v);
}

/**
 * Mã công cụ ổn định cho agent KHÔNG cấp `tool_use_id`: băm (phiên, tên, đầu vào) để sự kiện "trước" và "sau" ghép được trong dòng thời gian.
 * Hạn chế: hai lệnh GIỐNG HỆT liên tiếp trong một phiên dùng chung mã (reducer ghép vào mục đầu tiên).
 */
export function syntheticToolId(sessionId: string, tool: string | undefined, input: unknown): string {
  let j = "";
  try { j = JSON.stringify(input ?? null) ?? ""; } catch { j = ""; }
  return "t_" + createHash("sha1").update(`${sessionId}\0${tool ?? ""}\0${j}`).digest("hex").slice(0, 16);
}

/** Tóm tắt đối số công cụ thành một dòng ngắn đã che bí mật (shorten gọi redact). Ưu tiên lệnh → đường dẫn → truy vấn/URL. */
export function summarizeArgs(input: Record<string, unknown>): { summary: string; file?: string } {
  const file = str(input.file_path) ?? str(input.absolute_path) ?? str(input.path) ?? str(input.filePath) ?? str(input.notebook_path);
  const cmd = str(input.command) ?? str(input.cmd);
  if (cmd) return { summary: shorten(cmd) };
  if (file) return { summary: shorten(tail(file)), file };
  return { summary: shorten(str(input.pattern) ?? str(input.query) ?? str(input.url) ?? str(input.description) ?? str(input.prompt)) };
}

/** Chọn tên Claude tương đương cho công cụ SỬA FILE để thống kê "số file đổi" của reducer hoạt động (chỉ tên hiển thị). */
export function editToolName(name: string | undefined, table: Record<string, string>): string | undefined {
  if (!name) return name;
  return table[name.toLowerCase()] ?? name;
}

/** Số hợp lệ (hữu hạn). */
export const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
