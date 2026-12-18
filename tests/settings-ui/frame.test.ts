import { describe, expect, it } from "vitest";
import { SETTINGS_GROUPS } from "../../src/core/m7-types";
import { SECTION_IDS } from "../../src/core/settings-export";
import { GROUP_OF_PAGE, PAGE_ALIAS, PAGE_ORDER, SECTION_OF_PAGE, collectEntries, groupOf, navGroups, pageOfTab, resolveRoute } from "../../src/renderer/settings-model";
import { MODULES } from "../../src/renderer/settings-modules";
import { st } from "../../src/renderer/settings-i18n";
import { SETTINGS_TABS } from "../../src/renderer/settings-tabs";
import { AssistantCore } from "../../src/renderer/settings-tabs/assistant-core";
import type { SettingsCtx } from "../../src/renderer/settings-tabs/ctx";
import { ApproveOnIsland, HookClaude } from "../../src/renderer/settings-tabs/hook-claude";
import { sec } from "../../src/renderer/settings-tabs/sec";
import { PAGE_IDS } from "../../src/renderer/priv/model";
import { VoiceCore } from "../../src/renderer/settings-tabs/voice-core";
import { Group, Row } from "../../src/renderer/settings-ui";

/** Trang thật trong thanh bên: GROUP_OF_PAGE (lõi + tab) trừ trang đã gộp (alias). */
const NAV_IDS = [...new Set([...Object.keys(GROUP_OF_PAGE), ...SETTINGS_TABS.map((t) => t.id)])].filter((id) => !PAGE_ALIAS[id]);

describe("alias trang đã gộp", () => {
  it("#voice → Trợ lý › Giọng nói, #codex → Agent › Codex; trang thật giữ nguyên", () => {
    expect(resolveRoute("#voice", NAV_IDS)).toEqual({ page: "assistant", sec: "voice" });
    expect(resolveRoute("#codex", NAV_IDS)).toEqual({ page: "agents", sec: "codex" });
    expect(resolveRoute("#assistant", NAV_IDS)).toEqual({ page: "assistant" });
    expect(resolveRoute("agents", NAV_IDS)).toEqual({ page: "agents" });
    expect(resolveRoute("#khong-co", NAV_IDS)).toBeNull();
    expect(resolveRoute("#welcome", NAV_IDS)).toBeNull();
    expect(resolveRoute("", NAV_IDS)).toBeNull();
  });
  it("alias chỉ trỏ tới trang có thật; khóa hợp lệ với kênh app:settings (/^#[a-z]+$/)", () => {
    for (const [k, a] of Object.entries(PAGE_ALIAS)) {
      expect(NAV_IDS, k).toContain(a.page);
      expect(`#${k}`).toMatch(/^#[a-z]+$/);
      expect(NAV_IDS, `${k} không còn trong thanh bên`).not.toContain(k);
    }
    for (const id of ["assistant", "agents", "notify", "ent", "peeks"]) expect(`#${id}`).toMatch(/^#[a-z]+$/);
  });
  it("tab đăng ký bằng id cũ được vẽ ở trang đích", () => {
    expect(pageOfTab("codex")).toBe("agents");
    expect(pageOfTab("agents")).toBe("agents");
    expect(pageOfTab("calendar")).toBe("calendar");
  });
  it("thanh bên: nhóm AI & Agent gồm Trợ lý AI, Agent và Điều khiển máy", () => {
    const g = navGroups(NAV_IDS.map((id) => ({ id }))).find((x) => x.group === "agent");
    expect(g?.pages.map((p) => p.id)).toEqual(["assistant", "agents", "cu"]);
    expect(st("vi", "group.agent")).toBe("AI & Agent");
    expect(st("vi", "page.assistant")).toBe("Trợ lý AI");
    for (const id of PAGE_ORDER) expect(PAGE_ALIAS[id], id).toBeUndefined();
    expect(groupOf("assistant")).toBe("agent");
  });
});

describe("nơi gọi cũ vẫn tới được trang", () => {
  it("mọi trang Trung tâm riêng tư trỏ tới (gồm voice, agents) đều resolve được", () => {
    for (const id of PAGE_IDS) expect(resolveRoute(id, NAV_IDS), id).not.toBeNull();
  });
  it("LiveView/AssistantView vẫn dùng #voice / #assistant", () => {
    expect(resolveRoute("#voice", NAV_IDS)?.page).toBe("assistant");
    expect(resolveRoute("#assistant", NAV_IDS)?.page).toBe("assistant");
  });
});

describe("Đặt lại mục này theo trang", () => {
  it("mọi giá trị là id mục có thật trong settings-export; agents→agent, assistant→assistant", () => {
    for (const [p, id] of Object.entries(SECTION_OF_PAGE)) expect(SECTION_IDS, p).toContain(id);
    expect(SECTION_OF_PAGE.agents).toBe("agent");
    expect(SECTION_OF_PAGE.assistant).toBe("assistant");
  });
  it("mọi trang lõi (trừ Giới thiệu/Sao lưu) có mục đặt lại; trang alias không cần", () => {
    for (const id of ["general", "features", "appearance", "assistant", "notify", "hotkeys", "privacy", "advanced", "agents"]) expect(SECTION_OF_PAGE[id], id).toBeTruthy();
    for (const id of ["about", "backup", "voice", "codex"]) expect(SECTION_OF_PAGE[id], id).toBeUndefined();
  });
});

describe("nhãn module", () => {
  it("module theo dõi và trợ lý đặt tên rõ: mỗi agent một công tắc", () => {
    const name = (id: string) => MODULES.find((m) => m.id === id)!;
    expect(name("agents").vi).toBe("Theo dõi Claude Code");
    expect(name("codex").vi).toBe("Theo dõi Codex");
    expect(name("assistant").vi).toContain("Claude/Codex");
    expect(name("assistant").en).toContain("Claude/Codex");
    for (const m of MODULES) { expect(m.vi.trim()).not.toBe(""); expect(m.en.trim()).not.toBe(""); }
  });
});

/** ctx giả: khối lõi là hàm thuần nên dựng cây phần tử được mà không cần React/DOM. */
const ctx = {
  s: { assistantProvider: "cli", assistantModel: "", assistantWithAgents: true, assistantDailyTokens: 0, assistantWeb: false, approveFromIsland: false, voiceQuality: "auto", voiceMic: "", voiceNoise: false, voiceGpu: false, voiceLang: "vi", speak: false },
  d: { hasApiKey: false, hooks: { installed: false, codex: "off" } }, L: "vi", vi: true, busy: "", working: "…", cli: null, voice: null, tts: null, ttsTest: "", models: [], key: "",
  dv: () => "", dh: () => "", ts: (k: string) => k, pctOf: () => 0,
} as unknown as SettingsCtx;

describe("khối lõi tách khỏi Settings.tsx vẫn tìm được từng hàng", () => {
  const titles = (node: unknown, page: string) => collectEntries(node as never, page, { Row, Group }).map((e) => e.label);
  it("AssistantCore / VoiceCore / HookClaude là hàm thuần trả Group → Row", () => {
    expect(titles(AssistantCore(ctx), "assistant")).toEqual(expect.arrayContaining(["Nhà cung cấp", "Cách kết nối Claude", "Model mặc định", "Giới hạn token / ngày"]));
    expect(titles(VoiceCore(ctx), "assistant")).toEqual(expect.arrayContaining(["Chất lượng nhận dạng", "Micro", "Nói chen ngang", "Đọc to câu trả lời"]));
    expect(titles(HookClaude(ctx), "agents")).toEqual(expect.arrayContaining(["Trạng thái hook Claude Code", "Cài đặt hook Claude Code"]));
    // Allow / Deny trên island đã chuyển sang mục Chung của trang Agent (ux-set-agent): khối riêng.
    expect(titles(ApproveOnIsland(ctx), "agents")).toEqual(["Allow / Deny ngay trên island"]);
  });
  it("tiêu đề Group làm section; mốc sec() không sinh hàng", () => {
    const e = collectEntries([sec("voice", "Giọng nói"), VoiceCore(ctx)] as never, "assistant", { Row, Group });
    expect(e.find((x) => x.label === "Micro")?.section).toBe("Giọng nói");
    expect(e.every((x) => x.page === "assistant")).toBe(true);
    const m = sec("codex", "Codex");
    expect(m.props["data-sec"]).toBe("codex");
    expect(m.props["data-label"]).toBe("Codex");
    expect(m.props["aria-hidden"]).toBe("true");
  });
  it("neo trùng tên đánh số theo thứ tự xuất hiện xuyên các khối của cùng trang", () => {
    const seen = new Map<string, number>();
    const a = collectEntries(HookClaude(ctx) as never, "assistant", { Row, Group }, seen);
    const b = collectEntries(HookClaude(ctx) as never, "assistant", { Row, Group }, seen);
    const c = collectEntries(HookClaude(ctx) as never, "assistant", { Row, Group }, seen);
    expect([...a, ...b].filter((x) => x.label === "Trạng thái hook Claude Code").map((x) => x.anchor)).toEqual(["trang-thai-hook-claude-code", "trang-thai-hook-claude-code#2"]);
    expect([...a, ...b, ...c].filter((x) => x.label === "Cài đặt hook Claude Code").map((x) => x.anchor)).toEqual(["cai-dat-hook-claude-code", "cai-dat-hook-claude-code#2", "cai-dat-hook-claude-code#3"]);
  });
  it("mọi nhóm của khung đều có trang", () => {
    for (const g of SETTINGS_GROUPS) expect(Object.values(GROUP_OF_PAGE)).toContain(g);
  });
});
