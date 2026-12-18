/**
 * "Xuất dữ liệu": ghi bản sao ĐỌC ĐƯỢC (JSON/NDJSON + README + manifest.json) dữ liệu của người dùng vào một thư mục MỚI bên trong
 * thư mục người dùng chọn. KHÔNG BAO GIỜ gồm bí mật/token/khóa/tệp mã hóa/băm token (danh sách cho phép ở core/priv-data.ts) và
 * không bao giờ ghi đè tệp có sẵn. Không import electron; `fs`, đồng hồ truyền vào.
 */
import { isAbsolute, join, resolve } from "node:path";
import { classifyData, exportDirName, hasDotDot, isInside, sanitizeForExport, type SanitizeStats, type SkipReason } from "../../core/priv-data";
import type { PrivExportResult } from "../../core/m10-types";
import { readableText } from "../secure/data-codec";
import type { PrivEnv } from "./inventory";

export const EXPORT_FORMAT = 1;
/** Tệp dữ liệu lớn hơn mức này không đưa vào bản xuất (ghi vào `skipped`). */
export const EXPORT_MAX_FILE_BYTES = 32 * 1024 * 1024;
const DEST_MAX = 1000;

export interface ExportOptions {
  now: number;
  appVersion?: string;
  /** Cài đặt ĐÃ lọc theo danh sách cho phép (core/settings-export exportConfig). Không có thì bỏ qua mục cài đặt. */
  settingsJson?: unknown;
  maxFileBytes?: number;
}
export interface ExportManifest {
  format: number;
  app: "Agent Island";
  appVersion: string;
  exportedAt: string;
  files: Array<{ path: string; source: string; bytes: number }>;
  skipped: Array<{ name: string; reason: SkipReason }>;
  redactedValues: number;
  droppedKeys: number;
  neverIncluded: string;
}

const LEGEND: Record<SkipReason, { vi: string; en: string }> = {
  secret: { vi: "bí mật/token/khóa: không bao giờ xuất", en: "secret/token/key: never exported" },
  encrypted: { vi: "tệp mã hóa bằng khóa của Windows: chỉ app này mở được, không xuất", en: "encrypted with a Windows-protected key: only this app can open it, not exported" },
  cache: { vi: "bộ nhớ đệm tải lại được", en: "re-downloadable cache" },
  technical: { vi: "tệp kỹ thuật (nhật ký, script, hàng đợi)", en: "technical file (logs, scripts, queues)" },
  unknown: { vi: "tệp không nhận diện: không xuất để tránh lộ bí mật", en: "unrecognised file: not exported to avoid leaking secrets" },
  "too-large": { vi: "quá lớn", en: "too large" },
  unreadable: { vi: "không đọc được hoặc là liên kết", en: "unreadable or a link" },
  elsewhere: { vi: "nằm ngoài thư mục dữ liệu", en: "stored outside the data folder" },
};

function readme(m: ExportManifest): string {
  const reasons = Object.entries(LEGEND).map(([k, v]) => `- \`${k}\`: ${v.vi} / ${v.en}`).join("\n");
  return `# Agent Island: bản xuất dữ liệu / data export

Xuất lúc / exported at: ${m.exportedAt}

**Tiếng Việt.** Thư mục này là bản sao ĐỌC ĐƯỢC của dữ liệu Agent Island lưu trên máy bạn. Bản xuất KHÔNG BAO GIỜ chứa mật khẩu, token, khóa hay tệp mã hóa. Chuỗi trông giống khóa/token trong nội dung đã bị che, và các trường nhạy cảm bị bỏ. Phiên và hội thoại được mã hóa trên đĩa bằng khóa Windows của bạn, nhưng bản xuất này ở dạng chữ thường để bạn mang sang máy khác: hãy giữ thư mục này ở nơi an toàn. Ghi chú, ảnh chụp, tệp trên Kệ nằm ở thư mục bạn tự chọn nên không có ở đây. \`manifest.json\` liệt kê từng tệp đã xuất và tệp bị bỏ qua cùng lý do.

**English.** This folder is a READABLE copy of the data Agent Island keeps on your PC. It NEVER contains passwords, tokens, keys or encrypted files. Strings that look like keys/tokens inside content are masked and sensitive fields are dropped. Sessions and conversations are encrypted on disk with your Windows key, but this export is plain text so you can move it to another PC: keep this folder somewhere safe. Your notes, screenshots and Shelf files live in folders you chose, so they are not here. \`manifest.json\` lists every exported file and every skipped file with the reason.

## Lý do bỏ qua / skip reasons
${reasons}
`;
}

/** Kiểm tra thư mục đích do người dùng chọn. Trả đường dẫn thật (realpath) hoặc mã lỗi. */
export function checkExportDest(env: PrivEnv, dest: unknown): { ok: true; real: string } | { ok: false; error: string } {
  if (typeof dest !== "string" || dest.length === 0 || dest.length > DEST_MAX || dest.includes("\u0000")) return { ok: false, error: "bad-path" };
  if (!isAbsolute(dest)) return { ok: false, error: "not-absolute" };
  if (hasDotDot(dest)) return { ok: false, error: "dotdot" };
  const st = env.fs.stat(dest);
  if (!st || !st.isDirectory) return { ok: false, error: "not-a-directory" };
  const real = env.fs.realpath(dest);
  if (!real) return { ok: false, error: "not-a-directory" };
  const data = env.fs.realpath(env.dataDir) ?? resolve(env.dataDir);
  // Đích không được nằm TRONG thư mục dữ liệu (kể cả qua liên kết/junction): sẽ lẫn bản xuất vào dữ liệu hoặc bị "Xóa" cuốn đi.
  if (isInside(data, real, true) || isInside(resolve(env.dataDir), resolve(dest), true)) return { ok: false, error: "dest-inside-data" };
  return { ok: true, real };
}

interface Candidate { rel: string; abs: string; mode: "json" | "ndjson" | "settings" }

export function exportData(env: PrivEnv, dest: unknown, o: ExportOptions): PrivExportResult {
  const chk = checkExportDest(env, dest);
  if (!chk.ok) return { ok: false, error: chk.error };
  const { fs, dataDir } = env;
  const maxBytes = o.maxFileBytes ?? EXPORT_MAX_FILE_BYTES;
  const realData = fs.realpath(dataDir) ?? resolve(dataDir);

  // 1) Chọn tệp: DANH SÁCH CHO PHÉP theo sổ danh mục; còn lại vào `skipped`.
  const cands: Candidate[] = [];
  const skipped: ExportManifest["skipped"] = [];
  const top = fs.lstat(dataDir)?.isDirectory ? safeList(fs, dataDir) : [];
  const consider = (rel: string, abs: string) => {
    const st = fs.lstat(abs);
    if (!st) return;
    const c = classifyData(rel, st.isDirectory);
    if (st.isSymlink) { skipped.push({ name: rel, reason: "unreadable" }); return; }
    if (st.isDirectory) {
      if (c.rule?.id === "perm-log") { for (const n of safeList(fs, abs)) consider(`${rel}/${n}`, join(abs, n)); return; }
      skipped.push({ name: rel + "/", reason: c.skip ?? "unknown" });
      return;
    }
    if (c.export === "none") { skipped.push({ name: rel, reason: c.skip ?? "unknown" }); return; }
    if (c.secret) { skipped.push({ name: rel, reason: "secret" }); return; } // lớp chặn thứ hai: bí mật không bao giờ vào bản xuất
    if (c.export === "settings") { if (o.settingsJson !== undefined) cands.push({ rel, abs, mode: "settings" }); else skipped.push({ name: rel, reason: "technical" }); return; }
    if (st.size > maxBytes) { skipped.push({ name: rel, reason: "too-large" }); return; }
    const real = fs.realpath(abs);
    if (!real || !isInside(realData, real)) { skipped.push({ name: rel, reason: "unreadable" }); return; }
    cands.push({ rel, abs, mode: c.export });
  };
  for (const n of top) consider(n, join(dataDir, n));

  // 2) Tạo thư mục MỚI (không đệ quy, không ghi đè). Trùng tên thì thêm hậu tố.
  let outDir = "";
  const base = exportDirName(o.now);
  for (let i = 0; i < 20 && !outDir; i++) {
    const cand = join(chk.real, i === 0 ? base : `${base}-${i + 1}`);
    try { fs.mkdir(cand); outDir = cand; } catch (e) { if ((e as NodeJS.ErrnoException).code !== "EEXIST") return { ok: false, error: "mkdir-failed" }; }
  }
  if (!outDir) return { ok: false, error: "mkdir-failed" };
  try { fs.mkdir(join(outDir, "data")); } catch { return { ok: false, error: "mkdir-failed" }; }

  // 3) Ghi từng tệp (cờ wx), đã lọc.
  const stats: SanitizeStats = { redacted: 0, dropped: 0 };
  const files: ExportManifest["files"] = [];
  let total = 0;
  const put = (name: string, source: string, text: string) => {
    fs.writeNew(join(outDir, "data", name), text);
    const bytes = Buffer.byteLength(text, "utf8");
    files.push({ path: `data/${name}`, source, bytes });
    total += bytes;
  };
  for (const c of cands) {
    const outName = c.rel.replace(/\//g, "__");
    try {
      if (c.mode === "settings") { put("settings.json", c.rel, JSON.stringify(o.settingsJson, null, 2) + "\n"); continue; }
      // Phiên/hội thoại được mã hóa nghỉ trên đĩa (AIENC1:) nhưng bản xuất cố ý ĐỌC ĐƯỢC (như mô tả trong README bên dưới) để khôi phục/di chuyển được sang máy khác.
      const disk = fs.readFile(c.abs).toString("utf8");
      const plain = readableText(disk);
      if (plain === undefined) { skipped.push({ name: c.rel, reason: "encrypted" }); continue; }
      const raw = plain.replace(/^\uFEFF/, "");
      if (c.mode === "json") {
        put(outName, c.rel, JSON.stringify(sanitizeForExport(JSON.parse(raw), stats), null, 2) + "\n");
      } else {
        const lines: string[] = [];
        for (const ln of raw.split(/\r?\n/)) {
          if (!ln.trim()) continue;
          try { lines.push(JSON.stringify(sanitizeForExport(JSON.parse(ln), stats))); } catch { /* dòng hỏng: bỏ */ }
        }
        put(outName, c.rel, lines.join("\n") + (lines.length ? "\n" : ""));
      }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "EEXIST") return { ok: false, error: "exists" };
      skipped.push({ name: c.rel, reason: "unreadable" });
    }
  }

  // 4) manifest + README.
  const manifest: ExportManifest = {
    format: EXPORT_FORMAT, app: "Agent Island", appVersion: o.appVersion ?? "", exportedAt: new Date(o.now).toISOString(),
    files, skipped, redactedValues: stats.redacted, droppedKeys: stats.dropped,
    neverIncluded: "passwords, tokens, keys, encrypted files, hashed device secrets, la-secrets, la-plugins, hook token",
  };
  try {
    fs.writeNew(join(outDir, "README.md"), readme(manifest));
    const mText = JSON.stringify(manifest, null, 2) + "\n";
    fs.writeNew(join(outDir, "manifest.json"), mText);
    total += Buffer.byteLength(mText, "utf8");
  } catch { return { ok: false, error: "write-failed" }; }
  return { ok: true, dir: outDir, files: files.length + 2, bytes: total };
}

function safeList(fs: PrivEnv["fs"], dir: string): string[] {
  try { return fs.readdir(dir).sort(); } catch { return []; }
}
