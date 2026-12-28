/**
 * Lõi thuần cho trình gỡ cài đặt (Gói 12, Prompt 16.1): hằng số dùng chung giữa mã TypeScript và packaging/installer.nsh.
 * Không import electron/fs.
 *
 * Khi gỡ mà người dùng chọn GIỮ hook của agent nhưng XÓA dữ liệu (~/.agent-island), lệnh hook trong settings.json của Claude Code /
 * hooks.json của Codex vẫn trỏ tới ~/.agent-island/hook.js (Codex: codex-hook.js). Nếu tệp đó biến mất thì `node` in lỗi và thoát mã 1 ở MỖI sự kiện của agent.
 * Vì vậy trình gỡ để lại "bia mộ" hook.js và codex-hook.js: không làm gì, không in gì, thoát 0. Chuỗi dưới đây PHẢI giống từng ký tự với dòng ghi trong
 * installer.nsh (tests/install/nsis.test.ts kiểm).
 */
export const TOMBSTONE_HOOK_JS = "// Agent Island da duoc go cai dat. Hook nay khong lam gi (thoat 0, khong in gi).\r\nprocess.exit(0);\r\n";

/** Bia mộ cho hook.ps1 (máy không có Node.js): `powershell -File` trỏ tới tệp đã mất cũng báo lỗi ở mỗi sự kiện. */
export const TOMBSTONE_HOOK_PS1 = "# Agent Island da duoc go cai dat. Hook nay khong lam gi (thoat 0, khong in gi).\r\nexit 0\r\n";

/** Hai dòng của bia mộ (không dấu xuống dòng) để đối chiếu với installer.nsh. */
export const TOMBSTONE_LINES: readonly string[] = TOMBSTONE_HOOK_JS.split("\r\n").filter(Boolean);

/** Nội dung có phải bia mộ không (so sánh bỏ khoảng trắng đầu/cuối dòng và kiểu xuống dòng). */
export function isTombstone(text: string): boolean {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return lines.length === TOMBSTONE_LINES.length && lines.every((l, i) => l === TOMBSTONE_LINES[i]);
}
