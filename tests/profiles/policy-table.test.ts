import { describe, expect, it } from "vitest";
import { arbitrate, explain, explanationI18n, URGENT_FLAG_KEY, type ArbiterResultM4 } from "../../src/core/arbiter";
import { OVERLAY_POLICY_TABLE, POLICY_TABLE, viewOf } from "../../src/core/profile-policy";
import type { Activity, Priority } from "../../src/core/activity";
import type { ActivityClass, BuiltinPrimaryId, HideReason, ProfileState, ProfileView } from "../../src/core/profile-types";

const NOW = 50_000;
const mk = (moduleId: string, key: string, priority: Priority, extra: Partial<Activity> = {}): Activity => ({
  moduleId, key, priority, persistent: true, createdAt: NOW - 1000, summary: { icon: "x", text: key }, ...extra,
});
const view = (id: BuiltinPrimaryId): ProfileView => ({ primary: id, overlays: [], policy: POLICY_TABLE[id], overridden: false });

/** Hình dạng kỳ vọng cho một hoạt động. */
type Shape = "full" | "redact" | "brief" | "chip" | "flag" | { hidden: HideReason };
const SAMPLE: Record<ActivityClass, Activity> = {
  "vip-call": mk("calls", "c", 3, { class: "vip-call" }),
  "vip-message": mk("inbox", "m", 3, { class: "vip-message" }),
  alarm: mk("alarm", "al", 3, { class: "alarm" }),
  "system-critical": mk("system", "sc", 3, { class: "system-critical" }),
  "agent-permission": mk("agents", "perm", 4, { class: "agent-permission" }),
  "meeting-soon": mk("calendar", "ms", 3, { class: "meeting-soon" }),
  normal: mk("media", "n", 2, { class: "normal" }),
};

// Bảng 8.3 × lớp hoạt động. "generic" = vip-call, vip-message, meeting-soon.
const EXPECT: Record<BuiltinPrimaryId, { generic: Shape; alarm: Shape; critical: Shape; perm: Shape; normal: Shape }> = {
  normal: { generic: "full", alarm: "full", critical: "full", perm: "full", normal: "full" },
  meeting: { generic: "redact", alarm: "redact", critical: "redact", perm: "redact", normal: { hidden: "profile-inbox-silent" } },
  focus: { generic: "brief", alarm: "brief", critical: "brief", perm: "full", normal: { hidden: "profile-inbox-silent" } },
  presenting: { generic: "flag", alarm: "flag", critical: "flag", perm: "redact", normal: { hidden: "profile-inbox-silent" } },
  movie: { generic: "chip", alarm: "chip", critical: "chip", perm: "chip", normal: { hidden: "profile-inbox-silent" } },
  game: { generic: "chip", alarm: "chip", critical: "chip", perm: "chip", normal: { hidden: "profile-inbox-silent" } },
  // Ngủ: chỉ báo thức; việc khẩn không được bỏ rơi (critical) hạ xuống chip; cuộc gọi VIP vào hộp thư
  sleep: { generic: { hidden: "profile-hidden" }, alarm: "redact", critical: "chip", perm: "redact", normal: { hidden: "profile-inbox-silent" } },
  away: { generic: "full", alarm: "full", critical: "full", perm: "full", normal: { hidden: "profile-inbox" } },
};
const GROUP: Record<ActivityClass, keyof (typeof EXPECT)["normal"]> = {
  "vip-call": "generic", "vip-message": "generic", "meeting-soon": "generic", alarm: "alarm", "system-critical": "critical", "agent-permission": "perm", normal: "normal",
};

function check(res: ArbiterResultM4, a: Activity, shape: Shape) {
  const shown = [res.primary, res.secondary, ...res.queue].some((x) => x?.key === a.key);
  const e = explain(res, a.key)!;
  if (typeof shape === "object") {
    expect(shown).toBe(false);
    expect(e.shown).toBe(false);
    expect(e.reason).toBe(shape.hidden);
    expect(e.toInbox).toBe(true);
    expect(res.hidden.map((h) => h.key)).toContain(a.key);
    return;
  }
  if (shape === "flag") {
    expect(shown).toBe(false);
    expect(res.urgentFlag?.keys).toContain(a.key);
    expect(res.primary?.key === URGENT_FLAG_KEY || res.secondary?.key === URGENT_FLAG_KEY || res.queue.some((x) => x.key === URGENT_FLAG_KEY)).toBe(true);
    expect(e.toInbox).toBe(true);
    return;
  }
  expect(shown).toBe(true);
  expect(e.shown).toBe(true);
  expect(e.asChip).toBe(shape === "chip");
  expect(res.chips.includes(a.key)).toBe(shape === "chip");
  expect(res.redact.includes(a.key)).toBe(shape === "redact");
  expect(res.brief.includes(a.key)).toBe(shape === "brief");
}

describe("bảng chính sách 8.3: từng hồ sơ × từng lớp hoạt động", () => {
  for (const id of Object.keys(EXPECT) as BuiltinPrimaryId[]) {
    for (const cls of Object.keys(SAMPLE) as ActivityClass[]) {
      it(`${id} × ${cls}`, () => {
        const a = SAMPLE[cls];
        const res = arbitrate({ activities: [a], now: NOW, dnd: false, profile: view(id) });
        check(res, a, EXPECT[id][GROUP[cls]]);
      });
    }
  }

  it("Ngủ: chỉ báo thức, trừ khi người dùng allow người/ứng dụng/nguồn", () => {
    const call = mk("calls", "c", 3, { class: "vip-call", person: "mẹ" });
    const res = arbitrate({ activities: [call], now: NOW, dnd: false, profile: view("sleep"), overrides: { allow: [{ kind: "person", value: "mẹ" }], deny: [] } });
    expect(res.primary?.key).toBe("c");
    expect(res.redact).toContain("c");
  });
  it("Họp: công cụ họp (calls) hiện dù tin thường vào hộp thư im lặng; Tập trung: chỉ timer", () => {
    const tool = mk("calls", "incall", 3); // cuộc gọi đang diễn ra (lớp normal)
    const other = mk("media", "m", 1);
    const r1 = arbitrate({ activities: [tool, other], now: NOW, dnd: false, profile: view("meeting") });
    expect(r1.primary?.key).toBe("incall");
    expect(r1.hidden.map((h) => h.key)).toEqual(["m"]);
    const timer = mk("pomodoro", "focus", 3);
    const r2 = arbitrate({ activities: [timer, tool, other], now: NOW, dnd: false, profile: view("focus") });
    expect(r2.primary?.key).toBe("focus");
    expect(r2.hidden.map((h) => h.key).sort()).toEqual(["incall", "m"]);
  });
});

describe("agent xin quyền trong hồ sơ yên lặng", () => {
  const perm = mk("agents", "wait:s1", 4); // không có class: suy ra agent-permission
  it("tự bung và giữ ở Họp, Tập trung, Trình chiếu, Ngủ; hiện đủ, không bị ẩn", () => {
    for (const id of ["meeting", "focus", "presenting", "sleep", "away"] as const) {
      const r = arbitrate({ activities: [perm], now: NOW, dnd: false, profile: view(id) });
      expect(r.primary?.key).toBe("wait:s1");
      expect(r.mode).toBe("notice");
      expect(r.chips).toEqual([]);
    }
  });
  it("chip nhỏ, không tự bung ở Xem phim và Chơi game (không bị ẩn hẳn)", () => {
    for (const id of ["movie", "game"] as const) {
      const r = arbitrate({ activities: [perm], now: NOW, dnd: false, profile: view(id) });
      expect(r.primary?.key).toBe("wait:s1");
      expect(r.mode).toBe("compact");
      expect(r.chips).toEqual(["wait:s1"]);
      expect(explain(r, "wait:s1")?.asChip).toBe(true);
    }
  });
  it("lớp phủ yêu cầu chip thì permission thành chip (hợp chính sách)", () => {
    const state: ProfileState = { primary: "meeting", overlays: ["low-battery"], since: 0, reasons: [] };
    const v = viewOf(state, []);
    expect(v.policy.permission).toBe("auto-expand");
    const withChip = { ...v, policy: { ...v.policy, permission: "chip" as const } };
    expect(arbitrate({ activities: [perm], now: NOW, dnd: false, profile: withChip }).chips).toEqual(["wait:s1"]);
    expect(OVERLAY_POLICY_TABLE["low-battery"].display).toBe("full");
  });
});

describe("ghi đè theo người/ứng dụng/nguồn", () => {
  const msg = mk("notifications", "n1", 2, { person: "an", app: "zalo" });
  const quiet = view("normal");
  it("deny đưa xuống hộp thư, kể cả ở hồ sơ bình thường", () => {
    const r = arbitrate({ activities: [msg], now: NOW, dnd: false, profile: quiet, overrides: { allow: [], deny: [{ kind: "app", value: "ZALO" }] } });
    expect(r.primary).toBeUndefined();
    expect(r.hidden).toHaveLength(1);
    expect(r.hidden[0]).toMatchObject({ reason: "override-deny", toInbox: true, shown: false });
  });
  it("deny thắng allow", () => {
    const r = arbitrate({ activities: [msg], now: NOW, dnd: false, profile: view("movie"), overrides: { allow: [{ kind: "person", value: "an" }], deny: [{ kind: "source", value: "notifications" }] } });
    expect(r.primary).toBeUndefined();
    expect(r.hidden[0]?.reason).toBe("override-deny");
  });
  it("allow cho tin thường qua hồ sơ yên lặng", () => {
    const r = arbitrate({ activities: [msg], now: NOW, dnd: false, profile: view("movie"), overrides: { allow: [{ kind: "person", value: "an" }], deny: [] } });
    expect(r.primary?.key).toBe("n1");
  });
  it("allow KHÔNG nới agent-permission đã chip; deny không chôn việc khẩn", () => {
    const perm = mk("agents", "p", 4, { app: "claude", person: "an" });
    const r = arbitrate({ activities: [perm], now: NOW, dnd: false, profile: view("movie"), overrides: { allow: [{ kind: "app", value: "claude" }], deny: [{ kind: "person", value: "an" }] } });
    expect(r.primary?.key).toBe("p");
    expect(r.chips).toEqual(["p"]);
  });
  it("chỉ có overrides (không hồ sơ) vẫn trả kết quả M4 với hồ sơ bình thường", () => {
    const r = arbitrate({ activities: [msg], now: NOW, dnd: false, overrides: { allow: [], deny: [] } });
    expect(r.primary?.key).toBe("n1");
    expect(r.hidden).toEqual([]);
    expect(r.explanations).toHaveLength(1);
  });
});

describe("DND vẫn như cũ khi có hồ sơ; giải thích", () => {
  it("DND ẩn tin thường (reason dnd, không vào hộp thư), giữ mức 4, breakThrough và dndOwners", () => {
    const acts = [mk("media", "m", 1), mk("agents", "d", 2), mk("agents", "p", 4), mk("inbox", "vip", 1, { breakThrough: true }), mk("pomodoro", "f", 3)];
    const r = arbitrate({ activities: acts, now: NOW, dnd: true, dndOwners: ["pomodoro"], profile: view("normal") });
    expect([r.primary?.key, r.secondary?.key, ...r.queue.map((a) => a.key)].sort()).toEqual(["f", "p", "vip"]);
    expect(r.hidden.map((h) => [h.key, h.reason, h.toInbox]).sort()).toEqual([["d", "dnd", false], ["m", "dnd", false]]);
  });
  it("explain trả khóa i18n kèm tham số và câu mặc định", () => {
    const r = arbitrate({ activities: [mk("media", "m", 1)], now: NOW, dnd: false, profile: view("movie") });
    const e = explain(r, "m")!;
    expect(e.profile).toBe("movie");
    expect(e.text).toBe("Bị ẩn vì hồ sơ Xem phim, vào hộp thư im lặng");
    expect(explanationI18n(e)).toEqual({ key: "arbiter.explain.profile-inbox-silent", params: { profile: "movie", inbox: true } });
    expect(explain(r, "không có")).toBeUndefined();
    expect(explain(r, "m", "khác")).toBeUndefined();
  });
  it("hoạt động hết hạn không có trong giải thích; mức 0 chỉ vào hidden với low-priority", () => {
    const r = arbitrate({ activities: [mk("a", "x", 2, { persistent: false, expiresAt: NOW - 1 }), mk("system", "cpu", 0)], now: NOW, dnd: false, profile: view("normal") });
    expect(r.explanations.map((e) => e.key)).toEqual(["cpu"]);
    expect(r.hidden[0]).toMatchObject({ reason: "low-priority", toInbox: false });
  });
});
