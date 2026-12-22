import { describe, expect, it } from "vitest";
import { DEFAULT_AGENTS_SETTINGS } from "../../src/core/agent-types";
import agentsFragment from "../../src/main/settings-fragments/agents";
import { readPrefs } from "../../src/renderer/agents/session-model";
import { createAgentxService } from "../../src/main/agentx/service";
import { DEFAULT_HOTKEYS, isValidAccelerator, sameAccelerator } from "../../src/core/hotkey";

const D = DEFAULT_AGENTS_SETTINGS;
const validate = (raw: unknown) => agentsFragment.validate(raw, structuredClone(D));

describe("G2-2 lưu cách sắp xếp trong cài đặt (có migration/validate)", () => {
  it("mặc định: theo trạng thái; phím 'phiên cần tôi kế tiếp' có mặc định hợp lệ, không trùng phím mặc định khác", () => {
    expect(D.sessions.sortMode).toBe("status");
    expect(isValidAccelerator(D.sessions.nextNeedsHotkey)).toBe(true);
    for (const v of Object.values(DEFAULT_HOTKEYS)) expect(sameAccelerator(v, D.sessions.nextNeedsHotkey)).toBe(false);
  });
  it("cài đặt cũ (không có sortMode/nextNeedsHotkey) vẫn nạp được, giữ nguyên mọi giá trị khác", () => {
    const old = { sessions: { pinned: ["a"], aliases: { a: "Tên" }, groupByProject: false, hideOlderHours: 6, onlyNeedsMe: true } };
    const r = validate(old);
    expect(r.sessions).toMatchObject({ pinned: ["a"], aliases: { a: "Tên" }, groupByProject: false, hideOlderHours: 6, onlyNeedsMe: true, sortMode: "status" });
    expect(r.sessions.nextNeedsHotkey).toBe(D.sessions.nextNeedsHotkey);
  });
  it("giá trị rác của sortMode/phím → quay về mặc định, không ném lỗi", () => {
    for (const bad of ["abc", 3, null, {}, ["project"]]) expect(validate({ sessions: { sortMode: bad } }).sessions.sortMode).toBe("status");
    for (const bad of ["Ctrl+", 5, "X", "CommandOrControl+Alt+Foo"]) expect(validate({ sessions: { nextNeedsHotkey: bad } }).sessions.nextNeedsHotkey).toBe(D.sessions.nextNeedsHotkey);
  });
  it("giữ lựa chọn hợp lệ; cho phép tắt phím bằng chuỗi rỗng", () => {
    expect(validate({ sessions: { sortMode: "project" } }).sessions.sortMode).toBe("project");
    expect(validate({ sessions: { sortMode: "recent" } }).sessions.sortMode).toBe("recent");
    expect(validate({ sessions: { nextNeedsHotkey: "" } }).sessions.nextNeedsHotkey).toBe("");
    expect(validate({ sessions: { nextNeedsHotkey: "CommandOrControl+Alt+Shift+N" } }).sessions.nextNeedsHotkey).toBe("CommandOrControl+Alt+Shift+N");
  });
  it("readPrefs (renderer) đọc sortMode, rác → mặc định", () => {
    expect(readPrefs({ agents: { sessions: { sortMode: "project" } } }).sortMode).toBe("project");
    expect(readPrefs({ agents: { sessions: { sortMode: "zzz" } } }).sortMode).toBe("status");
    expect(readPrefs(undefined).sortMode).toBe("status");
  });
  it("service.setView ghi sortMode hợp lệ, từ chối giá trị lạ", () => {
    const writes: unknown[] = [];
    let st = structuredClone(D);
    const svc = createAgentxService({ settings: () => st, sessions: () => [], contextOf: () => undefined, usage: () => [], notify: () => {}, setSettings: (p) => { writes.push(p.sessions); st = { ...st, sessions: p.sessions }; }, now: () => 0, pendingPermissions: () => 0 });
    expect(svc.setView({ sortMode: "project" })).toBe(true);
    expect(st.sessions.sortMode).toBe("project");
    expect(svc.setView({ sortMode: "bogus" as never })).toBe(false);
    expect(st.sessions.sortMode).toBe("project");
  });
});
