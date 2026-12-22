// ĐO THẬT trên máy Windows có Windows Terminal (bỏ qua mặc định): chạy với G2_REAL_WT=1 sau khi mở sẵn MỘT cửa sổ WT có 3 tab
// tên g2-alpha-web, g2-beta-api, g2-gamma-docs (mỗi tab một powershell, theo thứ tự mở). Với mỗi tab, gọi focusWindow THẬT (PID → chuỗi tiến trình
// cha → cửa sổ WT → UI Automation chọn tab) rồi đọc tiêu đề cửa sổ để xem tab nào đang chọn.
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

const dir = mkdtempSync(join(tmpdir(), "ai-wt-"));
vi.mock("../../src/main/paths", () => ({ dataDir: () => dir }));
import { focusWindow, stopFocusWorker } from "../../src/platform/windows";

const real = process.env.G2_REAL_WT === "1" && process.platform === "win32";
const ps = (cmd: string) => execFileSync("powershell.exe", ["-NoProfile", "-Command", cmd], { encoding: "utf8" }).trim();

describe.skipIf(!real)("G2-7 đo thật: chọn đúng tab Windows Terminal", () => {
  it("3 tab × 2 lượt: chọn đúng tab theo tên phiên; nhiều tab cùng khớp thì không đoán", async () => {
    const wt = Number(ps("(Get-Process WindowsTerminal | Select-Object -First 1).Id"));
    const rows = JSON.parse(ps("Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CreationDate | ConvertTo-Json -Compress")) as Array<{ ProcessId: number; ParentProcessId: number; Name: string; CreationDate: string }>;
    const kids = new Map<number, number[]>();
    for (const r of rows) (kids.get(r.ParentProcessId) ?? kids.set(r.ParentProcessId, []).get(r.ParentProcessId)!).push(r.ProcessId);
    const desc = (p: number): number[] => (kids.get(p) ?? []).flatMap((c) => [c, ...desc(c)]);
    const shells = rows.filter((r) => desc(wt).includes(r.ProcessId) && /^powershell\.exe$/i.test(r.Name)).sort((a, b) => a.ProcessId - b.ProcessId);
    expect(shells.length).toBe(3);
    const names = ["g2-alpha-web", "g2-beta-api", "g2-gamma-docs"];
    const title = () => ps("(Get-Process -Id " + wt + ").MainWindowTitle");
    const results: string[] = [];
    let ok = 0;
    for (const lap of [0, 1]) for (const i of [2, 0, 1]) {
      const r = await focusWindow({ pid: shells[i]!.ProcessId, cwd: "C:\\x", projectName: "zzz-unrelated", vscode: false, title: names[i]! });
      await new Promise((res) => setTimeout(res, 400));
      const now = title();
      results.push(`lap${lap} want=${names[i]} got=${now} ok=${r.ok} reason=${r.reason ?? "-"}`);
      // Đúng tab = tiêu đề cửa sổ đổi đúng. (Khi Windows chặn đưa cửa sổ lên — ví dụ chạy từ tiến trình nền không có foreground — focusWindow báo "blocked" nhưng tab vẫn được chọn.)
      if (now === names[i] && r.reason !== "tab-unknown") ok++;
    }
    // Không có tên phiên và tên dự án trùng nhiều tab → không đoán (reason tab-unknown), cửa sổ vẫn lên.
    const before = title();
    const amb = await focusWindow({ pid: shells[0]!.ProcessId, cwd: "C:\\x", projectName: "g2", vscode: false });
    await new Promise((res) => setTimeout(res, 400));
    const unchanged = title() === before;
    results.push(`ambiguous: ok=${amb.ok} reason=${amb.reason ?? "-"} tabUnchanged=${unchanged}`);
    console.log(results.join("\n"));
    stopFocusWorker();
    expect(ok).toBe(6);
    expect(unchanged).toBe(true); // không đoán: không đụng tab nào
    expect(["tab-unknown", "blocked"]).toContain(amb.reason);
  }, 120_000);
});
