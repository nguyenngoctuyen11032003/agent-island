// Build hai bản gửi cho người dùng: release/Agent-Island.exe (bộ cài NSIS) và release/Agent-Island.zip (giải nén là chạy).
//
//   npm run dist:all
//
// Vì sao có bản zip: bộ cài không ký số bị Smart App Control chặn. Zip chứa Electron gốc, không sửa byte nào (chỉ đổi
// tên electron.exe) nên Windows nhận ra theo mã băm; phần của app chỉ là tệp dữ liệu trong resources/. Đừng chỉnh icon,
// fuse hay thông tin phiên bản của exe trong zip: đổi một byte là mất đánh giá đó.
// Lệnh này không đụng tới quy trình phát hành trên CI (release.yml, tên tệp Agent-Island-Setup-<phiên bản>.exe).
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { downloadArtifact } from "@electron/get";
import { VCRT_DLLS } from "./fetch-vcrt.mjs";

const require = createRequire(import.meta.url);
const ROOT = resolve(fileURLToPath(import.meta.url), "..", "..");
const OUT = join(ROOT, "release");
const EXE_NAME = "Agent-Island.exe";
const ZIP_NAME = "Agent-Island.zip";
const APP_EXE = "Agent Island.exe";
const TAR = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe"); // bsdtar của Windows: đọc và ghi được zip

function run(cmd, args, what) {
  const r = spawnSync(cmd, args, { cwd: ROOT, stdio: "inherit", env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: "false" } });
  if (r.status !== 0) throw new Error(`${what} thất bại (mã ${r.status ?? r.error?.message})`);
}

const sha256 = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
const binaries = (dir) => readdirSync(dir).filter((f) => /\.(exe|dll)$/i.test(f)); // chỉ tệp chạy của Electron ở thư mục gốc

if (process.platform !== "win32") throw new Error("Chỉ build được trên Windows.");
if (!process.env.npm_execpath) throw new Error("Chạy bằng: npm run dist:all");

const work = mkdtempSync(join(tmpdir(), "ai-dist-all-"));
try {
  run(process.execPath, [process.env.npm_execpath, "run", "build"], "npm run build");
  // DLL Visual C++ cho nhận dạng giọng nói (extraResources build/vcrt): thiếu là dừng, không phát bản không nghe được.
  run(process.execPath, [join(ROOT, "scripts", "fetch-vcrt.mjs")], "lấy thư viện Visual C++");

  // 1. Bộ cài: cấu hình như `npm run dist`, chỉ đổi tên tệp và thư mục ra.
  const built = join(work, "installer");
  run(process.execPath, [require.resolve("electron-builder/cli.js"), "--win", "nsis", "--publish", "never",
    `-c.directories.output=${built}`, `-c.nsis.artifactName=${EXE_NAME}`], "electron-builder");

  // 2. Bản zip: Electron chính chủ (tải/lấy từ cache, đối chiếu SHA-256 của gói electron đang cài) + resources vừa đóng gói.
  const official = await downloadArtifact({
    version: require("electron/package.json").version,
    artifactName: "electron",
    platform: "win32",
    arch: "x64",
    checksums: require("electron/checksums.json"),
  });
  const stage = join(work, "stage");
  mkdirSync(stage);
  run(TAR, ["-xf", official, "-C", stage], "giải nén Electron");
  const originals = new Set(binaries(stage).map((f) => sha256(join(stage, f))));

  renameSync(join(stage, "electron.exe"), join(stage, APP_EXE)); // để app.isPackaged = true; nội dung không đổi
  rmSync(join(stage, "resources", "default_app.asar"));
  for (const f of require("./after-pack.cjs").UNUSED) rmSync(join(stage, f), { force: true });
  for (const f of readdirSync(join(stage, "locales"))) if (!["en-US.pak", "vi.pak"].includes(f)) rmSync(join(stage, "locales", f));
  // resources của bản đóng gói, trừ hai tệp chỉ dành cho bộ cài.
  cpSync(join(built, "win-unpacked", "resources"), join(stage, "resources"), {
    recursive: true,
    filter: (src) => !/[\\/](elevate\.exe|app-update\.yml)$/.test(src),
  });
  copyFileSync(join(ROOT, "packaging", "portable", "files", "portable.marker"), join(stage, "portable.marker"));
  copyFileSync(join(ROOT, "packaging", "stock-zip", "HUONG-DAN.txt"), join(stage, "HUONG-DAN.txt"));

  const changed = binaries(stage).filter((f) => !originals.has(sha256(join(stage, f))));
  if (changed.length) throw new Error(`Tệp chạy khác bản Electron chính chủ: ${changed.join(", ")}`);
  for (const f of [APP_EXE, "resources/app.asar", "resources/hook/hook.js", "resources/tray", "resources/icon.png", ...VCRT_DLLS.map((f) => `resources/vcrt/${f}`)]) {
    if (!existsSync(join(stage, f))) throw new Error(`Bản zip thiếu ${f}`);
  }
  const zip = join(work, ZIP_NAME);
  run(TAR, ["-a", "-cf", zip, "-C", stage, ...readdirSync(stage)], "nén zip");

  // 3. Chỉ hai tệp này vào release/; các tệp khác ở đó giữ nguyên.
  // Chép ra tên tạm trước, đổi tên sau: một tệp đích đang bị mở thì không để lại cặp nửa mới nửa cũ mà không báo.
  mkdirSync(OUT, { recursive: true });
  const pairs = [[join(built, EXE_NAME), join(OUT, EXE_NAME)], [zip, join(OUT, ZIP_NAME)]];
  for (const [from, to] of pairs) copyFileSync(from, `${to}.tmp`);
  try {
    for (const [, to] of pairs) rmSync(to, { force: true }); // tệp đang mở: hỏng ở đây, trước khi đổi tên tệp nào
    for (const [, to] of pairs) renameSync(`${to}.tmp`, to);
  } catch (e) {
    throw new Error(`Không ghi được vào ${OUT} (đang mở Agent-Island.exe/.zip?). Bản vừa dựng nằm ở các tệp .tmp trong đó. ${e.message}`);
  }
  for (const f of [EXE_NAME, ZIP_NAME]) console.log(`${join(OUT, f)}  (${(statSync(join(OUT, f)).size / 1e6).toFixed(1)} MB)`);
} finally {
  try { rmSync(work, { recursive: true, force: true }); } catch { /* Windows còn giữ tệp: thư mục tạm của hệ điều hành */ }
}
