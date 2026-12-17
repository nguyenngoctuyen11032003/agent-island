import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DEFAULT_LA_SETTINGS, type LaSettings } from "../../src/core/m9-types";
import { CiSettingsView } from "../../src/renderer/la-int/ci/CiSettings";
import { CI_SECRET_NAMES, createLaSecretApi, removeSecret, saveSecret, type LaSecretApi } from "../../src/renderer/la-int/ci/api";
import { dict as ciDict, makeTl as ciTl } from "../../src/renderer/la-int/ci/i18n";
import { DownloadsSettingsView, isFullPath } from "../../src/renderer/la-int/downloads/DownloadsSettings";
import { dict as dlDict, makeTl as dlTl } from "../../src/renderer/la-int/downloads/i18n";
import { Toggle } from "../../src/renderer/design";

const clone = (): LaSettings => structuredClone(DEFAULT_LA_SETTINGS);
const fakeApi = (has = false): LaSecretApi & { calls: unknown[][] } => {
  const calls: unknown[][] = [];
  return { calls, has: async (c, n) => { calls.push(["has", c, n]); return has; }, set: async (c, n, v) => { calls.push(["set", c, n, v]); }, clear: async (c, n) => { calls.push(["clear", c, n]); } };
};

/** Duyệt cây phần tử React (cả children lẫn prop dạng phần tử như `control`), gọi hàm cho từng phần tử. */
function walk(node: unknown, fn: (e: ReactElement<any>) => void): void {
  if (Array.isArray(node)) { node.forEach((n) => walk(n, fn)); return; }
  if (!isValidElement(node)) return;
  const e = node as ReactElement<any>;
  fn(e);
  for (const v of Object.values(e.props ?? {})) if (v && typeof v === "object") walk(v, fn);
}
const find = (root: ReactNode, pred: (e: ReactElement<any>) => boolean): ReactElement<any>[] => { const out: ReactElement<any>[] = []; walk(root, (e) => { if (pred(e)) out.push(e); }); return out; };

describe("CiSettings (giao diện)", () => {
  const t = ciTl("vi");
  it("mọi ô nhập có aria-label; ô bí mật là password; URL theo cổng; không có giá trị bí mật nào trong HTML", () => {
    const s = clone(); s.port = 51234; s.integrations.ci = { enabled: true, github: true, gitlab: true };
    const html = renderToStaticMarkup(createElement(CiSettingsView, { t, settings: s, onSettings: () => {}, api: fakeApi(true) }));
    for (const m of html.matchAll(/<input\b[^>]*>/g)) expect(m[0], m[0]).toMatch(/aria-label="[^"]+"/);
    expect(html).toContain("http://127.0.0.1:51234/v1/webhook/github");
    expect(html).toContain("http://127.0.0.1:51234/v1/webhook/gitlab");
    expect((html.match(/type="password"/g) ?? []).length).toBe(2);
    expect(html).not.toMatch(/<input[^>]*type="password"[^>]*value="[^"]/);
    expect(html).toContain("curl"); // hướng dẫn bộ chuyển tiếp cục bộ
    expect(html).toContain("127.0.0.1");
  });
  it("tắt: không hiện khối webhook khi provider tắt; cảnh báo khi cổng Live Activity tắt", () => {
    const s = clone(); s.integrations.ci = { enabled: true, github: false, gitlab: false };
    const html = renderToStaticMarkup(createElement(CiSettingsView, { t, settings: s, onSettings: () => {}, api: fakeApi() }));
    expect(html).not.toContain("/v1/webhook/");
    expect(html).toContain(t("portOff"));
    const s2 = clone(); s2.enabled = true; s2.integrations.ci = { enabled: true, github: true, gitlab: false };
    expect(renderToStaticMarkup(createElement(CiSettingsView, { t, settings: s2, onSettings: () => {}, api: fakeApi() }))).not.toContain(t("portOff"));
  });
  it("đổi công tắc lưu ĐỦ cả nhóm la (giữ cổng, protocol và các tích hợp khác)", () => {
    const s = clone(); s.enabled = true; s.port = 40000; s.protocol = true; s.integrations.obs.host = "10.0.0.5";
    const saved: LaSettings[] = [];
    const tree = CiSettingsView({ t, settings: s, onSettings: (n) => saved.push(n), api: fakeApi() });
    const toggles = find(tree, (e) => e.type === Toggle);
    expect(toggles.map((x) => x.props.label)).toEqual([t("enabled"), t("github"), t("gitlab")]);
    toggles[0]!.props.onChange(true);
    toggles[2]!.props.onChange(false);
    expect(saved[0]!.integrations.ci).toEqual({ enabled: true, github: true, gitlab: true });
    expect(saved[1]!.integrations.ci).toEqual({ enabled: false, github: true, gitlab: false });
    for (const n of saved) { expect(n.port).toBe(40000); expect(n.protocol).toBe(true); expect(n.enabled).toBe(true); expect(n.integrations.obs.host).toBe("10.0.0.5"); expect(n.integrations.downloads).toEqual(s.integrations.downloads); }
    expect(s.integrations.ci.enabled).toBe(false); // không đột biến đối tượng gốc
  });
  it("i18n: vi và en cùng khóa, không rỗng", () => {
    expect(Object.keys(ciDict.en).sort()).toEqual(Object.keys(ciDict.vi).sort());
    for (const lang of ["vi", "en"] as const) for (const v of Object.values(ciDict[lang])) expect(v.trim()).not.toBe("");
  });
});

describe("bí mật webhook qua IPC", () => {
  it("setSecret/hasSecret/clearSecret đúng tên kênh và dạng tham số", async () => {
    const calls: unknown[][] = [];
    const api = createLaSecretApi(async (name, ...args) => { calls.push([name, ...args]); return name === "hasSecret" ? true : undefined; });
    expect(await api.has("ci", CI_SECRET_NAMES.github)).toBe(true);
    await api.set("ci", CI_SECRET_NAMES.gitlab, "tok");
    await api.clear("ci", CI_SECRET_NAMES.github);
    expect(calls).toEqual([["hasSecret", { connector: "ci", name: "github.secret" }], ["setSecret", { connector: "ci", name: "gitlab.token", value: "tok" }], ["clearSecret", { connector: "ci", name: "github.secret" }]]);
  });
  it("hasSecret chỉ true khi đúng true (giá trị lạ → false); thiếu cầu → reject", async () => {
    expect(await createLaSecretApi(async () => "đã lưu").has("ci", "x")).toBe(false);
    await expect(createLaSecretApi().has("ci", "x")).rejects.toThrow();
  });
  it("saveSecret cắt khoảng trắng, từ chối rỗng/quá dài, báo lỗi khi IPC lỗi, không trả lại giá trị", async () => {
    const api = fakeApi();
    expect(await saveSecret(api, "ci", "github.secret", "  abc\n")).toBe("saved");
    expect(api.calls.at(-1)).toEqual(["set", "ci", "github.secret", "abc"]);
    expect(await saveSecret(api, "ci", "github.secret", "   ")).toBe("empty");
    expect(await saveSecret(api, "ci", "github.secret", "x".repeat(201))).toBe("empty");
    expect(api.calls.length).toBe(1);
    const failing: LaSecretApi = { has: async () => false, set: async () => { throw new Error("boom"); }, clear: async () => { throw new Error("boom"); } };
    expect(await saveSecret(failing, "ci", "n", "v")).toBe("error");
    expect(await removeSecret(failing, "ci", "n")).toBe("error");
    expect(await removeSecret(api, "ci", "n")).toBe("cleared");
  });
});

describe("DownloadsSettings (giao diện)", () => {
  const t = dlTl("vi");
  it("ô thư mục có aria-label; đường dẫn không đầy đủ → báo lỗi role=alert", () => {
    const s = clone(); s.integrations.downloads = { enabled: true, dir: "tai\\xuong" };
    const html = renderToStaticMarkup(createElement(DownloadsSettingsView, { t, settings: s, onSettings: () => {} }));
    for (const m of html.matchAll(/<input\b[^>]*>/g)) expect(m[0]).toMatch(/aria-label="[^"]+"/);
    expect(html).toContain('role="alert"');
    s.integrations.downloads.dir = "C:\\Users\\Ban\\Downloads";
    expect(renderToStaticMarkup(createElement(DownloadsSettingsView, { t, settings: s, onSettings: () => {} }))).not.toContain('role="alert"');
  });
  it("isFullPath", () => {
    for (const p of ["", "C:\\a", "d:/b", "\\\\srv\\share\\x"]) expect(isFullPath(p), p).toBe(true);
    for (const p of ["a", "..\\a", "\\a", "C:", "/usr"]) expect(isFullPath(p), p).toBe(false);
  });
  it("lưu ĐỦ cả nhóm la khi đổi thư mục/công tắc", () => {
    const s = clone(); s.port = 40001; s.integrations.ci.github = false;
    const saved: LaSettings[] = [];
    const tree = DownloadsSettingsView({ t, settings: s, onSettings: (n) => saved.push(n) });
    find(tree, (e) => e.type === Toggle)[0]!.props.onChange(true);
    find(tree, (e) => e.type === "input" && e.props.id === "lic-dl-dir")[0]!.props.onChange({ target: { value: "E:\\Tai" } });
    expect(saved[0]!.integrations.downloads.enabled).toBe(true);
    expect(saved[1]!.integrations.downloads.dir).toBe("E:\\Tai");
    for (const n of saved) { expect(n.port).toBe(40001); expect(n.integrations.ci.github).toBe(false); }
  });
  it("i18n: vi và en cùng khóa", () => {
    expect(Object.keys(dlDict.en).sort()).toEqual(Object.keys(dlDict.vi).sort());
  });
});
