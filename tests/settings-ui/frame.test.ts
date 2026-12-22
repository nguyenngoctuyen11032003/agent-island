import { describe, expect, it } from "vitest";
import { SECTION_IDS } from "../../src/core/settings-export";
import { PAGE_ALIAS, PAGES, RESET_OF_BLOCK, RESET_OF_PAGE, collectEntries, openFor, pageOfTab, resolveRoute } from "../../src/renderer/settings-model";
import { MODULES } from "../../src/renderer/settings-modules";
import { AssistantCore } from "../../src/renderer/settings-tabs/assistant-core";
import type { SettingsCtx } from "../../src/renderer/settings-tabs/ctx";
import { ApproveOnIsland, HookClaude } from "../../src/renderer/settings-tabs/hook-claude";
import { sec } from "../../src/renderer/settings-tabs/sec";
import { PAGE_IDS } from "../../src/renderer/priv/model";
import { VoiceCore } from "../../src/renderer/settings-tabs/voice-core";
import { Group, Row } from "../../src/renderer/settings-ui";

describe("alias trang đã gộp", () => {
  it("#voice → Trợ lý › Giọng nói, #codex → mục Codex; trang thật giữ nguyên", () => {
    expect(resolveRoute("#voice")).toEqual({ page: "assistant", sec: "voice" });
    expect(resolveRoute("#codex")).toEqual({ page: "assistant", sec: "codex" });
    expect(resolveRoute("#assistant")).toEqual({ page: "assistant" });
    expect(resolveRoute("agents")).toEqual({ page: "assistant", sec: "chung" });
    expect(resolveRoute("#khong-co")).toBeNull();
    expect(resolveRoute("#welcome")).toBeNull();
    expect(resolveRoute("#constructor")).toBeNull();
    expect(resolveRoute("")).toBeNull();
  });
  it("alias chỉ trỏ tới trang có thật; khóa hợp lệ với kênh app:settings (/^#[a-z]+$/)", () => {
    for (const [k, a] of Object.entries(PAGE_ALIAS)) {
      expect(PAGES, k).toContain(a.page);
      expect(`#${k}`).toMatch(/^#[a-z]+$/);
      expect(PAGES, `${k} không còn trong thanh bên`).not.toContain(k);
    }
  });
  it("tab đăng ký bằng id cũ được vẽ ở trang đích; mốc trong phần thu gọn mở đúng phần", () => {
    expect(pageOfTab("codex")).toBe("assistant");
    expect(pageOfTab("calendar")).toBe("features");
    expect(pageOfTab("general")).toBe("general");
    expect(openFor("trouble")).toEqual(["advanced", "trouble"]);
    expect(openFor("codex")).toEqual(["agents"]);
    expect(openFor("media")).toEqual(["media"]);
  });
});

describe("nơi gọi cũ vẫn tới được trang", () => {
  it("mọi trang Trung tâm riêng tư trỏ tới (gồm voice, agents) đều resolve được", () => {
    for (const id of PAGE_IDS) expect(resolveRoute(id), id).not.toBeNull();
  });
});

describe("Đặt lại mục này", () => {
  it("mọi giá trị là id mục có thật trong settings-export; agents→agent, assistant→assistant", () => {
    for (const [p, id] of Object.entries({ ...RESET_OF_PAGE, ...RESET_OF_BLOCK })) expect(SECTION_IDS, p).toContain(id);
    expect(RESET_OF_BLOCK.agents).toBe("agent");
    expect(RESET_OF_BLOCK.assistant).toBe("assistant");
  });
  it("mọi mục cũ có nút đặt lại vẫn còn nút (đầu trang hoặc cuối khối)", () => {
    const all = new Set(Object.values({ ...RESET_OF_PAGE, ...RESET_OF_BLOCK }));
    for (const id of ["general", "modules", "timer", "appearance", "smart", "notifications", "inbox", "calendar", "profiles", "media", "controls", "assistant", "agent", "hotkeys", "privacy", "advanced"]) expect([...all], id).toContain(id);
  });
  it("trang gộp nhiều mục không có nút đặt lại ở đầu trang (không đặt lại thứ đang không thấy)", () => {
    for (const id of ["appearance", "notify", "assistant", "about"]) expect(RESET_OF_PAGE[id], id).toBeUndefined();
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
});
