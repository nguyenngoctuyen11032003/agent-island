import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TOMBSTONE_LINES } from "../../src/core/startup-uninstall";

const ROOT = join(__dirname, "..", "..");
const buf = readFileSync(join(ROOT, "packaging", "installer.nsh"));
const nsh = buf.toString("utf8").replace(/^\uFEFF/, "");
/** Phần thân macro `name` (từ !macro tới !macroend tương ứng). */
const macro = (name: string) => { const a = nsh.indexOf(`!macro ${name}`); const b = nsh.indexOf("!macroend", a); return nsh.slice(a, b); };
const un = macro("customUnInstall");

describe("nén tại chỗ khi cài (customInstall)", () => {
  const ins = macro("customInstall");
  it("dùng compact của Windows trên đúng thư mục cài, có hạn giờ, không bao giờ làm hỏng việc cài", () => {
    expect(ins).toContain(`"$SYSDIR\\compact.exe" /C /A /I /F /EXE:XPRESS8K "/S:$INSTDIR\\."`);
    expect(ins).toMatch(/\/TIMEOUT=\d+/);
    expect(ins).toContain("Pop $0"); // mã thoát được lấy ra và bỏ qua: ổ không phải NTFS vẫn cài xong
    expect(ins).not.toMatch(/Abort|Quit|SetErrorLevel/);
  });
});

describe("packaging/installer.nsh (kiểm tĩnh; chạy thật cần máy sạch: NOTES/g12-install.md)", () => {
  it("có BOM UTF-8: thiếu BOM thì NSIS Unicode đọc tiếng Việt thành mojibake (đã đo bằng makensis 3.0.4.1)", () => {
    expect([...buf.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  });
  it("chỉ gỡ khi KHÔNG phải cập nhật (isUpdated)", () => {
    expect(un).toMatch(/\$\{ifNot\} \$\{isUpdated\}/);
    // mọi thao tác phá hủy nằm sau điều kiện đó
    expect(un.indexOf("${ifNot} ${isUpdated}")).toBeLessThan(un.indexOf("DeleteRegValue"));
    expect(un.indexOf("${ifNot} ${isUpdated}")).toBeLessThan(un.indexOf("RMDir"));
    expect(un.indexOf("${ifNot} ${isUpdated}")).toBeLessThan(un.indexOf("--agent-island-cleanup-hooks"));
  });
  it("xóa đúng mục tự khởi động (Run + StartupApproved\\Run) theo appId, ở HKCU", () => {
    expect(un).toContain('DeleteRegValue HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Run" "${APP_ID}"');
    expect(un).toContain('DeleteRegValue HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run" "${APP_ID}"');
    expect(un).not.toMatch(/DeleteReg(Key|Value) (HKLM|SHCTX|SHELL_CONTEXT)/);
  });
  it("cả hai câu hỏi (hook, dữ liệu): mặc định KHÔNG, gỡ im lặng thì không làm, song ngữ Việt/Anh", () => {
    const boxes = un.match(/MessageBox [^\n]*/g) ?? [];
    expect(boxes).toHaveLength(2);
    for (const b of boxes) { expect(b).toContain("MB_YESNO"); expect(b).toContain("MB_DEFBUTTON2"); expect(b).toContain("/SD IDNO"); }
    expect(boxes[0]).toMatch(/Remove Agent Island hooks/);
    expect(boxes[1]).toMatch(/delete Agent Island data/);
    expect(boxes[0]).toMatch(/có bản sao lưu/);
  });
  it("gỡ im lặng có thể chọn tường minh: --remove-hooks, --delete-app-data", () => {
    expect(un).toContain('"--remove-hooks"');
    expect(un).toContain('"--delete-app-data"');
  });
  it("gỡ hook bằng chính app qua đúng cờ mà cleanup-cli xử lý (fuse RunAsNode tắt)", () => {
    const cli = readFileSync(join(ROOT, "src", "main", "cleanup-cli.ts"), "utf8");
    const flag = /CLEANUP_HOOKS_FLAG = "([^"]+)"/.exec(cli)?.[1];
    expect(flag).toBe("--agent-island-cleanup-hooks");
    expect(un).toContain(`"$INSTDIR\\\${APP_EXECUTABLE_FILENAME}" ${flag}`);
    expect(nsh).not.toMatch(/ELECTRON_RUN_AS_NODE/);
  });
  it("RMDir /r chỉ nhắm vào thư mục dữ liệu của Agent Island, không bao giờ cả hồ sơ/APPDATA", () => {
    const rm = un.match(/RMDir \/r [^\n]*/g) ?? [];
    expect(rm.length).toBeGreaterThanOrEqual(2);
    for (const r of rm) expect(r).toMatch(/\.agent-island|\$\{PRODUCT_NAME\}/);
    expect(un).not.toMatch(/RMDir \/r "\$(PROFILE|APPDATA|SMPROGRAMS)"/);
  });
  it("Codex trỏ tới codex-hook.js: cũng để lại bia mộ cùng nội dung, chỉ khi hook không bị gỡ", () => {
    expect(un).toContain('FileOpen $2 "$PROFILE\\.agent-island\\codex-hook.js" w');
    const written = [...un.matchAll(/FileWrite \$2 "([^"]*)\$\\r\$\\n"/g)].map((m) => m[1]);
    expect(written).toEqual([...TOMBSTONE_LINES]);
    expect(un.indexOf('$aiHooksGone != "1"')).toBeLessThan(un.indexOf("codex-hook.js\" w"));
  });
  it("giữ hook mà xóa dữ liệu → để lại bia mộ hook.js đúng nội dung TOMBSTONE_HOOK_JS", () => {
    expect(un).toContain('FileOpen $0 "$PROFILE\\.agent-island\\hook.js" w');
    const written = [...un.matchAll(/FileWrite \$0 "([^"]*)\$\\r\$\\n"/g)].map((m) => m[1]);
    expect(written).toEqual([...TOMBSTONE_LINES]);
    // chỉ tạo khi hook KHÔNG bị gỡ
    expect(un.indexOf('$aiHooksGone != "1"')).toBeLessThan(un.indexOf("FileOpen"));
  });
});
