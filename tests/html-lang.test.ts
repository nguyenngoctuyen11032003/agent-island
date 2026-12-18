import { describe, expect, it } from "vitest";
import { syncHtmlLang } from "../src/renderer/html-lang";

describe("<html lang> theo ngôn ngữ (E2E-04)", () => {
  it("đặt lang khi khác và không ghi lại khi giống", () => {
    let writes = 0;
    const root = { _l: "vi", get lang() { return this._l; }, set lang(v: string) { writes++; this._l = v; } };
    syncHtmlLang("en", root);
    expect(root.lang).toBe("en");
    syncHtmlLang("en", root);
    expect(writes).toBe(1);
    syncHtmlLang("vi", root);
    expect(root.lang).toBe("vi");
  });
  it("giá trị lạ về vi; không có root thì bỏ qua", () => {
    const root = { lang: "en" };
    syncHtmlLang("fr" as never, root);
    expect(root.lang).toBe("vi");
    expect(() => syncHtmlLang("en", null)).not.toThrow();
  });
});
