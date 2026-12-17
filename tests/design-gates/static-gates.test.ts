import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error — module .mjs không có file kiểu; vitest nạp trực tiếp.
import { ALLOWED_SYMBOLS, COLOR_EXCLUDE, detectIconPacks, iconNoticeSection, ratchetViolations, scanColors, scanEmoji, scanSymbols } from "../../scripts/visual/gates-lib.mjs";

const ROOT = resolve(__dirname, "..", "..");
const read = (f: string) => readFileSync(resolve(ROOT, f), "utf8");
const baseline = (f: string) => JSON.parse(read(f)).files as Record<string, any>;

const fmt = (bad: Array<{ file: string; base: number; cur: number; ch?: string }>) => bad.map((b) => `  ${b.file}${b.ch ? ` "${b.ch}"` : ""}: cơ sở ${b.base}, hiện ${b.cur}`).join("\n");

describe("cổng: không emoji / ký tự đặc biệt làm icon (Prompt 11.8)", () => {
  it("không có emoji thật (U+1F000+, U+FE0F) trong src/renderer", () => {
    expect(scanEmoji(ROOT), "emoji ở: " + scanEmoji(ROOT).join(", ")).toEqual([]);
  });

  it("danh sách ngoại lệ ký tự ngắn gọn và mỗi mục có lý do", () => {
    const keys = Object.keys(ALLOWED_SYMBOLS);
    expect(keys.length).toBeLessThanOrEqual(8);
    for (const k of keys) expect(String(ALLOWED_SYMBOLS[k]).length).toBeGreaterThan(10);
  });

  it("ký tự đặc biệt (mũi tên, kỹ thuật, hình học, dingbats) không tăng so với đường cơ sở; chỉ được giảm", () => {
    const bad = ratchetViolations(scanSymbols(ROOT), baseline("tests/design-gates/baseline-symbols.json"));
    expect(bad, "Có ký tự bị cấm MỚI trong src/renderer (dùng <Icon/> SVG của icons.tsx hoặc IconButton của design/):\n" + fmt(bad)).toEqual([]);
  });

  it("đường cơ sở ký tự là các ký tự nằm trong khối bị cấm, mỗi mục là số nguyên dương", () => {
    for (const [f, chars] of Object.entries(baseline("tests/design-gates/baseline-symbols.json"))) {
      for (const [ch, n] of Object.entries(chars as Record<string, number>)) {
        expect(/[\u2190-\u21FF\u2300-\u23FF\u25A0-\u27BF\u2B00-\u2BFF]/u.test(ch), `${f} ${ch}`).toBe(true);
        expect(Number.isInteger(n) && n > 0, `${f} ${ch}`).toBe(true);
      }
    }
  });
});

describe("cổng: màu viết cứng chỉ được giảm (design/tokens.css là nguồn duy nhất)", () => {
  it("số màu (#hex, rgb(, rgba(, hsl() từng file .css/.tsx không vượt đường cơ sở", () => {
    const bad = ratchetViolations(scanColors(ROOT), baseline("tests/design-gates/baseline-colors.json"));
    expect(bad, "Màu viết cứng TĂNG hoặc file mới có màu viết cứng. Dùng var(--ai-*) từ design/tokens.css:\n" + fmt(bad)).toEqual([]);
  });

  it("design/tokens.css bị loại khỏi phép đếm và không nằm trong đường cơ sở", () => {
    expect(COLOR_EXCLUDE.has("src/renderer/design/tokens.css")).toBe(true);
    expect(Object.keys(baseline("tests/design-gates/baseline-colors.json"))).not.toContain("src/renderer/design/tokens.css");
    expect(Object.keys(scanColors(ROOT))).not.toContain("src/renderer/design/tokens.css");
  });

  it("đường cơ sở là số nguyên dương cho từng file", () => {
    for (const [f, n] of Object.entries(baseline("tests/design-gates/baseline-colors.json"))) {
      expect(Number.isInteger(n) && n > 0, f).toBe(true);
    }
  });
});

describe("cổng: THIRD_PARTY_NOTICES.md khớp bộ icon đang dùng", () => {
  const notices = read("THIRD_PARTY_NOTICES.md");

  it("không có bộ icon bên thứ ba nào trong phụ thuộc hoặc mã mà chưa ghi giấy phép", () => {
    const packs = detectIconPacks(ROOT) as Array<{ name: string; license: string; where: string[] }>;
    for (const p of packs) {
      expect(notices.toLowerCase(), `${p.name} (${p.license}) xuất hiện ở ${p.where.join(", ")} nhưng THIRD_PARTY_NOTICES.md chưa ghi`).toContain(p.name.toLowerCase());
    }
  });

  it("có mục riêng cho bộ icon: ghi rõ tự thiết kế hoặc nguồn + giấy phép", () => {
    const sec = iconNoticeSection(notices) as string | null;
    // Nếu test này đỏ: thêm mục "## Bộ icon" vào THIRD_PARTY_NOTICES.md (nội dung gợi ý ở NOTES/visual-regression.md).
    expect(sec, "THIRD_PARTY_NOTICES.md chưa có mục (tiêu đề chứa chữ \"icon\") cho bộ icon; xem NOTES/visual-regression.md").not.toBeNull();
    const packs = detectIconPacks(ROOT) as Array<{ name: string }>;
    if (packs.length === 0) expect(sec!.toLowerCase()).toMatch(/tự thiết kế|tự vẽ/);
    else for (const p of packs) expect(sec!.toLowerCase()).toContain(p.name.toLowerCase());
  });

  it("icons.tsx là SVG tự vẽ: không nhúng tài nguyên icon ngoài (font icon, URL, import gói icon)", () => {
    const src = read("src/renderer/icons.tsx");
    expect(src).not.toMatch(/from\s+["'](lucide|@phosphor|react-icons|@heroicons|feather|@tabler|@mui\/icons)/i);
    expect(src).not.toMatch(/https?:\/\//);
    expect(src).toContain("<svg");
  });
});
