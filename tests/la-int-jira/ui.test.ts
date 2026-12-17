import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_LA_SETTINGS, LA_POLL_MAX, LA_POLL_MIN, type LaSettings } from "../../src/core/m9-types";
import { createSecretApi } from "../../src/renderer/la-int/jira/api";
import { dict as jd, makeTl as jTl } from "../../src/renderer/la-int/jira/i18n";
import { JiraSettingsView, withJira } from "../../src/renderer/la-int/jira/JiraSettings";
import { dict as ld, makeTl as lTl } from "../../src/renderer/la-int/linear/i18n";
import { LinearSettingsView, withLinear } from "../../src/renderer/la-int/linear/LinearSettings";

const BASE: LaSettings = { ...DEFAULT_LA_SETTINGS, enabled: true, port: 50000, protocol: true, integrations: { ...DEFAULT_LA_SETTINGS.integrations, ci: { enabled: true, github: false, gitlab: true } } };
const tok = (status: "unknown" | "saved" | "none" = "none", error: "save" | "clear" | null = null) => ({ status, busy: false, error, save: vi.fn(async () => true), clear: vi.fn() });

for (const [name, dict] of [["jira", jd], ["linear", ld]] as const) {
  describe(`i18n ${name}`, () => {
    it("vi và en cùng khóa, không rỗng, không dấu chấm; cùng biến {x}", () => {
      expect(Object.keys(dict.en).sort()).toEqual(Object.keys(dict.vi).sort());
      const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
      for (const k of Object.keys(dict.vi) as Array<keyof typeof dict.vi>) {
        expect((dict.vi[k] as string).trim().length, k).toBeGreaterThan(0);
        expect((dict.en[k as never] as string).trim().length, k).toBeGreaterThan(0);
        expect(k).not.toContain(".");
        expect(vars(dict.en[k as never] as string), k).toEqual(vars(dict.vi[k] as string));
      }
    });
  });
}

describe("JiraSettingsView", () => {
  const render = (s: LaSettings = BASE, t = jTl("vi"), token = tok()) => renderToStaticMarkup(createElement(JiraSettingsView, { t, settings: s, onSettings: vi.fn(), token }));
  it("mọi input/textarea có aria-label; ô token là password, không có value", () => {
    const html = render(withJira(BASE, { enabled: true, baseUrl: "https://t.atlassian.net", email: "a@b.c" }));
    for (const tag of html.match(/<(input|textarea)\b[^>]*>/g) ?? []) expect(tag, tag).toMatch(/aria-label="[^"]+"/);
    const pw = html.match(/<input[^>]*type="password"[^>]*>/)![0];
    expect(pw).not.toMatch(/\bvalue="[^"]/);
    expect(pw).toContain('autoComplete="off"');
  });
  it("nêu rõ chỉ đọc / quyền tối thiểu / chỉ kết nối tới địa chỉ đã nhập (vi + en)", () => {
    expect(render()).toMatch(/Chỉ kết nối tới địa chỉ bạn nhập, bằng token của bạn/);
    expect(render()).toMatch(/Chỉ đọc/);
    expect(render()).toMatch(/quyền tối thiểu \(chỉ đọc\)/);
    const en = render(BASE, jTl("en"));
    expect(en).toMatch(/only connects to the address you enter, using your token/);
    expect(en).toMatch(/minimal \(read-only\) permissions/);
  });
  it("trạng thái token: chưa có / đã lưu / lỗi; nút Xóa chỉ bật khi đã lưu", () => {
    expect(render(BASE, jTl("vi"), tok("none"))).toContain("Chưa có token");
    const saved = render(withJira(BASE, { enabled: true }), jTl("vi"), tok("saved"));
    expect(saved).toContain("Đã lưu token");
    expect(saved).not.toMatch(/<button[^>]*disabled=""[^>]*>[^<]*<span[^>]*>Xóa token/);
    expect(render(BASE, jTl("vi"), tok("none", "save"))).toContain("Không lưu được token");
  });
  it("baseUrl độc hiện cảnh báo (aria-invalid)", () => {
    const html = render(withJira(BASE, { enabled: true, baseUrl: "http://x.example" }));
    // Mảnh cài đặt thật đã lọc baseUrl sai; ở đây ép giá trị sai thẳng vào View để kiểm cảnh báo.
    expect(html).toContain("aria-invalid");
    expect(html).toContain("https://");
  });
  it("withJira/withLinear giữ NGUYÊN các trường khác của nhóm la", () => {
    const n = withJira(BASE, { pollMin: 9 });
    expect(n.integrations.jira.pollMin).toBe(9);
    expect(n.enabled).toBe(true); expect(n.port).toBe(50000); expect(n.protocol).toBe(true);
    expect(n.integrations.ci).toEqual({ enabled: true, github: false, gitlab: true });
    expect(n.integrations.linear).toEqual(BASE.integrations.linear);
    const m = withLinear(BASE, { enabled: true });
    expect(m.integrations.linear.enabled).toBe(true);
    expect(m.integrations.jira).toEqual(BASE.integrations.jira);
    expect(m.port).toBe(50000);
    expect(BASE.integrations.linear.enabled).toBe(false); // không đột biến
  });
  it("chu kỳ có min/max đúng LA_POLL_MIN..MAX", () => {
    const html = render();
    expect(html).toContain(`min="${LA_POLL_MIN}"`);
    expect(html).toContain(`max="${LA_POLL_MAX}"`);
  });
});

describe("LinearSettingsView", () => {
  const render = (t = lTl("vi"), token = tok()) => renderToStaticMarkup(createElement(LinearSettingsView, { t, settings: BASE, onSettings: vi.fn(), token }));
  it("input có aria-label; nêu api.linear.app, chỉ đọc, không Bearer", () => {
    const html = render();
    for (const tag of html.match(/<(input|textarea)\b[^>]*>/g) ?? []) expect(tag, tag).toMatch(/aria-label="[^"]+"/);
    expect(html).toContain("api.linear.app");
    expect(html).toMatch(/Chỉ đọc/);
    expect(html).toMatch(/tiền tố Bearer/);
    expect(render(lTl("en"))).toMatch(/without a Bearer prefix/);
  });
});

describe("createSecretApi", () => {
  it("gọi đúng kênh và tham số; không đọc lại giá trị", async () => {
    const inv = vi.fn(async (name: string) => (name === "hasSecret" ? true : undefined));
    const api = createSecretApi("jira", inv);
    await api.set("abc");
    expect(inv).toHaveBeenLastCalledWith("setSecret", { connector: "jira", name: "token", value: "abc" });
    expect(await api.has()).toBe(true);
    expect(inv).toHaveBeenLastCalledWith("hasSecret", { connector: "jira", name: "token" });
    await api.clear();
    expect(inv).toHaveBeenLastCalledWith("clearSecret", { connector: "jira", name: "token" });
    expect(await createSecretApi("linear", async () => "chuỗi lạ").has()).toBe(false);
  });
  it("thiếu cầu → reject", async () => { await expect(createSecretApi("linear").has()).rejects.toThrow(); });
});

describe("CSS la-int-jira.css", () => {
  const css = readFileSync("src/renderer/styles/la-int-jira.css", "utf8");
  it("chỉ lớp lij-, không màu/px cứng, không animation", () => {
    for (const m of css.matchAll(/\.([a-zA-Z][\w-]*)/g)) expect(m[1], m[0]).toMatch(/^lij-/);
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/rgba?\(|hsla?\(/);
    expect(css.replace(/\b1px solid\b/g, "")).not.toMatch(/\d+px/); // chỉ cho phép viền 1px (cùng mẫu focus.css)
    expect(css).not.toMatch(/transition|animation/);
  });
});
