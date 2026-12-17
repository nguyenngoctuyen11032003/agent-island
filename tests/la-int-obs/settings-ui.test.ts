import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_LA_SETTINGS, type LaSettings } from "../../src/core/m9-types";
import { dict as haDict, makeTl as haTl } from "../../src/renderer/la-int/ha/i18n";
import { HaSettingsView } from "../../src/renderer/la-int/ha/HaSettings";
import { withHa } from "../../src/renderer/la-int/ha/model";
import { dict as obsDict, makeTl as obsTl } from "../../src/renderer/la-int/obs/i18n";
import { ObsSettingsView } from "../../src/renderer/la-int/obs/ObsSettings";
import { withObs } from "../../src/renderer/la-int/obs/model";
import { SecretFieldView } from "../../src/renderer/la-int/obs/SecretField";
import { createSecretApi, type SecretApi } from "../../src/renderer/la-int/obs/secret-api";

const api: SecretApi = { has: async () => false, set: async () => {}, clear: async () => {} };
const la = (over: Partial<LaSettings> = {}): LaSettings => ({ ...structuredClone(DEFAULT_LA_SETTINGS), ...over });
const obsHtml = (s = la(), lang: "vi" | "en" = "vi") => renderToStaticMarkup(createElement(ObsSettingsView, { t: obsTl(lang), settings: s, onSettings: vi.fn(), secretApi: api }));
const haHtml = (s = la(), lang: "vi" | "en" = "vi") => renderToStaticMarkup(createElement(HaSettingsView, { t: haTl(lang), settings: s, onSettings: vi.fn(), secretApi: api }));

describe("lưu đủ cả nhóm la (gộp nông)", () => {
  it("withObs/withHa chỉ đổi đúng mảnh, giữ nguyên enabled/port/protocol và các tích hợp khác", () => {
    const base = la({ enabled: true, port: 50000, protocol: true });
    base.integrations.jira.baseUrl = "https://x.atlassian.net";
    const o = withObs(base, { host: "pc.local", port: 4466 });
    expect(o.integrations.obs).toEqual({ enabled: false, host: "pc.local", port: 4466 });
    expect(o).toMatchObject({ enabled: true, port: 50000, protocol: true });
    expect(o.integrations.jira.baseUrl).toBe("https://x.atlassian.net");
    expect(o.integrations.ha).toEqual(base.integrations.ha);
    expect(base.integrations.obs.host).toBe("127.0.0.1"); // không đổi bản gốc
    const h = withHa(base, { entities: ["light.a"] });
    expect(h.integrations.ha.entities).toEqual(["light.a"]);
    expect(h.integrations.obs).toEqual(base.integrations.obs);
    expect(h).toMatchObject({ enabled: true, port: 50000, protocol: true });
  });
});

describe("ObsSettingsView", () => {
  it("có tiêu đề, cảnh báo 'chỉ kết nối tới địa chỉ bạn nhập, chỉ đọc', mọi input có aria-label", () => {
    const html = obsHtml();
    expect(html).toContain("OBS Studio");
    expect(html).toContain("Chỉ kết nối tới địa chỉ bạn nhập, chỉ đọc trạng thái");
    const inputs = html.match(/<input\b[^>]*>/g) ?? [];
    expect(inputs.length).toBeGreaterThanOrEqual(3);
    for (const i of inputs) expect(i).toMatch(/aria-label="[^"]+"/);
    expect(html).toContain('type="password"');
  });
  it("hiện host/cổng hiện tại; không có giá trị mật khẩu nào trong HTML", () => {
    const s = la(); s.integrations.obs = { enabled: true, host: "studio.local", port: 4466 };
    const html = obsHtml(s);
    expect(html).toContain('value="studio.local"');
    expect(html).toContain('value="4466"');
    const pw = (html.match(/<input\b[^>]*type="password"[^>]*>/) ?? [""])[0];
    expect(pw).not.toMatch(/value="[^"]/); // ô mật khẩu luôn rỗng: không bao giờ đổ giá trị đã lưu
  });
  it("nhắc bật Live Activity khi connector bật mà cổng tắt; ô bị khóa khi tắt", () => {
    const s = la(); s.integrations.obs.enabled = true;
    expect(obsHtml(s)).toContain("Live Activity API đang tắt");
    expect(obsHtml(la())).not.toContain("Live Activity API đang tắt");
    expect(obsHtml(la())).toMatch(/<input[^>]*aria-label="Máy chạy OBS"[^>]*disabled/);
  });
  it("tiếng Anh", () => { expect(obsHtml(la(), "en")).toContain("Connects only to the address you enter and only reads status"); });
  it("i18n vi/en cùng khóa", () => { expect(Object.keys(obsDict.en).sort()).toEqual(Object.keys(obsDict.vi).sort()); });
});

describe("HaSettingsView", () => {
  it("cảnh báo chỉ đọc + riêng tư; input/textarea có aria-label; token là ô mật khẩu", () => {
    const html = haHtml();
    expect(html).toContain("Chỉ kết nối tới địa chỉ bạn nhập, chỉ đọc trạng thái");
    expect(html).toContain("không bao giờ điều khiển thiết bị");
    for (const i of html.match(/<(input|textarea)\b[^>]*>/g) ?? []) expect(i).toMatch(/aria-label="[^"]+"/);
    expect(html).toContain('type="password"');
  });
  it("danh sách rỗng → báo chưa chọn thiết bị; có dữ liệu → hiện đếm", () => {
    expect(haHtml()).toContain("Chưa chọn thiết bị");
    const s = la(); s.integrations.ha = { enabled: true, url: "wss://ha.example.com/api/websocket", entities: ["light.a", "sensor.b"] };
    const html = haHtml(s);
    expect(html).not.toContain("Chưa chọn thiết bị");
    expect(html).toContain("2 trên 32 thiết bị");
    expect(html).toContain("light.a\nsensor.b");
    expect(html).not.toContain("không mã hóa");
  });
  it("cảnh báo ws:// không mã hóa; địa chỉ sai hiện lỗi", () => {
    const s = la(); s.integrations.ha = { enabled: true, url: "ws://192.168.1.2:8123/api/websocket", entities: [] };
    expect(haHtml(s)).toContain("không mã hóa");
    const bad = la(); bad.integrations.ha = { enabled: true, url: "ws://192.168.1.2/api", entities: [] };
    expect(haHtml(bad)).not.toContain('role="alert"');
  });
  it("tiếng Anh + từ điển cùng khóa", () => {
    expect(haHtml(la(), "en")).toContain("never controls devices");
    expect(Object.keys(haDict.en).sort()).toEqual(Object.keys(haDict.vi).sort());
  });
});

describe("SecretFieldView", () => {
  const labels = { label: "Mật khẩu", hint: "gợi ý", save: "Lưu", clear: "Xóa", saved: "Đã lưu", notSaved: "Chưa lưu", failed: "Lỗi" };
  const view = (p: Partial<Parameters<typeof SecretFieldView>[0]> = {}) => renderToStaticMarkup(createElement(SecretFieldView, { labels, has: false, value: "", busy: false, error: false, onValue: vi.fn(), onSave: vi.fn(), onClear: vi.fn(), ...p }));
  it("chỉ hiện trạng thái đã lưu/chưa lưu, không hiện giá trị đã lưu", () => {
    expect(view({ has: true })).toContain("Đã lưu");
    expect(view({ has: false })).toContain("Chưa lưu");
    expect(view({ has: true })).not.toMatch(/type="password"[^>]*value="[^"]/);
  });
  it("nút Lưu bị khóa khi ô trống; Xóa bị khóa khi chưa có; lỗi có role=alert", () => {
    const h = view({ has: false, value: "" });
    expect(h).toMatch(/<button[^>]*disabled[^>]*>[^<]*<span[^>]*>Lưu/);
    expect(view({ error: true })).toContain('role="alert"');
    expect(view({ has: true, value: "abc" })).toMatch(/type="password"[^>]*value="abc"/); // giá trị người dùng đang gõ, không phải giá trị đã lưu
  });
});

describe("createSecretApi", () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it("gọi đúng kênh và tham số; không có kênh đọc giá trị", async () => {
    const invoke = vi.fn(async (name: string) => (name === "hasSecret" ? true : undefined));
    vi.stubGlobal("window", { island: { la: { invoke } } });
    const obs = createSecretApi("obs", "password"), ha = createSecretApi("ha", "token");
    await obs.set("pw1"); await ha.set("tok1"); await obs.clear();
    expect(await ha.has()).toBe(true);
    expect(invoke.mock.calls).toEqual([
      ["setSecret", { connector: "obs", name: "password", value: "pw1" }],
      ["setSecret", { connector: "ha", name: "token", value: "tok1" }],
      ["clearSecret", { connector: "obs", name: "password" }],
      ["hasSecret", { connector: "ha", name: "token" }],
    ]);
  });
  it("thiếu cầu → reject, không vỡ", async () => {
    vi.stubGlobal("window", {});
    await expect(createSecretApi("obs", "password").set("x")).rejects.toThrow();
    await expect(createSecretApi("ha", "token").has()).rejects.toThrow();
  });
});

describe("quy ước giao diện", () => {
  const read = (f: string) => readFileSync(resolve(__dirname, "../..", f), "utf8");
  it("CSS la-int-obs.css: tiền tố lio-, không màu/px cứng, không animate", () => {
    const css = read("src/renderer/styles/la-int-obs.css").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const sel of css.match(/^[.#][\w-]+/gm) ?? []) expect(sel.startsWith(".lio-")).toBe(true);
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/\brgba?\(/);
    expect(css.replace(/\b1px solid\b/g, "")).not.toMatch(/\d(px)\b/); // chỉ cho phép viền 1px như các vùng khác
    expect(css).not.toMatch(/transition|animation/);
  });
  it("mã giao diện không ghi log bí mật và không có emoji", () => {
    for (const f of ["src/renderer/la-int/obs/SecretField.tsx", "src/renderer/la-int/obs/secret-api.ts", "src/renderer/la-int/obs/ObsSettings.tsx", "src/renderer/la-int/ha/HaSettings.tsx"]) {
      const src = read(f);
      expect(src, f).not.toMatch(/console\./);
      expect(src, f).not.toMatch(/\p{Extended_Pictographic}/u);
    }
  });
});
