import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DEFAULT_UI_SETTINGS } from "../../src/core/m7-types";
import { buildEnv, bulkTargets, connectPlan, type ConnectEnv } from "../../src/renderer/onboarding/connectItems";
import { tr } from "../../src/renderer/onboarding/i18n";
import { initialState, needsAgentsApply, reduce, replay, type OnbAction } from "../../src/renderer/onboarding/model";
import type { StepCtx } from "../../src/renderer/onboarding/ctx";
import type { OnbApi } from "../../src/renderer/onboarding/onbApi";
import { StepRole } from "../../src/renderer/onboarding/StepRole";

const picked = { autostart: "unset", claude: "unset", codex: "unset", notif: "unset", mic: "unset", calendar: "unset", inbox: "unset" } as const;
const ENV: ConnectEnv = {
  windows: true, claude: { found: true, installed: false }, codex: { found: true, installed: false, nodeMissing: false }, notif: { on: false },
  autostart: { canRegister: true, on: false, blocked: false }, mic: { devices: 1, permission: "prompt" }, calendar: { on: false, accounts: 0 }, inbox: { available: true, on: true, sources: 0 },
};

describe("câu hỏi \"Bạn có dùng agent lập trình?\" (mô hình)", () => {
  it("cài mới: mặc định KHÔNG, không có gì để ghi", () => {
    const s = initialState();
    expect(s.agents).toBe(false);
    expect(needsAgentsApply(s)).toBe(false);
  });
  it("chọn Có ⇒ cần ghi; ghi xong ⇒ hết cần; đổi lại ⇒ cần ghi lại", () => {
    let s = replay([{ type: "setAgents", value: true }]);
    expect(needsAgentsApply(s)).toBe(true);
    s = reduce(s, { type: "agentsApplied" });
    expect(needsAgentsApply(s)).toBe(false);
    s = reduce(s, { type: "setAgents", value: false });
    expect(needsAgentsApply(s)).toBe(true);
  });
  it("người dùng cũ đang bật Agent: khởi đầu là Có và không cần ghi", () => {
    const s = initialState({ agents: true });
    expect(s.agents).toBe(true);
    expect(needsAgentsApply(s)).toBe(false);
  });
  it("chọn nhóm Lập trình = có dùng agent; nhóm khác thì không đụng tới", () => {
    expect(replay([{ type: "togglePreset", id: "coder" }]).agents).toBe(true);
    expect(replay([{ type: "setPresets", ids: ["coder", "office"] }]).agents).toBe(true);
    expect(replay([{ type: "togglePreset", id: "office" }, { type: "togglePreset", id: "gamer" }]).agents).toBe(false);
  });
  it("bỏ chọn nhóm Lập trình không tự tắt câu trả lời đã chọn ở câu hỏi riêng", () => {
    const acts: OnbAction[] = [{ type: "togglePreset", id: "coder" }, { type: "togglePreset", id: "coder" }];
    expect(replay(acts).agents).toBe(true);
  });
});

describe("thẻ Kết nối nhanh: Claude/Codex chỉ hiện khi dùng agent lập trình", () => {
  it("agentsOn=false ⇒ không có mục claude/codex, cũng không có dòng 'không hiện trên máy này'", () => {
    const p = connectPlan({ ...ENV, agentsOn: false }, picked);
    expect(p.items.map((i) => i.id)).not.toContain("claude");
    expect(p.items.map((i) => i.id)).not.toContain("codex");
    expect(p.hidden.map((h) => h.id)).not.toContain("claude");
    expect(bulkTargets(p)).toEqual(["autostart", "notif"]);
  });
  it("agentsOn=true hoặc vắng (tương thích) ⇒ như cũ", () => {
    expect(connectPlan({ ...ENV, agentsOn: true }, picked).items.map((i) => i.id)).toContain("claude");
    expect(connectPlan(ENV, picked).items.map((i) => i.id)).toContain("codex");
  });
  it("buildEnv chuyển cờ agentsOn", () => {
    expect(buildEnv(null, { agentsOn: false, claudeHookInstalled: false, notifOn: false, modules: {} }).agentsOn).toBe(false);
    expect(buildEnv(null, { claudeHookInstalled: false, notifOn: false, modules: {} }).agentsOn).toBeUndefined();
  });
});

const never = () => new Promise<never>(() => undefined);
const api = { presets: never } as unknown as OnbApi;
function ctxFor(actions: OnbAction[], lang: "vi" | "en" = "vi"): StepCtx {
  return {
    lang, t: (k, v) => tr(lang, k, v), state: actions.reduce(reduce, initialState({ lang })), dispatch: () => undefined, api,
    view: { language: lang, hotkey: "", display: "primary", notifOn: false, claudeHookInstalled: false, ui: DEFAULT_UI_SETTINGS, modules: {}, hotkeys: { launcher: "", assistant: "", voice: "" } },
    save: () => Promise.resolve(), reload: () => undefined,
  };
}
describe("vẽ câu hỏi ở bước 2", () => {
  it("hiện câu hỏi + hai lựa chọn, mặc định 'Không' được chọn (aria-pressed)", () => {
    const h = renderToStaticMarkup(createElement(StepRole, { ctx: ctxFor([]) }));
    expect(h).toContain("Bạn có dùng agent lập trình (Claude Code, Codex…)?");
    expect(h).toMatch(/aria-pressed="false"[^>]*data-agents="yes"/);
    expect(h).toMatch(/aria-pressed="true"[^>]*data-agents="no"/);
  });
  it("chọn Có ⇒ nút Có sáng; bản en cũng đủ chữ", () => {
    const h = renderToStaticMarkup(createElement(StepRole, { ctx: ctxFor([{ type: "setAgents", value: true }], "en") }));
    expect(h).toContain("Do you use coding agents (Claude Code, Codex…)?");
    expect(h).toMatch(/aria-pressed="true"[^>]*data-agents="yes"/);
  });
});
