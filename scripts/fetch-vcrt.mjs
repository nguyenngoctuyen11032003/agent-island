// Lấy các DLL Microsoft Visual C++ (x64) mà whisper.cpp và Piper cần vào build/vcrt, để đóng gói kèm app (resources/vcrt).
// Máy Windows mới cài không có chúng; app chép chúng vào cạnh exe đã tải (src/main/modules/vcrt.ts), không cần UAC.
//
//   node scripts/fetch-vcrt.mjs              # dùng lại build/vcrt nếu đã đủ; không thì lấy từ Visual Studio, không có thì tải
//   node scripts/fetch-vcrt.mjs --download   # bỏ qua build/vcrt và Visual Studio, tải vc_redist.x64.exe từ Microsoft
//
// KHÔNG chạy trình cài: vc_redist.x64.exe là gói WiX Burn chứa các tệp cab; cắt cab ra rồi giải bằng expand.exe.
// Trình cài và từng DLL đều phải có chữ ký Authenticode hợp lệ của Microsoft Corporation.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync, closeSync, readSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const VCRT_DLLS = ["vcomp140.dll", "msvcp140.dll", "vcruntime140.dll", "vcruntime140_1.dll"];
export const VCREDIST_URL = "https://aka.ms/vs/17/release/vc_redist.x64.exe";
/** msvcp140 cũ hơn 14.40 làm chương trình dựng bằng bộ công cụ mới sập (std::mutex): không đóng gói bản cũ. */
const MIN_MINOR = 40;
const SYSTEM32 = join(process.env.SystemRoot ?? "C:\\Windows", "System32");

/** Chữ ký Authenticode + phiên bản của từng tệp (một lần chạy PowerShell). Đường dẫn đi qua biến môi trường, không ghép vào lệnh. */
function inspect(files) {
  const env = { ...process.env, AI_FILES: JSON.stringify(files) };
  delete env.PSModulePath; // chạy từ PowerShell 7 thì 5.1 không nạp được mô-đun Security
  const script = "$ErrorActionPreference='Stop'; $r = foreach ($f in (ConvertFrom-Json $env:AI_FILES)) { $s = Get-AuthenticodeSignature -LiteralPath $f;"
    + " $v = (Get-Item -LiteralPath $f).VersionInfo; [pscustomobject]@{ status = [string]$s.Status; subject = [string]$s.SignerCertificate.Subject; major = $v.FileMajorPart; minor = $v.FileMinorPart; version = $v.FileVersion } };"
    + " ConvertTo-Json -Compress -InputObject @($r)";
  const out = execFileSync(join(SYSTEM32, "WindowsPowerShell", "v1.0", "powershell.exe"), ["-NoProfile", "-NonInteractive", "-Command", script], { env, encoding: "utf8", windowsHide: true, timeout: 120_000 });
  return JSON.parse(out.trim());
}

/** Trình cài ký "Microsoft Corporation"; DLL bên trong ký "Microsoft Windows" / "… Compatibility Publisher", cùng tổ chức. */
export const signedByMicrosoft = (s) => s.status === "Valid" && /(^|,\s*)O=Microsoft Corporation(,|$)/.test(s.subject)
  && /(^|,\s*)CN=Microsoft (Corporation|Windows|Windows Software Compatibility Publisher)(,|$)/.test(s.subject);

/** Danh sách lỗi của bộ DLL trong `dir` (rỗng = dùng được). */
function checkDir(dir) {
  const missing = VCRT_DLLS.filter((f) => !existsSync(join(dir, f)));
  if (missing.length) return [`thiếu ${missing.join(", ")}`];
  return inspect(VCRT_DLLS.map((f) => join(dir, f))).flatMap((s, i) => {
    if (!signedByMicrosoft(s)) return [`${VCRT_DLLS[i]}: chữ ký không phải của Microsoft (${s.status})`];
    return s.major === 14 && s.minor >= MIN_MINOR ? [] : [`${VCRT_DLLS[i]}: phiên bản ${s.version} cũ hơn 14.${MIN_MINOR}`];
  });
}

const dirsIn = (dir) => { try { return readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => join(dir, e.name)); } catch { return []; } };

/** Thư mục redist x64 của Visual Studio trên máy này: mỗi phần tử là { tên DLL → đường dẫn }, bản mới trước. */
function localRedists() {
  const roots = [process.env.VCToolsRedistDir];
  for (const pf of [process.env.ProgramFiles, process.env["ProgramFiles(x86)"]]) {
    if (!pf) continue;
    for (const year of dirsIn(join(pf, "Microsoft Visual Studio")))
      for (const edition of dirsIn(year)) roots.push(...dirsIn(join(edition, "VC", "Redist", "MSVC")).sort((a, b) => b.localeCompare(a, "en", { numeric: true })));
  }
  return roots.filter(Boolean).flatMap((root) => {
    const found = {};
    for (const d of dirsIn(join(root, "x64")).filter((p) => /Microsoft\.VC\d+\.(CRT|OpenMP)$/i.test(p)))
      for (const f of VCRT_DLLS) if (existsSync(join(d, f))) found[f] = join(d, f);
    return VCRT_DLLS.every((f) => found[f]) ? [found] : [];
  });
}

const isCab = (file) => {
  const head = Buffer.alloc(4), fd = openSync(file, "r");
  try { readSync(fd, head, 0, 4, 0); } finally { closeSync(fd); }
  return head.toString("latin1") === "MSCF";
};

/** Cắt mọi cab nằm trong exe, giải (cả cab lồng trong cab), trả { tên DLL → đường dẫn } cho bản x64. */
function extract(exe, work) {
  const b = readFileSync(exe);
  const cabs = [];
  for (let i = 0; (i = b.indexOf("MSCF\0\0\0\0", i, "latin1")) >= 0; i += 8) {
    const size = b.readUInt32LE(i + 8);
    if (size > 1000 && i + size <= b.length) { const cab = join(work, `c${cabs.length}.cab`); writeFileSync(cab, b.subarray(i, i + size)); cabs.push(cab); }
  }
  const found = {};
  for (let n = 0; n < cabs.length; n++) { // danh sách dài thêm khi gặp cab lồng
    const out = join(work, `x${n}`);
    mkdirSync(out);
    execFileSync(join(SYSTEM32, "expand.exe"), [cabs[n], "-F:*", out], { stdio: "ignore", windowsHide: true, timeout: 120_000 });
    for (const name of readdirSync(out, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name)) {
      const file = join(out, name), dll = /^(.+\.dll)_amd64$/i.exec(name)?.[1]?.toLowerCase();
      if (dll && VCRT_DLLS.includes(dll)) found[dll] = file;
      else if (isCab(file)) cabs.push(file);
    }
  }
  return found;
}

/** Chép bộ tệp vào một thư mục thử, kiểm chữ ký + phiên bản, đạt thì mới đổi vào `out`. Trả danh sách lỗi. */
function install(files, work, out) {
  const stage = mkdtempSync(join(work, "stage-"));
  for (const f of VCRT_DLLS) if (files[f]) copyFileSync(files[f], join(stage, f));
  const errors = checkDir(stage);
  if (errors.length) return errors;
  mkdirSync(out, { recursive: true });
  for (const f of VCRT_DLLS) { copyFileSync(join(stage, f), join(out, `${f}.tmp`)); renameSync(join(out, `${f}.tmp`), join(out, f)); }
  return [];
}

export async function fetchVcrt(out, { download = false } = {}) {
  if (!download && checkDir(out).length === 0) return `đã có sẵn trong ${out}`;
  const work = mkdtempSync(join(tmpdir(), "ai-vcrt-"));
  try {
    if (!download) for (const files of localRedists()) if (install(files, work, out).length === 0) return `lấy từ Visual Studio (${resolve(files[VCRT_DLLS[0]], "..", "..")})`;
    const r = await fetch(VCREDIST_URL, { redirect: "follow", headers: { "user-agent": "agent-island-build" }, signal: AbortSignal.timeout(300_000) });
    if (!r.ok) throw new Error(`Tải vc_redist.x64.exe thất bại (${r.status})`);
    const exe = join(work, "vc_redist.x64.exe");
    writeFileSync(exe, Buffer.from(await r.arrayBuffer()));
    const [sig] = inspect([exe]);
    if (!signedByMicrosoft(sig)) throw new Error(`vc_redist.x64.exe không có chữ ký hợp lệ của Microsoft (${sig.status}); không dùng`);
    const errors = install(extract(exe, work), work, out);
    if (errors.length) throw new Error(`Không lấy được DLL từ vc_redist.x64.exe: ${errors.join("; ")}`);
    return `tải từ ${VCREDIST_URL} (${sig.version})`;
  } finally {
    try { rmSync(work, { recursive: true, force: true }); } catch { /* Windows còn giữ tệp: thư mục tạm của hệ điều hành */ }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  if (process.platform !== "win32") throw new Error("Chỉ chạy được trên Windows.");
  const out = resolve(fileURLToPath(import.meta.url), "..", "..", "build", "vcrt");
  console.log(`Visual C++ runtime: ${await fetchVcrt(out, { download: process.argv.includes("--download") })}`);
}
