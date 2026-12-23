// ĐO THẬT (bỏ qua mặc định, chạy với FOCUS_REAL=1): hai cửa sổ Windows Terminal THU NHỎ tự mở, cùng một tiến trình; hỏi đúng tiến trình focus của app
// xem console của từng phiên thuộc cửa sổ nào. Không đưa cửa sổ nào lên trước.
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

const dir = mkdtempSync(join(tmpdir(), "ai-focus-"));
vi.mock("../../src/main/paths", () => ({ dataDir: () => dir }));
import { stopFocusWorker, _probe } from "../../src/platform/windows";

describe.skipIf(process.env.FOCUS_REAL !== "1" || process.platform !== "win32")("console → đúng cửa sổ Terminal", () => {
  const pids: number[] = [];
  afterAll(() => { for (const p of pids) { try { process.kill(p); } catch { /* đã đóng */ } } stopFocusWorker(); });
  it("hai cửa sổ cùng tiến trình: mỗi phiên chỉ đúng cửa sổ của nó", async () => {
    const out = (n: string) => join(dir, `${n}.pid`);
    for (const n of ["alpha", "beta"]) {
      const f = join(dir, `${n}.ps1`);
      writeFileSync(f, `$host.UI.RawUI.WindowTitle='rs-${n}'\n$PID | Out-File -Encoding ascii '${out(n)}'\nStart-Sleep 60\n`);
      spawn("cmd.exe", ["/c", "start", "/min", "wt.exe", "-w", "new", "powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", f], { windowsHide: true });
      await new Promise((r) => setTimeout(r, 2500));
    }
    const { readFileSync } = await import("node:fs");
    const seen: Array<{ con?: { hwnd: number; title: string }; owner?: string }> = [];
    for (const n of ["alpha", "beta"]) {
      const pid = Number(readFileSync(out(n), "utf8").trim()); pids.push(pid);
      const d = (await _probe(pid))!;
      seen.push({ con: d.console, owner: d.windows.find((w) => w.hwnd === d.console?.hwnd)?.exe });
    }
    console.log(JSON.stringify(seen));
    expect(seen.map((s) => s.con?.title)).toEqual(["rs-alpha", "rs-beta"]);
    expect(seen.map((s) => s.owner)).toEqual(["windowsterminal.exe", "windowsterminal.exe"]);
    expect(seen[0]!.con!.hwnd).not.toBe(seen[1]!.con!.hwnd);
  }, 60_000);
  it("phiên thật đang chạy trong VS Code của máy này: chọn được cửa sổ, không mơ hồ", async () => {
    const { pickWindow } = await import("../../src/platform/window-pick");
    const { readIdeFolders } = await import("../../src/platform/ide-windows");
    for (const spec of (process.env.FOCUS_SESSIONS ?? "").split(";").filter(Boolean)) {
      const [pid, cwd] = spec.split("|") as [string, string];
      const d = (await _probe(Number(pid)))!;
      const r = pickWindow({ ...d, pid: Number(pid), cwd, projectName: cwd.split("\\").pop()!, vscode: true, ideFolders: await readIdeFolders(["code.exe"]) });
      console.log(pid, cwd, r.ok ? `${r.win.hwnd} "${r.win.title}" ${r.how} mơ hồ=${r.ambiguous}` : r.reason);
      expect(r.ok && !r.ambiguous).toBe(true);
    }
  }, 30_000);
});
