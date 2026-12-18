// Tài liệu khắc phục sự cố phải khớp trang trong app: cùng các mục, mọi mã phát hiện, đúng câu chữ vi/en (chống lệch khi sửa một bên).
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CODE_LEVELS, TROUBLE_IDS } from "../../src/core/trouble-model";
import { dict } from "../../src/renderer/trouble/i18n";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");
const esc = (s: string) => s.replace(/\|/g, "\\|");

describe.each([
  { lang: "vi" as const, file: "docs/troubleshooting.md" },
  { lang: "en" as const, file: "docs/troubleshooting.en.md" },
])("$file", ({ lang, file }) => {
  const md = read(file);
  const d = (dict as Record<string, Record<string, string>>)[lang]!;

  it("có một mục đánh số cho mỗi mục kiểm, đúng thứ tự và đúng tên trong app", () => {
    const heads = [...md.matchAll(/^## (\d+)\. (.+)$/gm)].map((m) => ({ n: Number(m[1]), title: m[2]! }));
    expect(heads.map((h) => h.n)).toEqual(TROUBLE_IDS.map((_, i) => i + 1));
    expect(heads.map((h) => h.title)).toEqual(TROUBLE_IDS.map((id) => d[`c_${id}`]));
  });

  it("mỗi mã phát hiện có đúng một dòng trong bảng của đúng mục, kèm câu chữ giống hệt trong app", () => {
    TROUBLE_IDS.forEach((id, i) => {
      const start = md.indexOf(`## ${i + 1}. `);
      const next = md.indexOf(`## ${i + 2}. `);
      const end = next > 0 ? next : md.indexOf("\n## ", start + 5) > 0 ? md.indexOf("\n## ", start + 5) : md.length;
      const section = md.slice(start, end > start ? end : md.length);
      for (const code of Object.keys(CODE_LEVELS[id])) {
        const rows = section.split("\n").filter((l) => l.startsWith(`| \`${code}\` |`));
        expect(rows.length, `${id}/${code}: số dòng trong bảng`).toBe(1);
        expect(rows[0], `${id}/${code}: câu "App báo"`).toContain(esc(d[`f_${code}`]!));
        const x = d[`x_${code}`];
        if (x) expect(rows[0], `${id}/${code}: câu "Cách sửa"`).toContain(esc(x));
      }
    });
  });

  it("không có mã lạ trong bảng (mã đã bỏ khỏi app phải bỏ khỏi tài liệu)", () => {
    const all = new Set(TROUBLE_IDS.flatMap((id) => Object.keys(CODE_LEVELS[id])));
    for (const m of md.matchAll(/^\| `([A-Za-z]+)` \|/gm)) expect(all.has(m[1]!), `mã ${m[1]}`).toBe(true);
  });

  it("nêu các nút có thật của trang: Kiểm tra tất cả, Kiểm tra tự động, Kiểm tra lại, Kiểm tra sau N giây, nút sửa island", () => {
    for (const k of ["runAll", "run", "rerun", "fix_replace-island"]) expect(md, k).toContain(d[k]!);
    expect(md).toContain(d.runDelayed!.replace("{s}", "5"));
  });

  it("nói rõ kiểm tra không gửi gì ra mạng và nhắc gói chẩn đoán", () => {
    expect(md).toMatch(lang === "vi" ? /không gửi gì ra mạng/ : /sends nothing over the network/);
    expect(md).toContain(lang === "vi" ? "Sức khỏe & chẩn đoán" : "Health & diagnostics");
  });

  it("ảnh minh họa có thật và là ảnh của đúng ngôn ngữ", () => {
    expect(md).toContain(`img/troubleshooting-${lang}.png`);
  });
});

describe("README không lẫn tài liệu lập trình, và liên thông vi/en", () => {
  const vi = read("README.md");
  const en = read("README.en.md");
  it("README không còn lệnh phát triển (npm install/build/test, vitest) — đã chuyển sang docs/development.md", () => {
    for (const md of [vi, en]) {
      expect(md).not.toMatch(/npm (install|run build|run dev|run test|run qa|start)\b/);
      expect(md).not.toMatch(/\bvitest\b/);
    }
    expect(read("docs/development.md")).toMatch(/npm run build/);
  });
  it("hai README trỏ qua nhau, có mục Cài đặt/Gỡ cài đặt/Cập nhật/FAQ và trỏ tới trang Khắc phục sự cố", () => {
    expect(vi).toContain("README.en.md"); expect(en).toContain("README.md");
    for (const h of ["## Cài đặt", "## Cập nhật", "## Gỡ cài đặt", "## Hỏi nhanh", "## Riêng tư"]) expect(vi, h).toContain(h);
    for (const h of ["## Install", "## Update", "## Uninstall", "## FAQ", "## Privacy"]) expect(en, h).toContain(h);
    expect(vi).toContain("docs/troubleshooting.md"); expect(en).toContain("docs/troubleshooting.en.md");
  });
  it("README dùng ảnh chuẩn đúng ngôn ngữ", () => {
    expect(vi).toMatch(/visual-baseline\/vi\//); expect(vi).not.toMatch(/visual-baseline\/en\//);
    expect(en).toMatch(/visual-baseline\/en\//); expect(en).not.toMatch(/visual-baseline\/vi\//);
  });
  it("README không khẳng định đã có bản phát hành hay đã ký số khi chưa có", () => {
    expect(vi).toMatch(/chưa có bản phát hành nào/);
    expect(vi).toMatch(/chưa ký số/);
    expect(en).toMatch(/no release has been published/);
    expect(en).toMatch(/not code-signed/);
  });
});

describe("CHANGELOG, CONTRIBUTING", () => {
  it("CHANGELOG theo Keep a Changelog: có mục [Chưa phát hành] và các nhóm Thêm/Thay đổi/Sửa", () => {
    const c = read("CHANGELOG.md");
    expect(c).toMatch(/^## \[Chưa phát hành\]$/m);
    expect(c).toMatch(/^#### Thêm$/m); expect(c).toMatch(/^#### Thay đổi$/m); expect(c).toMatch(/^#### Sửa$/m);
    expect(c).toContain("keepachangelog.com");
  });
  it("CONTRIBUTING nêu quy ước nhánh feat/<slug>, OWNERSHIP.md và npm run qa", () => {
    const c = read("CONTRIBUTING.md");
    expect(c).toContain("feat/<slug>"); expect(c).toContain("OWNERSHIP.md"); expect(c).toContain("npm run qa");
  });
});
