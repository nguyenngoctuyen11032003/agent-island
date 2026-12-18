import { describe, expect, it } from "vitest";
import { checkDict, checkLocaleFile, dictsOfModule, dotKeyProblems, flatBaseOf, pluralSuspects, scanHardcoded } from "../../src/renderer/i18n/check";
import { extraLanguages, overlayLookup, registerLocale, unregisterLocale } from "../../src/renderer/i18n/locales";
import { t } from "../../src/renderer/i18n";
import { registerLocaleTag } from "../../src/renderer/i18n/format";

const kinds = (p: Array<{ kind: string }>) => p.map((x) => x.kind).sort();

describe("checkDict", () => {
  it("từ điển đúng: không vấn đề", () => {
    expect(checkDict("x", { vi: { a: "Xin chào {n}", b: "Đóng" }, en: { a: "Hello {n}", b: "Close" } })).toEqual([]);
  });
  it("thiếu/thừa khóa, rỗng, biến lệch, plural hỏng", () => {
    const p = checkDict("x", {
      vi: { a: "Một", b: "Hai {n}", c: "Ba", d: "Bốn {n} nhóm" },
      en: { a: "One", b: "Two", c: "  ", d: "{n, plural, one {# group}}", e: "Extra" },
    });
    expect(kinds(p)).toEqual(["empty-en", "missing-vi", "plural", "vars"].sort());
  });
  it("en còn nguyên tiếng Việt có dấu là lỗi quên dịch; chữ chung (tên riêng) thì không", () => {
    expect(kinds(checkDict("x", { vi: { a: "Chưa lưu được thiết lập" }, en: { a: "Chưa lưu được thiết lập" } }))).toEqual(["untranslated-en"]);
    expect(checkDict("x", { vi: { a: "Tiếng Việt", b: "Claude Code" }, en: { a: "Tiếng Việt", b: "Claude Code" } })).toEqual([]);
    expect(checkDict("x", { vi: { a: "Open the file now" }, en: { a: "Open the file now" } }).map((x) => x.sev)).toEqual(["warn"]);
  });
  it("khóa có dấu chấm chỉ bị bắt bởi dotKeyProblems", () => {
    const d = { vi: { "a.b": "x" }, en: { "a.b": "y" } };
    expect(checkDict("x", d)).toEqual([]);
    expect(kinds(dotKeyProblems("x", d))).toEqual(["bad-key"]);
  });
  it("dictsOfModule nhận mọi export dạng { vi, en }", () => {
    const d = { vi: { a: "x" }, en: { a: "y" } };
    expect(dictsOfModule({ default: d, dict: d, other: 3, notDict: { vi: 1 } }).map((x) => x.name)).toEqual(["default", "dict"]);
  });
});

describe("tệp ngôn ngữ thêm bằng JSON", () => {
  const base = flatBaseOf({ vi: { ok: "Đồng ý" }, en: { ok: "OK" } }, { cal: { vi: { n: "{n} sự kiện" }, en: { n: "{n, plural, one {# event} other {# events}}" } } });
  it("bộ gốc phẳng: khóa trần cho CORE, ns.khóa cho namespace", () => {
    expect(Object.keys(base).sort()).toEqual(["cal.n", "ok"]);
  });
  it("thiếu khóa, thừa khóa, biến lệch, meta sai", () => {
    expect(checkLocaleFile({ meta: { code: "fr", name: "Français" }, strings: { ok: "D'accord", "cal.n": "{n, plural, one {# événement} other {# événements}}" } }, base)).toEqual([]);
    expect(kinds(checkLocaleFile({ meta: { code: "fr", name: "Français" }, strings: { ok: "D'accord", zzz: "x" } }, base))).toEqual(["extra", "missing"]);
    expect(kinds(checkLocaleFile({ meta: { code: "fr", name: "F" }, strings: { ok: "x", "cal.n": "{m} événements" } }, base))).toEqual(["vars"]);
    expect(kinds(checkLocaleFile({ meta: { code: "VI", name: "" }, strings: {} }, base)).filter((k) => k === "meta")).toHaveLength(2);
    expect(kinds(checkLocaleFile({ meta: { code: "en", name: "English" }, strings: {} }, base))).toContain("meta");
    expect(kinds(checkLocaleFile(null, base))).toEqual(["shape"]);
  });
  it("đăng ký: t() tra ngôn ngữ thêm, thiếu thì rơi về en; lỗi nặng thì không đăng ký", () => {
    try {
      const r = registerLocale({ meta: { code: "fr", name: "Français", tag: "fr-FR" }, strings: { agents: "Agents (fr)" } }, {});
      expect(r.ok).toBe(true);
      expect(t("fr", "agents")).toBe("Agents (fr)");
      expect(t("fr", "media")).toBe(t("en", "media")); // thiếu → en
      expect(overlayLookup("fr", "agents")).toBe("Agents (fr)");
      expect(extraLanguages()).toEqual([{ code: "fr", name: "Français" }]);
      expect(t("vi", "agents")).toBe("Agent"); // vi/en không bị ảnh hưởng
      expect(registerLocale({ meta: { code: "de", name: "Deutsch" }, strings: { ok: "{x}" } }, base).ok).toBe(false);
    } finally { unregisterLocale("fr"); registerLocaleTag("fr", "en-US"); }
    expect(extraLanguages()).toEqual([]);
    expect(t("fr", "agents")).toBe(t("en", "agents"));
  });
});

describe("scanHardcoded", () => {
  it("bắt chữ viết cứng giữa thẻ và thuộc tính; bỏ qua chuỗi qua t(), so sánh, kiểu generic, chú thích, tên riêng", () => {
    const src = `
      // <b>Chú thích không tính</b>
      export const A = () => (
        <div>
          <button aria-label="Đóng cửa sổ">{t("close")}</button>
          <span>Lưu thay đổi</span>
          <span>{t("x")} / {n}</span>
          <kbd>Esc</kbd><span>Claude Code</span><span>Tiếng Việt</span>
          <input placeholder="Nhập tên của bạn" title={t("y")} />
          <p>{a > b ? 1 : 2}</p>
        </div>);
      const m = new Map<string, Set<number>>();
      const f = (x: number) => x > 1 && y < 2;
    `;
    const hits = scanHardcoded(src).map((h) => h.text);
    expect(hits).toEqual(expect.arrayContaining(["Lưu thay đổi", 'aria-label="Đóng cửa sổ"', 'placeholder="Nhập tên của bạn"']));
    expect(hits).toHaveLength(3);
  });
});

describe("pluralSuspects", () => {
  it("gợi ý chuỗi en có '{n} <danh từ số nhiều>' mà chưa dùng plural", () => {
    const s = pluralSuspects({ a: "{n} items", b: "{n, plural, one {# item} other {# items}}", c: "{n} of 3 tried", d: "Done" }).map((x) => x.key);
    expect(s).toEqual(["a"]);
  });
});
