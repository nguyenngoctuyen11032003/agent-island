import { describe, expect, it } from "vitest";
import agents from "../../src/main/settings-fragments/agents";
import { fragmentOf, loadFeatures, mergeFeatures } from "../../src/main/settings-fragments";
import { DEFAULT_AGENTS_SETTINGS } from "../../src/core/agent-types";

const get = (raw: unknown) => fragmentOf({ features: loadFeatures(raw) }, agents);

describe("M6: fragment cài đặt agents", () => {
  it("mặc định đúng hợp đồng: danh sách an toàn TẮT, remote TẮT, agent mới TẮT", () => {
    expect(agents.defaults).toEqual(DEFAULT_AGENTS_SETTINGS);
    const d = get({});
    expect(d.safeList.enabled).toBe(false);
    expect(d.remote.enabled).toBe(false);
    expect(d.adapters.gemini).toBe(false);
  });
  it("giá trị sai bị đưa về mặc định hoặc kẹp", () => {
    const x = get({ agents: { rules: { defaultExpiry: "mãi mãi", defaultScope: "x" }, decisionLog: { keepDays: 99999 }, insight: { contextWarnPct: 5, anomaly: { repeatFail: 1, longRunMin: 9999 } } } });
    expect(x.rules).toEqual(DEFAULT_AGENTS_SETTINGS.rules);
    expect(x.decisionLog.keepDays).toBe(365);
    expect(x.insight.contextWarnPct).toBe(50);
    expect(x.insight.anomaly).toMatchObject({ repeatFail: 2, longRunMin: 240 });
  });
  it("lệnh an toàn được làm sạch; phiên ghim/tên bị lọc và có trần", () => {
    const x = get({ agents: { safeList: { enabled: true, commands: ["Git  Status", "rm -rf /;x", "ls", "ls"] }, sessions: { pinned: ["a-1", "../x", "a-1"], aliases: { "a-1": "  Dự án\u0007 A  ", "../x": "bad", b: "" } } } });
    expect(x.safeList.commands).toEqual(["git status", "ls"]);
    expect(x.sessions.pinned).toEqual(["a-1"]);
    expect(x.sessions.aliases).toEqual({ "a-1": "Dự án A" });
  });
  it("gộp nông theo namespace: gửi cả nhóm sessions không làm mất nhóm khác", () => {
    const base = loadFeatures({ agents: { safeList: { enabled: true, commands: ["ls"] } } });
    const next = mergeFeatures(base, { agents: { sessions: { pinned: ["s1"] } } });
    const x = fragmentOf({ features: next }, agents);
    expect(x.sessions.pinned).toEqual(["s1"]);
    expect(x.safeList.enabled).toBe(true);
  });
});
