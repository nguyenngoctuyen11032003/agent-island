/**
 * Kiểm CI "thiếu chuỗi" trên TOÀN BỘ từ điển thật của giao diện (Prompt 16.4): mọi tệp i18n trong src/renderer.
 * Đây là phiên bản trong vitest của `node scripts/i18n-check.mjs` (cùng lõi: src/renderer/i18n/check.ts).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { CORE, NAMESPACES } from "../../src/renderer/i18n";
import { checkDict, dictsOfModule, dotKeyProblems, scanHardcoded, type DictPair } from "../../src/renderer/i18n/check";

// Nạp mọi tệp từ điển: tên chứa "i18n" hoặc nằm trong src/renderer/i18n/. (Vite biên dịch lúc chạy, không đọc đĩa thủ công.)
const mods = import.meta.glob(["/src/renderer/**/*i18n*.ts", "/src/renderer/i18n/*.ts", "!/src/renderer/i18n/{check,format,locales,define}.ts"], { eager: true }) as Record<string, Record<string, unknown>>;

const found: Array<{ file: string; name: string; dict: DictPair }> = [];
const seen = new Set<unknown>();
for (const [file, mod] of Object.entries(mods)) for (const { name, dict } of dictsOfModule(mod)) { if (!seen.has(dict)) { seen.add(dict); found.push({ file, name, dict }); } }

describe("mọi từ điển giao diện", () => {
  it("tìm thấy các từ điển đã biết (phát hiện sớm nếu glob/hình dạng đổi)", () => {
    const files = new Set(found.map((f) => f.file));
    for (const must of ["/src/renderer/onboarding/i18n.ts", "/src/renderer/placement/i18n.ts", "/src/renderer/launcher/i18n.ts", "/src/renderer/i18n/calendar.ts", "/src/renderer/health/i18n.ts", "/src/renderer/settings-i18n.ts"]) expect(files, must).toContain(must);
    expect(found.length).toBeGreaterThanOrEqual(40);
  });

  for (const { file, name, dict } of found) {
    it(`${file}#${name}: vi/en cùng khóa, không rỗng, biến khớp, plural hợp lệ, không quên dịch`, () => {
      const errors = checkDict(file, dict).filter((p) => p.sev === "error");
      expect(errors.map((e) => `${e.key} ${e.kind}: ${e.detail}`)).toEqual([]);
    });
  }

  it("bộ chuỗi gốc CORE và mọi namespace tra bằng 'ns.khóa'", () => {
    expect(checkDict("CORE", CORE as unknown as DictPair).filter((p) => p.sev === "error")).toEqual([]);
    for (const [ns, d] of Object.entries(NAMESPACES)) {
      expect(dotKeyProblems(`NAMESPACES.${ns}`, d as DictPair), ns).toEqual([]);
      expect(checkDict(`NAMESPACES.${ns}`, d as DictPair).filter((p) => p.sev === "error"), ns).toEqual([]);
    }
  });
});

// ---------------------------------------------------------------- chuỗi viết cứng trong JSX

const ROOT = join(__dirname, "..", "..");
function* walk(dir: string): Generator<string> {
  for (const n of readdirSync(dir)) { const p = join(dir, n); if (statSync(p).isDirectory()) yield* walk(p); else if (p.endsWith(".tsx")) yield p; }
}
const baseline = JSON.parse(readFileSync(join(__dirname, "hardcoded-baseline.json"), "utf8")) as { files: Record<string, number> };
const scanned = [...walk(join(ROOT, "src", "renderer"))].map((f) => ({ rel: relative(ROOT, f).split("\\").join("/"), hits: scanHardcoded(readFileSync(f, "utf8")) }));

describe("chuỗi viết cứng trong JSX (mức nền chỉ được giảm)", () => {
  it("không tệp nào vượt mức nền; tệp mới phải sạch", () => {
    const over = scanned.filter((s) => s.hits.length > (baseline.files[s.rel] ?? 0)).map((s) => `${s.rel}: ${s.hits.map((h) => `dòng ${h.line} ${h.text}`).join("; ")}`);
    expect(over).toEqual([]);
  });
  it("vùng Gói 12 (onboarding + khung Onboarding.tsx + i18n) sạch hoàn toàn", () => {
    const mine = scanned.filter((s) => s.rel.startsWith("src/renderer/onboarding/") || s.rel === "src/renderer/Onboarding.tsx" || s.rel.startsWith("src/renderer/i18n/"));
    expect(mine.length).toBeGreaterThan(5);
    expect(mine.filter((s) => s.hits.length).map((s) => s.rel)).toEqual([]);
  });
  it("mức nền không còn ghi tệp đã sạch hoặc đã xóa (giữ bảng gọn)", () => {
    const stale = Object.entries(baseline.files).filter(([f, n]) => (scanned.find((s) => s.rel === f)?.hits.length ?? 0) < n).map(([f]) => f);
    expect(stale).toEqual([]);
  });
});
