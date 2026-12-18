import { describe, expect, it } from "vitest";
import {
  decideFirstRun, isAgentsPref, isRealAgentEvent, migrateAgentsPref, parseMarker, prefAfterUserToggle, shouldAutoEnableAgents,
  type FirstRunMarker,
} from "../../src/core/first-run";

const done: FirstRunMarker = { v: 1, state: "done", at: 1, version: "0.1.0" };
const pending: FirstRunMarker = { ...done, state: "pending" };

describe("parseMarker", () => {
  it("nhận dấu hợp lệ, bỏ dấu sai hình dạng", () => {
    expect(parseMarker({ v: 1, state: "done", at: 5, version: "1.2.3" })).toEqual({ v: 1, state: "done", at: 5, version: "1.2.3" });
    expect(parseMarker({ state: "pending" })?.state).toBe("pending");
    for (const bad of [null, undefined, 3, "x", [], {}, { state: "zzz" }, { state: 1 }]) expect(parseMarker(bad)).toBeUndefined();
  });
  it("trường lạ không làm hỏng", () => {
    expect(parseMarker({ state: "done", at: "x", version: 9 })).toEqual({ v: 1, state: "done", at: 0, version: "" });
  });
});

describe("decideFirstRun (theo hồ sơ của bản cài)", () => {
  it("GỐC LỖI: bản cài mới + config.json cũ còn onboarded:true ⇒ vẫn mở hướng dẫn, ghi 'pending', đặt lại cờ", () => {
    const d = decideFirstRun({ marker: undefined, configOnboarded: true, enforce: true });
    expect(d).toMatchObject({ show: true, writeMarker: "pending", resetConfigFlag: true, reason: "fresh-profile" });
  });
  it("bản cài mới + dữ liệu mới ⇒ mở, không cần đặt lại cờ", () => {
    expect(decideFirstRun({ marker: undefined, configOnboarded: false, enforce: true })).toMatchObject({ show: true, writeMarker: "pending", resetConfigFlag: false });
  });
  it("đã hoàn tất (cài đè/cập nhật/mở lại máy) ⇒ KHÔNG hiện lại", () => {
    expect(decideFirstRun({ marker: done, configOnboarded: true, enforce: true })).toMatchObject({ show: false, reason: "done" });
  });
  it("hoàn tất nhưng cấu hình bị xóa (onboarded:false) ⇒ mở lại", () => {
    expect(decideFirstRun({ marker: done, configOnboarded: false, enforce: true }).show).toBe(true);
  });
  it("đang dở (thoát app giữa chừng) ⇒ mở lại, kể cả khi dữ liệu cũ nói đã xong", () => {
    expect(decideFirstRun({ marker: pending, configOnboarded: true, enforce: true })).toMatchObject({ show: true, resetConfigFlag: true, reason: "pending" });
    expect(decideFirstRun({ marker: pending, configOnboarded: true, enforce: true }).writeMarker).toBeUndefined();
  });
  it("chạy từ mã nguồn (không enforce) giữ quy tắc cũ theo config, không đụng dấu", () => {
    expect(decideFirstRun({ marker: undefined, configOnboarded: true, enforce: false })).toEqual({ show: false, resetConfigFlag: false, reason: "legacy" });
    expect(decideFirstRun({ marker: undefined, configOnboarded: false, enforce: false }).show).toBe(true);
  });
});

describe("agentsPref: người dùng cũ giữ nguyên", () => {
  it("cấu hình cũ: agents bật ⇒ on; tắt ⇒ off; khóa vắng ⇒ bật như hành vi cũ", () => {
    const a: Record<string, unknown> = { modules: { agents: true, media: false } };
    migrateAgentsPref(a);
    expect(a.agentsPref).toBe("on"); expect((a.modules as Record<string, boolean>).media).toBe(false);
    const b: Record<string, unknown> = { modules: { agents: false } };
    migrateAgentsPref(b);
    expect(b.agentsPref).toBe("off"); expect((b.modules as Record<string, boolean>).agents).toBe(false);
    const c: Record<string, unknown> = { onboarded: true };
    migrateAgentsPref(c);
    expect(c).toMatchObject({ agentsPref: "on", modules: { agents: true } });
  });
  it("đã có agentsPref hợp lệ thì giữ", () => {
    const a: Record<string, unknown> = { modules: { agents: true }, agentsPref: "auto" };
    migrateAgentsPref(a);
    expect(a.agentsPref).toBe("auto");
    const b: Record<string, unknown> = { modules: { agents: false }, agentsPref: "rác" };
    migrateAgentsPref(b);
    expect(b.agentsPref).toBe("off");
  });
  it("isAgentsPref", () => { expect(isAgentsPref("auto")).toBe(true); expect(isAgentsPref("x")).toBe(false); expect(isAgentsPref(undefined)).toBe(false); });
  it("công tắc của người dùng: bật ⇒ on, tắt ⇒ off, không đổi ⇒ giữ (kể cả auto)", () => {
    expect(prefAfterUserToggle(false, true, "unset")).toBe("on");
    expect(prefAfterUserToggle(true, false, "auto")).toBe("off");
    expect(prefAfterUserToggle(true, true, "auto")).toBe("auto");
    expect(prefAfterUserToggle(false, false, "unset")).toBe("unset");
  });
});

const ev = (over: Record<string, unknown> = {}, agent?: string) => ({ ...(agent ? { agent } : {}), payload: { session_id: "s1", hook_event_name: "SessionStart", ...over } });
describe("tự bật Agent khi có phiên thật", () => {
  const off = { modules: { agents: false }, agentsPref: "unset" };
  it("phiên Claude (mặc định) và Codex thật ⇒ bật", () => {
    expect(shouldAutoEnableAgents(off, ev())).toBe(true);
    expect(shouldAutoEnableAgents(off, ev({}, "claude"))).toBe(true);
    expect(shouldAutoEnableAgents(off, ev({}, "codex"))).toBe(true);
  });
  it("người dùng đã tắt tay (off) ⇒ không bao giờ tự bật lại; đã chọn on/auto cũng không", () => {
    expect(shouldAutoEnableAgents({ ...off, agentsPref: "off" }, ev())).toBe(false);
    expect(shouldAutoEnableAgents({ ...off, agentsPref: "auto" }, ev())).toBe(false);
    expect(shouldAutoEnableAgents({ ...off, agentsPref: "on" }, ev())).toBe(false);
  });
  it("đã bật thì không cần", () => { expect(shouldAutoEnableAgents({ modules: { agents: true }, agentsPref: "unset" }, ev())).toBe(false); });
  it("không phải phiên thật: phiên thử của Agent Island, agent khác, thiếu session/hook", () => {
    expect(isRealAgentEvent(ev({ session_id: "agent-island-test-ab12" }))).toBe(false);
    expect(isRealAgentEvent(ev({}, "gemini"))).toBe(false);
    expect(isRealAgentEvent(ev({ session_id: "" }))).toBe(false);
    expect(isRealAgentEvent(ev({ hook_event_name: "" }))).toBe(false);
    expect(isRealAgentEvent({ payload: null })).toBe(false);
    expect(shouldAutoEnableAgents(off, ev({ session_id: "agent-island-test-1" }))).toBe(false);
  });
  it("thiếu agentsPref (đối tượng cũ) coi như unset", () => { expect(shouldAutoEnableAgents({ modules: {} }, ev())).toBe(true); });
});
