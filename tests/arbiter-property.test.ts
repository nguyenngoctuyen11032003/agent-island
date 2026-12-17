import { describe, expect, it } from "vitest";
import { arbitrate, arbitrateM4, URGENT_FLAG_KEY, type ArbiterResultM4 } from "../src/core/arbiter";
import { classify, isMustSee, MEETING_TOOL_MODULES, TIMER_MODULES } from "../src/core/profile-policy";
import type { Activity } from "../src/core/activity";
import type { ProfileView } from "../src/core/profile-types";
import { deepFreeze, genActivities, genOverrides, genView, NOW, rng, type Rng } from "./profiles/policy-gen";

const SAMPLES = 600;
const isLive = (a: Activity) => a.persistent || a.expiresAt === undefined || a.expiresAt > NOW;
const visibleOf = (r: ArbiterResultM4) => [r.primary, r.secondary, ...r.queue].filter((a): a is Activity => a !== undefined);
const sameAct = (x: Activity, y: Activity) => x.moduleId === y.moduleId && x.key === y.key;

function forAll(seed: number, body: (r: Rng, i: number) => void) {
  const r = rng(seed);
  for (let i = 0; i < SAMPLES; i++) body(r, i);
}

describe("trọng tài M4: thuộc tính (bộ sinh ngẫu nhiên có seed)", () => {
  it("(a) không bao giờ bỏ rơi việc khẩn: mức 4, system-critical, agent-permission luôn thấy được (chip hoặc cờ khẩn)", () => {
    let checked = 0;
    forAll(101, (r) => {
      const acts = genActivities(r);
      const view = genView(r);
      const overrides = r.chance(0.5) ? genOverrides(r) : undefined;
      const res = arbitrate({ activities: acts, now: NOW, dnd: false, manual: r.chance(0.3), profile: view, overrides });
      const vis = visibleOf(res);
      for (const a of acts.filter(isLive)) {
        if (!isMustSee(a)) continue;
        checked++;
        const seen = vis.some((v) => sameAct(v, a));
        const flagged = res.urgentFlag?.keys.includes(a.key) === true && vis.some((v) => v.key === URGENT_FLAG_KEY);
        expect(seen || flagged, `${a.moduleId}/${a.key} p${a.priority} bị bỏ rơi ở ${JSON.stringify(view.policy)}`).toBe(true);
        // agent-permission không bao giờ chỉ là cờ: phải thấy chính nó
        if (classify(a) === "agent-permission") expect(seen).toBe(true);
      }
    });
    expect(checked).toBeGreaterThan(500);
  });

  it("(b) hồ sơ yên lặng không hiện tin thường (trừ công cụ của chính hồ sơ và việc được allow)", () => {
    let checked = 0;
    forAll(202, (r) => {
      const acts = genActivities(r);
      const view = genView(r);
      const overrides = r.chance(0.5) ? genOverrides(r) : undefined;
      const quiet = view.policy.display !== "full" || view.policy.normal !== "show";
      if (!quiet) return;
      const res = arbitrate({ activities: acts, now: NOW, dnd: false, manual: true, profile: view, overrides });
      const allowOf = (a: Activity) => (overrides?.allow ?? []).some((x) => (x.kind === "source" ? a.moduleId : x.kind === "app" ? a.app : a.person) === x.value);
      for (const v of visibleOf(res)) {
        if (v.key === URGENT_FLAG_KEY) continue;
        const a = acts.find((x) => sameAct(x, v))!;
        if (classify(a) !== "normal" || isMustSee(a)) continue;
        checked++;
        const tool = (view.policy.display === "meeting-tools" && MEETING_TOOL_MODULES.has(a.moduleId)) || (view.policy.display === "timer-only" && TIMER_MODULES.has(a.moduleId));
        const tooAllowed = allowOf(a);
        // tin thường chỉ hiện khi là công cụ của display, hoặc được allow (deny thắng nên deny cũng không hiện: kiểm riêng bên dưới)
        expect(tool || tooAllowed, `${a.moduleId}/${a.key} hiện ở ${JSON.stringify(view.policy)}`).toBe(true);
      }
    });
    // ca đối chứng: không ghi đè, mọi tin thường vắng mặt
    forAll(203, (r) => {
      const acts = genActivities(r).filter((a) => classify(a) === "normal" && !isMustSee(a) && !MEETING_TOOL_MODULES.has(a.moduleId) && !TIMER_MODULES.has(a.moduleId));
      const view = genView(r);
      if (view.policy.display === "full" && view.policy.normal === "show") return;
      const res = arbitrate({ activities: acts, now: NOW, dnd: false, manual: true, profile: view });
      expect(visibleOf(res)).toEqual([]);
      checked++;
    });
    expect(checked).toBeGreaterThan(300);
  });

  it("(c) mọi hoạt động bị ẩn đều có mặt trong `hidden` với toInbox đúng chính sách; hiện + ẩn = tất cả còn sống", () => {
    forAll(303, (r) => {
      const acts = genActivities(r);
      const view = genView(r);
      const overrides = r.chance(0.6) ? genOverrides(r) : undefined;
      const dnd = r.chance(0.3);
      const manual = r.chance(0.5);
      const res = arbitrate({ activities: acts, now: NOW, dnd, manual, profile: view, overrides, dndOwners: r.chance(0.3) ? ["pomodoro"] : [] });
      const live = acts.filter(isLive);
      const vis = visibleOf(res).filter((v) => v.key !== URGENT_FLAG_KEY);
      const hiddenKeys = new Set(res.hidden.map((h) => `${h.moduleId}|${h.key}`));
      const visKeys = new Set(vis.map((v) => `${v.moduleId}|${v.key}`));
      for (const a of live) {
        const id = `${a.moduleId}|${a.key}`;
        const flagged = res.urgentFlag?.keys.includes(a.key) === true;
        // mỗi hoạt động còn sống nằm đúng một trong hai danh sách (cờ khẩn: nằm trong hidden và trong urgentFlag)
        expect(visKeys.has(id) !== hiddenKeys.has(id), `${id} phải thuộc đúng một danh sách`).toBe(true);
        if (flagged) expect(hiddenKeys.has(id)).toBe(true);
      }
      expect(vis.length + res.hidden.length).toBe(live.length);
      for (const h of res.hidden) {
        expect(h.shown).toBe(false);
        const byProfile = h.reason === "profile-hidden" || h.reason === "profile-inbox-silent" || h.reason === "profile-inbox" || h.reason === "override-deny";
        expect(h.toInbox, `${h.key}: ${h.reason}`).toBe(byProfile);
        expect(h.text.length).toBeGreaterThan(0);
        expect(h.reason).toBeDefined();
      }
      expect(res.explanations.length).toBe(live.length);
    });
  });

  it("(d) ổn định khi xáo trộn thứ tự đầu vào (cùng primary, secondary, queue, hidden, giải thích)", () => {
    forAll(404, (r) => {
      const acts = genActivities(r);
      const view = genView(r);
      const overrides = r.chance(0.5) ? genOverrides(r) : undefined;
      const base = { now: NOW, dnd: r.chance(0.2), manual: r.chance(0.4), profile: view };
      const a = arbitrate({ ...base, activities: acts, overrides });
      const b = arbitrate({ ...base, activities: r.shuffle(acts), overrides: overrides && { allow: r.shuffle(overrides.allow), deny: r.shuffle(overrides.deny) } });
      expect(b).toEqual(a);
    });
  });

  it("(e) không đột biến đầu vào (đầu vào đóng băng sâu không gây lỗi, nội dung không đổi)", () => {
    forAll(505, (r) => {
      const acts = genActivities(r);
      const view = genView(r);
      const overrides = genOverrides(r);
      const snap = JSON.stringify({ acts, view, overrides });
      deepFreeze(acts); deepFreeze(view); deepFreeze(overrides);
      const res = arbitrateM4({ activities: acts, now: NOW, dnd: r.chance(0.3), manual: r.chance(0.5), profile: view, overrides });
      expect(JSON.stringify({ acts, view, overrides })).toBe(snap);
      // kết quả dùng lại đúng đối tượng đầu vào cho hoạt động thật (không sao chép làm lệch tham chiếu)
      for (const v of visibleOf(res)) if (v.key !== URGENT_FLAG_KEY) expect(acts.includes(v)).toBe(true);
    });
  });

  it("(g) lớp phủ riêng tư/pin yếu không bao giờ nới: hồ sơ + lớp phủ không hiện nhiều hơn hồ sơ chính một mình", () => {
    forAll(606, (r) => {
      const acts = genActivities(r);
      const primary = genView(r);
      const overlayPolicy = genView(r).policy;
      const merged: ProfileView = { ...primary, overlays: ["private-share"], policy: { ...primary.policy, hidePrivate: primary.policy.hidePrivate || overlayPolicy.hidePrivate } };
      const solo = arbitrate({ activities: acts, now: NOW, dnd: false, profile: primary });
      const both = arbitrate({ activities: acts, now: NOW, dnd: false, profile: merged });
      expect(visibleOf(both).map((a) => a.key)).toEqual(visibleOf(solo).map((a) => a.key));
      for (const k of solo.redact) expect(both.redact).toContain(k);
    });
  });
});
