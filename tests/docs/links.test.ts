import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { anchorsOf, checkFile, linksOf, slugify, stripCode } from "./md-links";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Tài liệu của gói g12-docs: PHẢI không có liên kết hỏng. */
const OWN_DOCS = [
  "README.md", "README.en.md", "CHANGELOG.md", "CONTRIBUTING.md", "SECURITY.md",
  "docs/user-guide.md", "docs/features.md", "docs/development.md", "docs/troubleshooting.md", "docs/troubleshooting.en.md",
];

describe("bộ kiểm liên kết (chính nó)", () => {
  it("neo theo kiểu GitHub: giữ chữ có dấu, bỏ dấu câu, khoảng trắng thành gạch", () => {
    expect(slugify("Kiểm tra bản tải về (dành cho người dùng cuối)")).toBe("kiểm-tra-bản-tải-về-dành-cho-người-dùng-cuối");
    expect(slugify("2. Hook không hoạt động")).toBe("2-hook-không-hoạt-động");
    expect(slugify("Riêng tư & dữ liệu")).toBe("riêng-tư--dữ-liệu");
    expect(slugify("Dùng `npm run qa` nhanh")).toBe("dùng-npm-run-qa-nhanh");
    expect(slugify("Xem [tài liệu](a.md) ngay")).toBe("xem-tài-liệu-ngay");
  });
  it("tiêu đề trùng nhau được đánh số -1, -2", () => {
    const a = anchorsOf("# A\n## Mục\n## Mục\n## Mục\n");
    expect([...a]).toEqual(["a", "mục", "mục-1", "mục-2"]);
  });
  it("khối mã và mã nội dòng không bị coi là liên kết hay tiêu đề", () => {
    const md = "```md\n# Không phải tiêu đề\n[x](khong-co.md)\n```\nCó `[y](cung-khong.md)` ở đây và [z](co.md).\n";
    expect(anchorsOf(md).size).toBe(0);
    expect(linksOf(md).map((l) => l.target)).toEqual(["co.md"]);
    expect(stripCode(md).split("\n").length).toBe(md.split("\n").length);
  });
  it("đích có ngoặc, bọc <…>, kèm tiêu đề, ảnh, tham chiếu, và bỏ qua chú thích HTML", () => {
    const md = '[a](x(1).md) [b](<y z.md>) [c](d.md "tiêu đề") ![i](h.png)\n[ref]: r.md\n<!-- [bị](bo-qua.md) -->\n';
    expect(linksOf(md).map((l) => l.target)).toEqual(["x(1).md", "y z.md", "d.md", "h.png", "r.md"]);
  });

  const tmp = mkdtempSync(join(tmpdir(), "ai-mdlinks-"));
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));
  it("bắt tệp không tồn tại, neo sai; chấp nhận liên kết đúng, http, mailto, neo trong cùng tệp, thư mục", () => {
    mkdirSync(join(tmp, "sub"), { recursive: true });
    writeFileSync(join(tmp, "sub", "b.md"), "# Tiêu đề B\n## Phần hai\n");
    writeFileSync(join(tmp, "sub", "anh.png"), "x");
    const a = join(tmp, "a.md");
    writeFileSync(a, [
      "# Trang A", "",
      "[ok](sub/b.md) [ok2](sub/b.md#phần-hai) [ok3](#trang-a) [ok4](sub) [ok5](sub/anh.png#bat-ky)",
      "[web](https://example.com/x.md#y) [mail](mailto:a@b.c) [dong](sub/b.md#L12)",
      "[hong1](sub/khong-co.md) [hong2](sub/b.md#khong-co) [hong3](#khong-co)",
    ].join("\n"));
    const ps = checkFile(a, tmp);
    expect(ps.map((p) => p.target)).toEqual(["sub/khong-co.md", "sub/b.md#khong-co", "#khong-co"]);
    expect(ps.every((p) => p.line === 5 && p.file === "a.md")).toBe(true);
  });
});

describe("liên kết tương đối trong tài liệu của gói g12-docs", () => {
  for (const rel of OWN_DOCS) {
    it(`${rel}: mọi liên kết tương đối và neo đều trỏ tới nơi có thật`, () => {
      const problems = checkFile(join(ROOT, rel), ROOT);
      expect(problems.map((p) => `${p.file}:${p.line} → ${p.target} (${p.why})`)).toEqual([]);
    });
  }
  it("danh sách tài liệu kiểm có đủ mọi tệp .md ở gốc kho và mọi tệp g12 trong docs/", () => {
    const rootMd = readdirSync(ROOT).filter((f) => /^(README|CHANGELOG|CONTRIBUTING|SECURITY)(\.en)?\.md$/.test(f));
    for (const f of rootMd) expect(OWN_DOCS, f).toContain(f);
    for (const f of OWN_DOCS) expect(statSync(join(ROOT, f)).isFile(), f).toBe(true);
  });
  it("ảnh chụp dùng trong README có thật (kể cả ảnh chuẩn hồi quy hình ảnh)", () => {
    for (const rel of ["README.md", "README.en.md"]) {
      const imgs = linksOf(readFileSyncUtf8(join(ROOT, rel))).filter((l) => /\.(png|jpe?g|gif|svg)$/i.test(l.target));
      expect(imgs.length, rel).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("các tài liệu khác trong docs/ (chỉ báo cáo, không làm hỏng cổng)", () => {
  it("quét toàn bộ .md dưới docs/ (trừ archive) mà không ném lỗi; số liên kết hỏng được ghi ra để người tích hợp xem", () => {
    const all: string[] = [];
    const walk = (d: string) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) { if (e.name !== "archive" && e.name !== "audit-shots") walk(p); } else if (e.name.endsWith(".md")) all.push(p); } };
    walk(join(ROOT, "docs"));
    const broken = all.flatMap((f) => checkFile(f, ROOT));
    // Thông tin cho người đọc log; tài liệu thuộc vùng khác không do gói này sửa.
    if (broken.length) console.log(`[docs] ${broken.length} liên kết hỏng ở tài liệu ngoài vùng g12:\n` + broken.map((p) => `  ${p.file}:${p.line} → ${p.target} (${p.why})`).join("\n"));
    expect(all.length).toBeGreaterThan(5);
  });
});

import { readFileSync } from "node:fs";
function readFileSyncUtf8(p: string): string { return readFileSync(p, "utf8"); }
