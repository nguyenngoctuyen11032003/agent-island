import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { t as tr, type Lang } from "../../src/renderer/i18n";
import codexI18n from "../../src/renderer/i18n/codex";
import agentsI18n from "../../src/renderer/i18n/agents";
import { collectEntries, PAGE_ALIAS, resolveRoute } from "../../src/renderer/settings-model";
import { Group, Row } from "../../src/renderer/settings-ui";
import { SETTINGS_TABS } from "../../src/renderer/settings-tabs";
import { tab as agentsTab } from "../../src/renderer/settings-tabs/agents";
import { tab as codexTab, codexIndex } from "../../src/renderer/settings-tabs/codex";
import { HOOK_IN_AGENTS_TAB } from "../../src/renderer/settings-tabs/hook-claude";
import type { SettingsCtx } from "../../src/renderer/settings-tabs/ctx";
import type { SettingsTabProps } from "../../src/renderer/settings-tabs/types";

const SRC = "src/renderer";
const read = (f: string) => readFileSync(`${SRC}/${f}`, "utf8");

const ctx = (vi: boolean) => ({
  s: { sound: true, staleSec: 120, approveFromIsland: false },
  d: { hasApiKey: false, hooks: { installed: false, codex: "off" } }, L: vi ? "vi" : "en", vi, busy: "", working: "…",
  dv: () => "", dh: () => "", ts: (k: string) => k, set: async () => undefined, hook: async () => undefined,
}) as unknown as SettingsCtx;

const props = (lang: Lang): SettingsTabProps => ({
  settings: { language: lang, features: {}, approveFromIsland: false } as never, lang,
  t: (k) => tr(lang, k), setFeature: async () => undefined, setMsg: () => undefined, reload: () => undefined, ctx: ctx(lang === "vi"),
});

describe("trang Agent đã gộp Codex", () => {
  it("codex.tsx không còn đăng ký trang riêng; chỉ còn một tab agents trong danh sách", () => {
    expect(codexTab).toBeNull();
    expect(SETTINGS_TABS.some((x) => x.id === "codex")).toBe(false);
    expect(SETTINGS_TABS.filter((x) => x.id === "agents")).toHaveLength(1);
    expect(HOOK_IN_AGENTS_TAB).toBe(true); // trang Trợ lý thôi vẽ nhóm hook Claude Code
  });
  it("alias #codex cuộn tới đúng mốc `codex` của trang Agent", () => {
    expect(PAGE_ALIAS.codex).toEqual({ page: "assistant", sec: "codex" });
    expect(resolveRoute("#codex")).toEqual({ page: "assistant", sec: "codex" });
    expect(resolveRoute("#agents")).toEqual({ page: "assistant", sec: "chung" });
  });
  for (const lang of ["vi", "en"] as const) {
    it(`mốc mục theo thứ tự chung → claude → codex → khac → tu-xa, đều có nhãn (${lang})`, () => {
      const html = renderToStaticMarkup(h(agentsTab!.Component, props(lang)));
      const marks = [...html.matchAll(/data-sec="([^"]+)" data-label="([^"]*)"/g)].map((m) => [m[1], m[2]]);
      expect(marks.map((m) => m[0])).toEqual(["chung", "claude", "codex", "khac", "tu-xa"]);
      for (const [, label] of marks) expect(label!.length).toBeGreaterThan(1);
    });
  }
  it("Allow/Deny, im lặng sau, âm báo nằm ở mục Chung; hook Claude Code ở mục Claude Code; mỗi cài đặt MỘT hàng", () => {
    const html = renderToStaticMarkup(h(agentsTab!.Component, props("vi")));
    const at = (s: string) => html.indexOf(s);
    expect(at("Allow / Deny ngay trên island")).toBeGreaterThan(at('data-sec="chung"'));
    expect(at("Allow / Deny ngay trên island")).toBeLessThan(at('data-sec="claude"'));
    for (const title of ["Coi là im lặng sau", "Âm báo khi agent cần bạn", "Ẩn phiên đã kết thúc sau"]) {
      expect(at(title), title).toBeGreaterThan(at('data-sec="chung"'));
      expect(at(title), title).toBeLessThan(at('data-sec="claude"'));
    }
    expect(at("Cài đặt hook Claude Code")).toBeGreaterThan(at('data-sec="claude"'));
    expect(at("Cài đặt hook Claude Code")).toBeLessThan(at('data-sec="codex"'));
    const rows = (sid: string) => html.split(`data-sid="${sid}"`).length - 1;
    expect(rows("cai-dat-hook-claude-code")).toBe(1);
    expect(rows("allow-deny-ngay-tren-island")).toBe(1);
    expect(rows("coi-la-im-lang-sau")).toBe(1);
  });
  it("AdaptersSection không lặp Claude/Codex (đã có mục riêng) và công tắc trùng bị bỏ", () => {
    const src = read("settings-tabs/agents.tsx");
    expect(src).toMatch(/OWN_SECTION: readonly AgentId\[\] = \["claude", "codex"\]/);
    expect(src).toMatch(/<AdaptersSection[^>]*hide=\{OWN_SECTION\}/);
    // không còn nhóm "Agent được theo dõi" nối chung với công tắc Claude/Codex
    expect(read("i18n/adapters.ts")).not.toContain("Agent được theo dõi");
  });
  it("chỉ dẫn Codex trỏ tới mục Chung của chính trang Agent, không còn 'trang Trợ lý/Assistant page'", () => {
    const ns = codexI18n as unknown as { vi: Record<string, string>; en: Record<string, string> };
    for (const lang of ["vi", "en"] as const) {
      const all = Object.values(ns[lang]).join("\n");
      expect(all, lang).not.toMatch(/trang Trợ lý|Assistant page/);
    }
    expect(ns.vi.permissionsDesc).toContain("mục Agent");
    expect(ns.en.permissionsDesc).toContain("Agents section");
  });
  it("chỉ mục tìm kiếm: hàng Codex/Chung/Claude khớp tiêu đề thật và thứ tự trang", () => {
    const p = props("vi");
    const entries = collectEntries(agentsTab!.index!(p), "agents", { Row, Group });
    const labels = entries.map((e) => e.label);
    expect(labels.indexOf("Allow / Deny ngay trên island")).toBeLessThan(labels.indexOf("Cài đặt hook Claude Code"));
    expect(labels.indexOf("Cài đặt hook Claude Code")).toBeLessThan(labels.indexOf("Cài đặt hook Codex"));
    expect(new Set(entries.map((e) => e.anchor)).size).toBe(entries.length); // không neo trùng
    // codexIndex khớp CodexSettings: mọi tiêu đề Row/Group của chỉ mục có trong nguồn thật
    const src = read("settings-tabs/codex.tsx");
    const real = [...src.slice(0, src.indexOf("export function codexIndex")).matchAll(/t\("(codex\.[A-Za-z]+)"\)/g)].map((m) => m[1]);
    const idx = [...codexIndex((k) => k).props.children as never[]].flatMap((g: { props: { title: string; children: unknown } }) => [g.props.title, ...[g.props.children].flat().map((r) => (r as { props: { title: string } }).props.title)]);
    for (const k of idx) expect(real, k).toContain(k);
  });
  it("khóa i18n mới đủ ở vi và en", () => {
    const keys = ["secGeneral", "secClaude", "secCodex", "secOthers", "secRemote", "sound", "stale", "projNames"];
    const ag = agentsI18n as unknown as { vi: Record<string, string>; en: Record<string, string> };
    for (const k of keys) { expect(ag.vi[k], `vi.${k}`).toBeTruthy(); expect(ag.en[k], `en.${k}`).toBeTruthy(); }
    const cx = codexI18n as unknown as { vi: Record<string, string>; en: Record<string, string> };
    for (const k of ["gInstall", "gStatus", "gApprove", "gTestG", "gUsageG", "gSessionsG", "manageDesc", "approveRow", "approveOn", "approveOff", "openGeneral"]) { expect(cx.vi[k], `vi.${k}`).toBeTruthy(); expect(cx.en[k], `en.${k}`).toBeTruthy(); }
    expect(Object.keys(cx.vi).sort()).toEqual(Object.keys(cx.en).sort());
    expect(Object.keys(ag.vi).sort()).toEqual(Object.keys(ag.en).sort());
  });
});
