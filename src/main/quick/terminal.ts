/** Kế hoạch mở terminal ở một thư mục (M8, công cụ "terminal"/"repo"). Hàm thuần; việc spawn do deps làm. */
export interface TermPlan { file: string; args: string[]; cwd: string; shell: "wt" | "powershell" }

/**
 * Ưu tiên Windows Terminal (`wt.exe -d <dir>`); không có (hoặc thư mục chứa ";" là dấu tách lệnh của wt) thì mở PowerShell
 * trong cửa sổ mới (`cmd /c start`). Thư mục luôn là đối số riêng (không ghép chuỗi lệnh) nên không có chuyện tiêm lệnh.
 */
export function buildTermPlan(dir: string, hasWt: boolean, platform: string = process.platform): TermPlan | null {
  if (platform !== "win32" || !dir) return null;
  if (hasWt && !dir.includes(";")) return { file: "wt.exe", args: ["-d", dir], cwd: dir, shell: "wt" };
  return { file: "cmd.exe", args: ["/c", "start", "", "powershell.exe", "-NoLogo", "-NoExit"], cwd: dir, shell: "powershell" };
}
