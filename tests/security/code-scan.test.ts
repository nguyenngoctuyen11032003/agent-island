// M10 / 14.6: quét mã nguồn. Các "bánh cóc" (ratchet): danh sách đã duyệt chỉ được co lại; thêm chỗ mới mà chưa duyệt thì test đỏ.
import { launchCommand } from "../../src/main/launch";
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const ROOT = resolve(__dirname, "../..");
const SRC = join(ROOT, "src");
function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) { const p = join(dir, n); if (statSync(p).isDirectory()) walk(p, out); else if (/\.(ts|tsx)$/.test(n)) out.push(p); }
  return out;
}
const rel = (p: string) => relative(ROOT, p).replace(/\\/g, "/");
const files = walk(SRC).map((f) => ({ f: rel(f), t: readFileSync(f, "utf8") }));
const main = files.filter((x) => !x.f.startsWith("src/renderer/"));
const stripComments = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:\\"'`])\/\/.*$/gm, "$1");
const count = (t: string, re: RegExp) => (stripComments(t).match(re) ?? []).length;

describe("shell.openExternal: mọi chỗ gọi đã được duyệt", () => {
  /**
   * file → số lần gọi + lý do đã duyệt (đầu vào được lọc/ dựng bởi main). Chỗ nào thêm mới phải qua `openExternalSafe` (security/install.ts)
   * hoặc được duyệt và ghi vào đây. LƯU Ý đã ghi trong NOTES/sec-electron.md: chat:link còn cho http:, calendar `openExternal` thô.
   */
  const REVIEWED: Record<string, { n: number; why: string }> = {
    "src/main/app/actions.ts": { n: 1, why: "URL DuckDuckGo dựng từ hằng + encodeURIComponent" },
    "src/main/app/ipc-assistant.ts": { n: 2, why: "chat:link (kênh đã lọc ^https?:// ở chat.ts) và stt:open-windows-settings (URL cố định ms-settings:privacy-speech, không nhận đối số)" },
    "src/main/app/ipc-shelf.ts": { n: 1, why: "regex ^https?:// ngay trước khi mở" },
    "src/main/app/tools-wire.ts": { n: 1, why: "mailto: do buildMailto dựng và kiểm địa chỉ" },
    "src/main/features/controls.ts": { n: 1, why: "settingsUri(page) chỉ trả ms-settings: trong danh sách trắng" },
    "src/main/features/lnc.ts": { n: 1, why: "regex ^https?:// ngay trước khi mở" },
    "src/main/features/notifications.ts": { n: 1, why: "hằng ms-settings:privacy-notifications" },
    "src/main/features/providers.ts": { n: 1, why: "openLoginUrl của CliSetup: chỉ mở URL do CLI chính thức in ra, đã kiểm allowedUrl (https, máy chủ đăng nhập claude.ai/auth.openai.com… trong LOGIN_HOSTS); renderer không gửi URL" },
    "src/main/features/release.ts": { n: 1, why: "trang Releases dựng từ hằng DEFAULT_FEED (đề xuất quay về bản trước), sau hộp thoại xác nhận" },
    "src/main/features/trouble.ts": { n: 1, why: "WIN_URIS: ba hằng ms-settings: cố định (thông báo, quyền riêng tư thông báo, màn hình), khóa là kiểu đóng" },
    "src/main/launcher.ts": { n: 1, why: "searchUrl() dựng từ hằng + encode" },
    "src/main/modules/calendar.ts": { n: 1, why: "https-only (engine tài khoản); cái còn lại đã chuyển sang openExternalSafe" },
    "src/main/modules/inbox.ts": { n: 2, why: "safeUri() (danh sách lược đồ) và openFix với URI do app tạo" },
  };
  it("không có chỗ gọi nào ngoài danh sách; số lượng khớp", () => {
    const found: Record<string, number> = {};
    for (const { f, t } of main) {
      if (f.startsWith("src/main/security/")) continue;
      const n = count(t, /\bshell\.openExternal\s*\(/g);
      if (n) found[f] = n;
    }
    expect(Object.fromEntries(Object.entries(found).map(([k, v]) => [k, v]))).toEqual(Object.fromEntries(Object.entries(REVIEWED).map(([k, v]) => [k, v.n])));
  });
  it("renderer không gọi window.open / shell", () => {
    for (const { f, t } of files.filter((x) => x.f.startsWith("src/renderer/"))) {
      expect(stripComments(t), f).not.toMatch(/\bwindow\.open\s*\(/);
      expect(stripComments(t), f).not.toMatch(/\bshell\.openExternal/);
    }
  });
});

describe("tiến trình con (PowerShell/native): không tiêm lệnh", () => {
  it("không dùng exec/execSync dạng chuỗi lệnh (chỉ execFile/spawn với mảng đối số)", () => {
    for (const { f, t } of main) {
      for (const m of t.matchAll(/import\s*\{([^}]*)\}\s*from\s*["'](?:node:)?child_process["']/g)) {
        const names = m[1]!.split(",").map((s) => s.trim().split(/\s+as\s+/)[0]!.trim());
        expect(names.filter((n) => n === "exec" || n === "execSync"), `${f} import exec/execSync từ child_process`).toEqual([]);
      }
      expect(stripComments(t), f).not.toMatch(/require\(["'](?:node:)?child_process["']\)\.exec\b/);
    }
  });

  it("shell: true chỉ ở nơi đã duyệt (đối số cố định)", () => {
    const hits = main.filter(({ t }) => /\bshell\s*:\s*(true|process\.platform)/.test(stripComments(t))).map((x) => x.f);
    // features/codex.ts: execFile("codex", ["--version"]) — đối số hằng, không dữ liệu ngoài (cần shell để chạy codex.cmd).
    expect(hits).toEqual(["src/main/features/codex.ts"]);
  });

  it("-Command chỉ nhận chuỗi lệnh hằng hoặc hàm dựng đã kiểm số nguyên (appNameCommand)", () => {
    const sites: string[] = [];
    for (const { f, t } of main) {
      for (const m of t.matchAll(/"-Command"\s*,\s*([^\]\)]+)[\]\)]/g)) sites.push(`${f} :: ${m[1]!.trim()}`);
    }
    // Mỗi chỗ -Command: biến `ps`/`script`/`cmd` là hằng trong file, `appNameCommand(hwnd)` (hwnd là số nguyên dương đã kiểm), hoặc literal.
    const allowed = [/^src\/adapters\/desktop\.ts/, /^src\/main\/appicons\.ts :: ps$/, /^src\/main\/launcher-index\.ts/, /^src\/main\/notes\/foreground-app\.ts :: appNameCommand\(hwnd$/, /^src\/main\/phone\/net\.ts :: script$/, /^src\/main\/profiles\/system\.ts :: cmd$/, /^src\/main\/secure\/dpapi\.ts :: SCRIPT$/ /* hằng trong tệp; dữ liệu đi qua stdin */, /^src\/main\/modules\/vcredist\.ts :: SCRIPT$/ /* hằng trong tệp; đường dẫn tệp cần kiểm chữ ký đi qua biến môi trường */, /^src\/main\/launch\.ts :: launchCommand\(agent, shape$/ /* agent ∈ LAUNCH_AGENTS, shape chỉ là cờ; mọi giá trị đi qua biến môi trường. Test bên dưới liệt kê đủ tổ hợp */];
    for (const s of sites) expect(allowed.some((r) => r.test(s)), `-Command mới chưa duyệt: ${s}`).toBe(true);
    expect(sites.length).toBeGreaterThanOrEqual(6);
    // dpapi: lệnh ghép từ các chuỗi hằng, không chèn biến nào.
    const dpapi = /const SCRIPT = \[([\s\S]*?)\]\.join\(";"\);/.exec(main.find((x) => x.f === "src/main/secure/dpapi.ts")!.t)?.[1] ?? "";
    expect(dpapi).toContain("ProtectedData");
    expect(dpapi).not.toContain("`");
    expect(dpapi.replace(/"(?:[^"\\]|\\.)*"/g, "").replace(/[\s,]/g, "")).toBe("");
    // Tên agent đã lọc trước khi dựng lệnh; tác vụ chỉ đọc từ biến môi trường (test launchCommand bên dưới).
    const launch = main.find((x) => x.f === "src/main/launch.ts")!.t;
    expect(launch).toMatch(/if \(!LAUNCH_AGENTS\.includes\(agent\) \|\| !validTask\(task\)\) return null;/);
  });

  it("launchCommand: mọi tổ hợp chỉ gồm mẩu hằng; đối số lạ không lọt vào dòng lệnh", () => {
    const evil = "x; calc" as never;
    for (const agent of ["claude", "codex", evil]) for (const model of [true, false, evil]) for (const resume of ["none", "resume", "fork", evil] as const) {
      const cmd = launchCommand(agent, { model, resume });
      expect(cmd).not.toContain("calc");
      expect(cmd).not.toContain('"');
      expect(cmd.slice(cmd.lastIndexOf("; ") + 2)).toMatch(/^& (claude|codex)( (fork|resume|--model|--resume|--fork-session|\$t|\$env:AGENT_ISLAND_(MODEL|SESSION)))+$/);
    }
  });

  it("các hàm dựng lệnh PowerShell từ dữ liệu ngoài: tham số số nguyên đã kiểm; script cố định đi qua -File (tham số tách riêng)", () => {
    const f = main.find((x) => x.f === "src/main/notes/foreground-app.ts")!.t;
    expect(f).toMatch(/Number\.isInteger\(hwnd\)\s*\|\|\s*hwnd\s*<=\s*0/);
    const ps = main.find((x) => x.f === "src/main/modules/ps.ts")!.t;
    expect(ps).toMatch(/"-File",\s*script,\s*\.\.\.args/);
  });

  it("aumid mở bằng explorer.exe đi qua validAumid (đối số riêng, không qua shell)", () => {
    for (const f of ["src/main/modules/notifications.ts", "src/main/modules/inbox.ts"]) {
      const t = main.find((x) => x.f === f)!.t;
      expect(t, f).toMatch(/validAumid\(/);
      expect(t, f).toMatch(/spawn\("explorer\.exe",\s*\[`shell:AppsFolder/);
    }
  });

  it("task giao cho agent đi qua biến môi trường, không nối vào dòng lệnh", () => {
    const t = main.find((x) => x.f === "src/main/launch.ts")!.t;
    expect(t).toMatch(/AGENT_ISLAND_TASK/);
    expect(t).toMatch(/\$env:AGENT_ISLAND_TASK/);
    expect(t).not.toMatch(/-Command",\s*`[^`]*\$\{task/);
  });
});

describe("giao thức tự đăng ký, eval, IPC ngoài ipcMain", () => {
  it("không đăng ký giao thức tùy biến/ chặn file trong main", () => {
    for (const { f, t } of main) {
      expect(stripComments(t), f).not.toMatch(/\bprotocol\.(handle|registerSchemesAsPrivileged|registerFileProtocol|registerStringProtocol|registerBufferProtocol|registerStreamProtocol|interceptFileProtocol|interceptHttpProtocol|interceptStreamProtocol)\b/);
    }
  });

  it("không eval / new Function / setTimeout(chuỗi) trong mã nguồn", () => {
    for (const { f, t } of files) {
      if (f.startsWith("src/main/phone/page.ts")) continue; // trang điện thoại là chuỗi HTML riêng, kiểm ở dưới
      const c = stripComments(t).replace(/(["'`])(?:\\.|(?!\1)[^\\\n])*\1/g, '""'); // bỏ nội dung chuỗi/regex đơn giản
      expect(c, f).not.toMatch(/(^|[^.\w])eval\s*\(/);
      expect(c, f).not.toMatch(/\bnew Function\s*\(/);
      expect(c, f).not.toMatch(/\bset(Timeout|Interval)\s*\(\s*["'`]/);
    }
  });

  it("không dùng cổng IPC nằm ngoài ipcMain: webContents.ipc, MessageChannelMain, ipcRenderer.sendTo", () => {
    for (const { f, t } of main) {
      const c = stripComments(t);
      expect(c, f).not.toMatch(/\b(?:webContents|wc|win|w|contents|island|settingsWin)\.ipc\./);
      expect(c, f).not.toMatch(/MessageChannelMain|utilityProcess\.fork/);
      expect(c, f).not.toMatch(/ipcRenderer\.sendTo|ipcRenderer\.postMessage/);
      expect(c, f).not.toMatch(/ipcMain\._|_invokeHandlers/);
    }
  });

  it("mọi ipcMain.* trong mã chỉ dùng handle/on/removeHandler (đều đi qua guardIpcMain khi đã bọc)", () => {
    const used = new Set<string>();
    for (const { f, t } of main) {
      if (f.startsWith("src/main/security/")) continue;
      for (const m of stripComments(t).matchAll(/\bipcMain\.(\w+)/g)) used.add(m[1]!);
    }
    for (const m of used) expect(["handle", "on", "once", "removeHandler", "removeListener", "off", "handleOnce"], `ipcMain.${m}`).toContain(m);
  });

  it("preload không lộ ipcRenderer/require/process cho trang", () => {
    const pre = stripComments(main.find((x) => x.f === "src/main/preload.ts")!.t);
    expect(pre).not.toMatch(/exposeInMainWorld\([^,]+,\s*\{[^}]*\b(ipcRenderer|require|process)\b\s*[,}:]/);
    expect(pre).not.toMatch(/window\.(require|process)\s*=/);
    // Tên kênh đi qua bộ lọc tên: chỉ [a-zA-Z0-9:-]
    expect(pre).toMatch(/const NAME = \/\^\[a-zA-Z0-9\]\[a-zA-Z0-9:-\]\{0,62\}\$\//);
  });
});

describe("cửa sổ chỉ nạp trang của app", () => {
  it("mọi loadURL/loadFile trong main là trang renderer của app hoặc trang lỗi data: đã thoát HTML", () => {
    const sites = main.flatMap(({ f, t }) => [...stripComments(t).matchAll(/\.(loadURL|loadFile)\(([^;\n]*)/g)].map((m) => `${f} :: ${m[1]}(${m[2]!.trim().slice(0, 60)}`));
    const allowed = [
      /^src\/main\/app\/windows\.ts :: loadURL\(`data:text\/html/, // trang lỗi (đã thoát)
      /^src\/main\/app\/windows\.ts :: loadURL\(rendererUrl\("settings\.html"\)/,
      /^src\/main\/index\.ts :: loadURL\(rendererUrl\("index\.html"\)/,
      /^src\/main\/launcher\.ts :: loadURL\(rendererUrl/,
      /^src\/main\/cu\/pointer-window\.ts :: loadURL\(o\.url\)/, // con trỏ của trợ lý: URL do feature cu truyền vào = rendererUrl("cu-pointer.html")
      /^src\/main\/symbi\/window\.ts :: loadURL\(o\.url\)/, // lớp phủ thú cưng: URL do feature symbi truyền vào = rendererUrl("symbi-overlay.html")
      /^src\/main\/venom\/overlay-window\.ts :: loadURL\(o\.url\)/, // lớp phủ venom: URL do feature venom truyền vào = rendererUrl("venom-overlay.html")
    ];
    for (const s of sites) expect(allowed.some((r) => r.test(s)), `loadURL mới chưa duyệt: ${s}`).toBe(true);
    expect(sites.length).toBe(7);
  });

  it("trang lỗi Cài đặt thoát HTML mọi chuỗi chèn vào (cửa sổ này có preload)", () => {
    const t = main.find((x) => x.f === "src/main/app/windows.ts")!.t;
    expect(t).toMatch(/\$\{esc\(code\)\}/);
    expect(t).toMatch(/\$\{esc\(desc\)\}/);
    expect(t).toMatch(/\$\{esc\(url\)\}/);
    const htmlLine = t.split(/\r?\n/).find((l) => l.includes("data:text/html"))!;
    expect(htmlLine).not.toMatch(/\$\{url\}|\$\{desc\}|\$\{code\}/);
  });

  it("chế độ dev (localhost:5173) chỉ khi !app.isPackaged", () => {
    const t = main.find((x) => x.f === "src/main/app/windows.ts")!.t;
    expect(t).toMatch(/DEV_UI\s*=\s*DEV\s*&&\s*!app\.isPackaged/);
    expect(t).toMatch(/DEV_UI \?\s*`http:\/\/localhost:5173/);
  });
});

describe("quyền trình duyệt: chỗ đặt handler", () => {
  it("setPermissionRequestHandler/CheckHandler chỉ ở security/install.ts và features/controls.ts (cũ, sẽ bị thay khi tích hợp)", () => {
    const hits = main.filter(({ t }) => /setPermission(Request|Check)Handler\s*\(/.test(stripComments(t))).map((x) => x.f).sort();
    expect(hits).toEqual(["src/main/features/controls.ts", "src/main/security/install.ts"]);
  });
  it("install.ts: từ chối thiết bị, tải xuống, webview, window.open, hiển thị màn hình; session mới cũng được siết", () => {
    const t = main.find((x) => x.f === "src/main/security/install.ts")!.t;
    for (const needle of ["setDevicePermissionHandler(() => false)", "select-hid-device", "select-usb-device", "select-serial-port", "select-bluetooth-device", "will-download", "will-attach-webview", "will-frame-navigate", "will-redirect", "setWindowOpenHandler(() => ({ action: \"deny\" }))", "setDisplayMediaRequestHandler", "session-created", "guardIpcMain("]) {
      expect(t, needle).toContain(needle);
    }
  });
  it("trạng thái tích hợp: nếu index.ts đã gọi installSecurity thì phải ở trước initModules() và không còn configureMediaPermissions", () => {
    const idx = main.find((x) => x.f === "src/main/index.ts")!.t;
    const wired = idx.includes("installSecurity(");
    if (!wired) { console.warn("[sec] index.ts CHƯA gọi installSecurity(): xem NOTES/sec-electron.md › YÊU CẦU CHO NGƯỜI TÍCH HỢP"); return; }
    expect(idx.indexOf("installSecurity(")).toBeLessThan(idx.indexOf("initModules();"));
    expect(idx).not.toMatch(/configureMediaPermissions\(/);
    expect(idx).toMatch(/trust:\s*sec\.trust/);
  });
});

describe("máy chủ hook: chỉ loopback, token hằng thời gian, kiểm Host/Origin", () => {
  const server = main.find((x) => x.f === "src/main/server.ts")!.t;
  it("bind 127.0.0.1 (hoặc địa chỉ riêng đã duyệt), không 0.0.0.0/::", () => {
    expect(server).toMatch(/listen\(server, port, "127\.0\.0\.1"\)/);
    expect(stripComments(server)).not.toMatch(/listen\([^)]*(0\.0\.0\.0|"::")/);
    expect(server).toMatch(/isPrivateAddr\(opts\.host/);
  });
  it("token so sánh bằng timingSafeEqual; Origin so với undefined; có Sec-Fetch-*", () => {
    expect(server).toMatch(/timingSafeEqual\(got, mt\)/);
    expect(server).toMatch(/req\.headers\.origin !== undefined/);
    expect(server).toMatch(/sec-fetch-site/);
    expect(server).toMatch(/hostsMain\(port\)\.includes\(host\)/);
  });
});
