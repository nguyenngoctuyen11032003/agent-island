import { describe, expect, it } from "vitest";
import { appNameCommand, createAppNameReader, parseAppReply } from "../../src/main/notes/foreground-app";

describe("foreground-app: chỉ lấy tên ứng dụng", () => {
  it("parseAppReply", () => {
    expect(parseAppReply("1234|Code", 1)).toBe("Code");
    expect(parseAppReply(" 1234|Google Chrome \r\n", 1)).toBe("Google Chrome");
    expect(parseAppReply("1234|Code", 1234)).toBeNull(); // chính Agent Island
    for (const bad of ["", "Code", "|Code", "abc|Code", "12|", "12|" + "x".repeat(200)]) expect(parseAppReply(bad, 1), bad).toBeNull();
  });
  it("lệnh PowerShell chứa HWND và không đụng tới tiêu đề cửa sổ", () => {
    const c = appNameCommand(197_000);
    expect(c).toContain("[IntPtr]197000");
    expect(c).not.toMatch(/MainWindowTitle|GetWindowText|\.Title/i);
  });
  it("gọi powershell.exe một lần, đọc kết quả, không tiến trình nền", async () => {
    const calls: Array<{ file: string; args: string[] }> = [];
    const execFile = ((file: string, args: string[], _o: unknown, cb: (e: Error | null, out: string) => void) => { calls.push({ file, args }); cb(null, "77|Notepad"); }) as never;
    const read = createAppNameReader({ selfPid: 1, platform: "win32", execFile });
    expect(await read(500)).toBe("Notepad");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.file).toBe("powershell.exe");
    expect(calls[0]!.args.slice(-1)[0]).toContain("[IntPtr]500");
  });
  it("lỗi / hết giờ / HWND sai / không phải Windows → null, không ném lỗi", async () => {
    const boom = ((_f: string, _a: string[], _o: unknown, cb: (e: Error | null, out: string) => void) => cb(new Error("timeout"), "")) as never;
    expect(await createAppNameReader({ selfPid: 1, platform: "win32", execFile: boom })(5)).toBeNull();
    const throws = (() => { throw new Error("spawn"); }) as never;
    expect(await createAppNameReader({ selfPid: 1, platform: "win32", execFile: throws })(5)).toBeNull();
    const ok = ((_f: string, _a: string[], _o: unknown, cb: (e: Error | null, out: string) => void) => cb(null, "1|X")) as never;
    for (const h of [0, -1, 1.5, NaN, Number.MAX_SAFE_INTEGER * 2]) expect(await createAppNameReader({ selfPid: 9, platform: "win32", execFile: ok })(h)).toBeNull();
    expect(await createAppNameReader({ selfPid: 9, platform: "linux", execFile: ok })(5)).toBeNull();
  });
});
