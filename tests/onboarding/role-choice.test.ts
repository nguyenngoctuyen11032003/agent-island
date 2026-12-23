import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DEFAULT_UI_SETTINGS } from "../../src/core/m7-types";
import { applyPresets, KNOWN_MODULES, undoPresetPatch, type PresetInput } from "../../src/core/presets";
import type { StepCtx } from "../../src/renderer/onboarding/ctx";
import { tr } from "../../src/renderer/onboarding/i18n";
import { appliedPresets, initialState, needsAgentsApply, needsPresetApply, reduce, replay, type OnbAction, type OnbInit } from "../../src/renderer/onboarding/model";
import { createOnbApi, type OnbApi, type OnbTransport } from "../../src/renderer/onboarding/onbApi";
import { StepDone } from "../../src/renderer/onboarding/StepDone";
import { StepRole } from "../../src/renderer/onboarding/StepRole";

// Bước "Bạn làm gì?": điều người dùng chọn phải đúng là điều được ghi, và Tổng kết phải nói đúng điều đã ghi.

const never = () => new Promise<never>(() => undefined);
const api = { presets: never, connectSnapshot: never, probeMic: never } as unknown as OnbApi;
function ctxFor(actions: OnbAction[], init: OnbInit = {}): StepCtx {
  return {
    lang: "vi", t: (k, v) => tr("vi", k, v), state: actions.reduce(reduce, initialState(init)), dispatch: () => undefined, api,
    view: { language: "vi", hotkey: "", display: "primary", notifOn: false, claudeHookInstalled: false, ui: DEFAULT_UI_SETTINGS, modules: {}, hotkeys: { launcher: "", assistant: "", voice: "" } },
    save: () => Promise.resolve(), reload: () => undefined,
  } as StepCtx;
}
const done = (actions: OnbAction[]) => renderToStaticMarkup(createElement(StepDone, { ctx: ctxFor(actions) }));
const NEXT: OnbAction = { type: "next" };

describe("bỏ qua bước nhóm = giữ nguyên cài đặt", () => {
  it("chọn nhóm rồi bấm Bỏ qua: lựa chọn chưa ghi được trả về như cũ, không còn gì chờ ghi", () => {
    const s = replay([NEXT, { type: "togglePreset", id: "coder" }, { type: "skip" }]);
    expect(s.step).toBe(2);
    expect(s.presets).toEqual([]);
    expect(s.agents).toBe(false);
    expect(needsPresetApply(s) || needsAgentsApply(s)).toBe(false);
  });
  it("đã áp Văn phòng, quay lại thêm Học sinh rồi Bỏ qua: chỉ còn Văn phòng", () => {
    const s = replay([NEXT, { type: "togglePreset", id: "office" }, { type: "presetsApplied" }, NEXT, { type: "back" }, { type: "togglePreset", id: "student" }, { type: "skip" }]);
    expect(s.presets).toEqual(["office"]);
    expect(appliedPresets(s)).toEqual(["office"]);
  });
});

describe("đổi ý sau khi đã áp", () => {
  it("bỏ chọn hết nhóm đã áp: vẫn cần ghi lại (hoàn tác), không im lặng giữ nhóm cũ", () => {
    const s = replay([NEXT, { type: "togglePreset", id: "gamer" }, { type: "presetsApplied" }, { type: "togglePreset", id: "gamer" }]);
    expect(needsPresetApply(s)).toBe(true);
  });
  it("nhóm Lập trình đã áp, đổi câu trả lời agent: phải áp lại vì nhóm này kéo theo tab Agent", () => {
    let s = replay([NEXT, { type: "togglePreset", id: "coder" }, { type: "presetsApplied" }, { type: "agentsApplied" }]);
    expect(needsPresetApply(s)).toBe(false);
    s = reduce(s, { type: "setAgents", value: false });
    expect(needsPresetApply(s)).toBe(true);
    const o = replay([NEXT, { type: "togglePreset", id: "office" }, { type: "presetsApplied" }, { type: "setAgents", value: true }]);
    expect(needsPresetApply(o)).toBe(false); // nhóm khác không dính tới agent
  });
});

/** Transport giả giữ cài đặt thật trong bộ nhớ: `onb:applyPreset` tính như main, `settings:set` ghi như main (gộp modules). */
function store(init: Partial<PresetInput> = {}) {
  const s: PresetInput = { modules: { ...Object.fromEntries(KNOWN_MODULES.map((m) => [m, false])), assistant: true, pomodoro: true, notes: true, system: true, inbox: true, agents: false, codex: false, calendar: false, clipboard: true }, tabOrder: [], hiddenTabs: [], pinnedTabs: [], ...init };
  const t: OnbTransport = {
    has: () => true,
    call: async (_n, _name, ids) => {
      const untouched = s.tabOrder.length === 0 && s.hiddenTabs.length === 0;
      const patch = applyPresets(s, ids as string[], { hideOthers: untouched });
      return { ok: (ids as string[]).length > 0, ids, patch, undo: undoPresetPatch(s, patch) };
    },
    raw: async (_ch, p) => {
      const { modules, ...rest } = structuredClone(p) as Partial<PresetInput>;
      Object.assign(s, rest);
      if (modules) s.modules = { ...s.modules, ...modules };
      return {};
    },
  };
  return { s, api: createOnbApi(t) };
}

describe("áp nhóm: ghi đúng điều đã chọn", () => {
  it("Lập trình + 'Không dùng agent': KHÔNG bật module agents/codex và không ghim nút Agent", async () => {
    const { s, api: a } = store();
    await a.applyPreset(["coder"], { agents: false });
    expect(s.modules).toMatchObject({ agents: false, codex: false });
    expect(s.pinnedTabs).not.toContain("agents");
    expect(s.pinnedTabs).toContain("clip");
  });
  it("người dùng vốn đã bật Agent và đã ghim: không bị gỡ bởi lựa chọn nhóm", async () => {
    const { s, api: a } = store({ modules: { agents: true, codex: true }, pinnedTabs: ["agents"] });
    await a.applyPreset(["coder"], { agents: false });
    expect(s.modules).toMatchObject({ agents: true, codex: true });
    expect(s.pinnedTabs).toContain("agents");
  });
  it("chọn nhầm Lập trình rồi đổi sang Học sinh: kết quả y như chọn Học sinh ngay từ đầu", async () => {
    const wrong = store(), direct = store();
    await wrong.api.applyPreset(["coder"], { agents: true });
    await wrong.api.applyPreset(["student"], { agents: true });
    await direct.api.applyPreset(["student"], { agents: true });
    expect(wrong.s).toEqual(direct.s);
  });
  it("bỏ hết nhóm: trở về đúng cài đặt trước khi chọn", async () => {
    const x = store({ tabOrder: ["notes"], hiddenTabs: ["system"] });
    const before = structuredClone(x.s);
    await x.api.applyPreset(["office", "gamer"]);
    expect(x.s).not.toEqual(before);
    await x.api.applyPreset([]);
    expect(x.s).toEqual(before);
  });
  it("hoàn tác không tắt thứ người dùng tự bật ở bước sau (thẻ Lịch)", async () => {
    const x = store();
    await x.api.applyPreset(["office"]);
    await x.api.setSettings({ modules: { calendar: true } });
    await x.api.applyPreset(["gamer"]);
    expect(x.s.modules.calendar).toBe(true);
  });
  it("undoPresetPatch: chỉ nêu khóa mà bản vá đổi; hồ sơ trả về đúng bản cũ", () => {
    const s: PresetInput = { modules: { notes: true }, tabOrder: [], hiddenTabs: ["clip"], features: { profiles: { builtinPatch: { gaming: { enabled: false } } } } };
    expect(undoPresetPatch(s, {})).toEqual({});
    expect(undoPresetPatch(s, { modules: { clipboard: true }, hiddenTabs: [], features: { profiles: { builtinPatch: { gaming: { enabled: true } } } } }))
      .toEqual({ modules: { clipboard: false }, hiddenTabs: ["clip"], features: { profiles: { builtinPatch: { gaming: { enabled: false } } } } });
  });
});

describe("Tổng kết nói đúng điều đã ghi", () => {
  it("Lập trình + 'Không dùng agent': không liệt kê tab Agent", () => {
    const h = done([NEXT, { type: "togglePreset", id: "coder" }, { type: "setAgents", value: false }]);
    expect(h).toContain('<li class="ob-tab">Clipboard</li>');
    expect(h).not.toContain('<li class="ob-tab">Agent</li>');
  });
  it("chọn nhóm rồi bỏ qua: không nói là đã có nhóm đó", () => {
    expect(done([NEXT, { type: "togglePreset", id: "gamer" }, { type: "skip" }])).not.toContain("Chơi game");
  });
});

describe("thứ tự trên trang", () => {
  it("câu hỏi agent và tóm tắt nằm SAU danh sách nhóm (nút 'Chọn tất cả' ở ngay trên thứ nó chọn)", () => {
    const h = renderToStaticMarkup(createElement(StepRole, { ctx: ctxFor([NEXT]) }));
    const list = h.indexOf("Đang tải các bộ cài sẵn");
    expect(list).toBeGreaterThan(-1);
    expect(list).toBeLessThan(h.indexOf('id="ob-aq"'));
    expect(h.indexOf('id="ob-aq"')).toBeLessThan(h.indexOf("Sẽ hiện các tab"));
  });
});
