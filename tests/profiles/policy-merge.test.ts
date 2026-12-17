import { describe, expect, it } from "vitest";
import { classify, DISPLAY_ORDER, mergePolicy, NEUTRAL_POLICY, NORMAL_ORDER, OVERLAY_POLICY_TABLE, POLICY_TABLE, viewOf } from "../../src/core/profile-policy";
import type { Activity, Priority } from "../../src/core/activity";
import type { Profile, ProfilePolicy, ProfileState } from "../../src/core/profile-types";
import { genPolicy, rng } from "./policy-gen";

const mk = (moduleId: string, key: string, priority: Priority, extra: Partial<Activity> = {}): Activity => ({
  moduleId, key, priority, persistent: true, createdAt: 1, summary: { icon: "x", text: key }, ...extra,
});

describe("mergePolicy", () => {
  it("không có lớp phủ thì giữ nguyên hồ sơ chính (bản sao)", () => {
    const p = POLICY_TABLE.meeting;
    const m = mergePolicy(p, []);
    expect(m).toEqual(p);
    expect(m).not.toBe(p);
  });
  it("lớp phủ chỉ siết: hidePrivate OR, sound yên lặng hơn, display và normal kín hơn", () => {
    const m = mergePolicy(NEUTRAL_POLICY, [{ ...NEUTRAL_POLICY, hidePrivate: true, sound: "minimal", display: "timer-only", normal: "inbox-silent" }, { ...NEUTRAL_POLICY, sound: "off", display: "meeting-tools", normal: "inbox" }]);
    expect(m).toMatchObject({ hidePrivate: true, sound: "off", display: "timer-only", normal: "inbox" });
  });
  it("lớp phủ không nới hồ sơ kín: Ngủ + lớp phủ trung tính vẫn ẩn, im, riêng tư", () => {
    const m = mergePolicy(POLICY_TABLE.sleep, [OVERLAY_POLICY_TABLE["low-battery"], OVERLAY_POLICY_TABLE["private-share"]]);
    expect(m).toMatchObject({ display: "hidden", sound: "off", hidePrivate: true, normal: "inbox-silent", urgent: "alarm-only", aftercare: "morning" });
  });
  it("thứ tự kín dần của display và permission thành chip nếu bên nào đòi", () => {
    expect(DISPLAY_ORDER).toEqual(["full", "meeting-tools", "hud-optional", "timer-only", "edge-reveal", "hidden"]);
    expect(NORMAL_ORDER).toEqual(["show", "inbox-silent", "inbox"]);
    expect(mergePolicy(POLICY_TABLE.normal, [POLICY_TABLE.movie]).permission).toBe("chip");
  });
  it("thuộc tính: kết quả không bao giờ lỏng hơn bất kỳ thành phần nào; không đột biến; luật giao hoán giữa các lớp phủ", () => {
    const r = rng(9);
    for (let i = 0; i < 600; i++) {
      const p = genPolicy(r);
      const ov = Array.from({ length: r.int(4) }, () => genPolicy(r));
      const snap = JSON.stringify([p, ov]);
      const m = mergePolicy(p, ov);
      expect(JSON.stringify([p, ov])).toBe(snap);
      for (const x of [p, ...ov]) {
        expect(DISPLAY_ORDER.indexOf(m.display)).toBeGreaterThanOrEqual(DISPLAY_ORDER.indexOf(x.display));
        expect(NORMAL_ORDER.indexOf(m.normal)).toBeGreaterThanOrEqual(NORMAL_ORDER.indexOf(x.normal));
        if (x.hidePrivate) expect(m.hidePrivate).toBe(true);
        if (x.permission === "chip") expect(m.permission).toBe("chip");
      }
      expect(mergePolicy(p, r.shuffle(ov))).toEqual(m);
    }
  });
});

describe("viewOf", () => {
  const custom: Profile = {
    id: "custom:abcd1234", name: "Của tôi", icon: "star", kind: "primary", builtin: false, enabled: true, rule: { apps: [] },
    policy: { ...NEUTRAL_POLICY, display: "hidden", urgent: "chip" }, enterMs: 0, exitMs: 0,
  };
  const state = (over: Partial<ProfileState> = {}): ProfileState => ({ primary: "normal", overlays: [], since: 0, reasons: [], ...over });
  it("lấy chính sách của hồ sơ chính trong danh sách (đã vá) rồi hợp lớp phủ", () => {
    const v = viewOf(state({ primary: "custom:abcd1234", overlays: ["private-share"] }), [custom]);
    expect(v.primary).toBe("custom:abcd1234");
    expect(v.overlays).toEqual(["private-share"]);
    expect(v.policy).toMatchObject({ display: "hidden", urgent: "chip", hidePrivate: true });
    expect(v.overridden).toBe(false);
  });
  it("hồ sơ thiếu trong danh sách thì rơi về bảng 8.3; override đặt cờ overridden", () => {
    const v = viewOf(state({ primary: "movie", override: { profile: "movie", until: 9, setAt: 1 } }), []);
    expect(v.policy).toEqual(POLICY_TABLE.movie);
    expect(v.overridden).toBe(true);
  });
  it("không đột biến trạng thái và không chia sẻ mảng overlays", () => {
    const s = state({ overlays: ["low-battery"] });
    const v = viewOf(s, []);
    v.overlays.push("private-share");
    expect(s.overlays).toEqual(["low-battery"]);
  });
});

describe("classify", () => {
  it("class tường minh thắng", () => { expect(classify(mk("media", "m", 1, { class: "alarm" }))).toBe("alarm"); });
  it("báo thức", () => {
    expect(classify(mk("alarm", "a", 3))).toBe("alarm");
    expect(classify(mk("timer", "alarm:1", 3))).toBe("alarm");
    expect(classify(mk("timer", "tick", 1))).toBe("normal");
  });
  it("cuộc gọi đến là vip-call, cuộc gọi đang diễn ra thì không", () => {
    expect(classify(mk("calls", "ring:1", 3))).toBe("vip-call");
    expect(classify(mk("calls", "incall", 3))).toBe("normal");
  });
  it("hộp thư breakThrough là vip-message", () => {
    expect(classify(mk("inbox", "i", 2, { breakThrough: true }))).toBe("vip-message");
    expect(classify(mk("inbox", "i", 2))).toBe("normal");
  });
  it("agent mức 4 là agent-permission; module khác mức 4 là system-critical", () => {
    expect(classify(mk("agents", "wait:1", 4))).toBe("agent-permission");
    expect(classify(mk("codex", "wait:1", 4))).toBe("agent-permission");
    expect(classify(mk("agents", "running", 1))).toBe("normal");
    expect(classify(mk("system", "alert", 4))).toBe("system-critical");
  });
  it("pin dưới 5% là system-critical, pin trên thì không", () => {
    expect(classify(mk("system", "battery", 3, { data: { percent: 4 } }))).toBe("system-critical");
    expect(classify(mk("system", "cpu", 3, { data: { percent: 40 } }))).toBe("normal");
    expect(classify(mk("power", "battery-low", 3))).toBe("system-critical");
  });
  it("lịch sắp họp", () => {
    expect(classify(mk("calendar", "rem:1", 3))).toBe("meeting-soon");
    expect(classify(mk("calendar", "agenda", 1))).toBe("normal");
  });
});
