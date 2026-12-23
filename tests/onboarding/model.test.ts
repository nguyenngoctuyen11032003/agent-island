import { describe, expect, it } from "vitest";
import { PRESET_IDS } from "../../src/core/m7-types";
import {
  canBack, canSkip, CLICK_S, DELAY_CHOICES, estimateSeconds, finishPatch, guessLanguage, initialState, isFinished, MINIMAL_PATH, needsPresetApply, nearestDelay, ONB_STEPS, presetKey,
  progress, reduce, replay, SKIP_ALL_PATH, stepId, STEP_COUNT, TARGET_S, triedCount, uiPatchFromFeel, type OnbAction, type OnbState,
} from "../../src/renderer/onboarding/model";

const run = (...a: OnbAction[]) => replay(a);
const NEXT: OnbAction = { type: "next" };

describe("mô hình bước: điều hướng", () => {
  it("có đúng sáu bước (năm bước 16.2 + tổng kết) và bắt đầu ở bước 1", () => {
    expect(ONB_STEPS).toEqual(["welcome", "role", "connect", "feel", "try", "done"]);
    expect(STEP_COUNT).toBe(6);
    const s = initialState();
    expect(s.step).toBe(0);
    expect(stepId(s)).toBe("welcome");
    expect(progress(s)).toEqual({ current: 1, total: 6, ratio: 1 / 6 });
    expect(s.outcome).toBeNull();
  });

  it("tiến, lùi, không vượt biên", () => {
    expect(run(NEXT).step).toBe(1);
    expect(run(NEXT, { type: "back" }).step).toBe(0);
    expect(run({ type: "back" }).step).toBe(0);
    const last = run(NEXT, NEXT, NEXT, NEXT, NEXT);
    expect(stepId(last)).toBe("done");
    expect(reduce(last, NEXT)).toBe(last); // bước cuối kết thúc bằng finish, không phải next
    expect(progress(last)).toEqual({ current: 6, total: 6, ratio: 1 });
  });

  it("bước chào và bước tổng kết không bỏ qua được; bốn bước giữa bỏ qua được", () => {
    const s = initialState();
    expect(canSkip(s)).toBe(false);
    expect(reduce(s, { type: "skip" })).toBe(s);
    for (const n of [1, 2, 3, 4]) expect(canSkip({ ...s, step: n })).toBe(true);
    expect(canSkip({ ...s, step: 5 })).toBe(false);
  });

  it("bỏ qua ghi nhớ bước đã bỏ; Tiếp tục ở lần sau xóa dấu bỏ qua", () => {
    const s1 = run(NEXT, { type: "skip" });
    expect(s1.skipped).toEqual(["role"]);
    expect(s1.step).toBe(2);
    const s2 = reduce(reduce(s1, { type: "back" }), NEXT);
    expect(s2.skipped).toEqual([]);
  });

  it("nhảy lại (goto) chỉ tới bước đã từng tới", () => {
    const s = run(NEXT, NEXT, { type: "back" });
    expect(s.furthest).toBe(2);
    expect(reduce(s, { type: "goto", index: 2 }).step).toBe(2);
    expect(reduce(s, { type: "goto", index: 0 }).step).toBe(0);
    expect(reduce(s, { type: "goto", index: 3 })).toBe(s);
    expect(reduce(s, { type: "goto", index: 99 })).toBe(s);
  });

  it("thoát bất cứ lúc nào: outcome exited, đóng băng mọi hành động sau đó", () => {
    for (let n = 0; n < STEP_COUNT; n++) {
      const at = replay(Array.from({ length: n }, () => NEXT));
      const out = reduce(at, { type: "exit" });
      expect(out.outcome).toBe("exited");
      expect(isFinished(out)).toBe(true);
      expect(reduce(out, NEXT)).toBe(out);
      expect(reduce(out, { type: "togglePreset", id: "coder" })).toBe(out);
      expect(canBack(out)).toBe(false);
      expect(canSkip(out)).toBe(false);
    }
  });

  it("hoàn tất chỉ ở bước cuối; bỏ qua bước cuối cũng là hoàn tất", () => {
    const mid = run(NEXT, NEXT);
    expect(reduce(mid, { type: "finish" })).toBe(mid);
    const atLast = run(NEXT, NEXT, NEXT, NEXT, NEXT);
    const fin = reduce(atLast, { type: "finish" });
    expect(fin.outcome).toBe("completed");
    expect(progress(fin).ratio).toBe(1);
    // Bước "thử trực tiếp" bỏ qua được nhưng không còn là bước cuối: sang tổng kết chứ không hoàn tất.
    const skipped = run(NEXT, NEXT, NEXT, NEXT, { type: "skip" });
    expect(skipped.outcome).toBeNull();
    expect(stepId(skipped)).toBe("done");
    expect(skipped.skipped).toContain("try");
  });

  it("hoàn tất và thoát đều tạo bản vá onboarded:true", () => {
    expect(finishPatch(run({ type: "exit" }))).toEqual({ onboarded: true });
    expect(finishPatch(replay(MINIMAL_PATH))).toEqual({ onboarded: true });
  });
});

describe("mô hình bước: lựa chọn", () => {
  it("ngôn ngữ đổi trạng thái; trùng thì giữ nguyên tham chiếu", () => {
    const s = initialState({ lang: "vi" });
    expect(reduce(s, { type: "setLang", lang: "vi" })).toBe(s);
    expect(reduce(s, { type: "setLang", lang: "en" }).lang).toBe("en");
  });

  it("đoán ngôn ngữ theo hệ thống", () => {
    expect(guessLanguage(["vi-VN", "en-US"])).toBe("vi");
    expect(guessLanguage(["en-GB"])).toBe("en");
    expect(guessLanguage(["fr-FR", "vi"])).toBe("vi");
    expect(guessLanguage(["ja-JP"])).toBe("en");
    expect(guessLanguage([])).toBe("en");
    expect(guessLanguage(undefined)).toBe("en");
    expect(guessLanguage(["VI_vn"])).toBe("vi");
  });

  it("chọn nhiều nhóm, bật/tắt, thứ tự chuẩn, bỏ id lạ", () => {
    let s = initialState();
    s = reduce(s, { type: "togglePreset", id: "gamer" });
    s = reduce(s, { type: "togglePreset", id: "coder" });
    expect(s.presets).toEqual(["coder", "gamer"]);
    s = reduce(s, { type: "togglePreset", id: "gamer" });
    expect(s.presets).toEqual(["coder"]);
    expect(reduce(s, { type: "togglePreset", id: "hacker" as never })).toBe(s);
    for (const id of PRESET_IDS) s = reduce(s, { type: "togglePreset", id });
    expect(s.presets.length).toBeGreaterThan(0);
  });

  it("chọn tất cả / bỏ chọn tất cả (setPresets) theo thứ tự chuẩn, bỏ id lạ, không đổi thì giữ tham chiếu", () => {
    const s = initialState();
    const all = reduce(s, { type: "setPresets", ids: PRESET_IDS });
    expect(all.presets).toEqual([...PRESET_IDS]);
    expect(reduce(all, { type: "setPresets", ids: [...PRESET_IDS].reverse() })).toBe(all);
    expect(reduce(all, { type: "setPresets", ids: [] }).presets).toEqual([]);
    expect(reduce(s, { type: "setPresets", ids: ["gamer", "hacker" as never, "coder"] }).presets).toEqual(["coder", "gamer"]);
    expect(reduce(s, { type: "setPresets", ids: [] })).toBe(s);
    expect(needsPresetApply(all)).toBe(true);
  });

  it("chỉ áp preset khi đã chọn và khác lần đã áp dụng", () => {
    let s = initialState();
    expect(needsPresetApply(s)).toBe(false);
    s = reduce(s, { type: "togglePreset", id: "office" });
    expect(needsPresetApply(s)).toBe(true);
    s = reduce(s, { type: "presetsApplied" });
    expect(needsPresetApply(s)).toBe(false);
    s = reduce(s, { type: "togglePreset", id: "student" });
    expect(needsPresetApply(s)).toBe(true);
    s = reduce(reduce(s, { type: "presetsApplied" }), { type: "togglePreset", id: "student" });
    expect(needsPresetApply(s)).toBe(true); // bỏ chọn một nhóm cũng là thay đổi
    expect(presetKey(["gamer", "coder"])).toBe("coder,gamer");
  });

  it("kết nối từng mục độc lập; trạng thái khởi tạo lấy từ cài đặt", () => {
    const s = initialState({ connect: { notif: "on" } });
    expect(s.connect).toEqual({ autostart: "unset", claude: "unset", codex: "unset", notif: "on", mic: "unset", calendar: "unset", inbox: "unset" });
    const t = reduce(s, { type: "setConnect", id: "codex", value: "skipped" });
    expect(t.connect.codex).toBe("skipped");
    expect(t.connect.notif).toBe("on");
    expect(reduce(t, { type: "setConnect", id: "codex", value: "skipped" })).toBe(t);
  });

  it("độ nhạy: mặc định theo ui, làm tròn về mức gần nhất, âm thanh mặc định tắt", () => {
    const s = initialState();
    expect(s.feel).toEqual({ delayMs: 120, sound: false, scheme: "system" });
    expect(nearestDelay(0)).toBe(60);
    expect(nearestDelay(100)).toBe(120);
    expect(nearestDelay(200)).toBe(250);
    expect(nearestDelay(9999)).toBe(400);
    expect(nearestDelay(Number.NaN)).toBe(120);
    expect(DELAY_CHOICES).toEqual([60, 120, 250, 400]);
    const t = reduce(s, { type: "setFeel", patch: { delayMs: 250, sound: true, scheme: "light" } });
    expect(t.feel).toEqual({ delayMs: 250, sound: true, scheme: "light" });
    expect(reduce(t, { type: "setFeel", patch: { scheme: "nope" as never } }).feel.scheme).toBe("light");
  });

  it("bản vá mảnh ui giữ nguyên bề rộng/cao vùng nóng, chỉ đổi trường được chọn", () => {
    const cur = { hotzone: { widthPx: 320, heightPx: 6, delayMs: 120 } };
    expect(uiPatchFromFeel({ delayMs: 250 }, cur)).toEqual({ hotzone: { widthPx: 320, heightPx: 6, delayMs: 250 } });
    expect(uiPatchFromFeel({ sound: true }, cur)).toEqual({}); // âm thanh lưu ở settings.sound
    expect(uiPatchFromFeel({ scheme: "dark" }, cur)).toEqual({ scheme: "dark" });
    expect(uiPatchFromFeel({}, cur)).toEqual({});
  });

  it("đếm lần thử trực tiếp, mỗi loại một lần", () => {
    let s = initialState();
    s = reduce(s, { type: "tried", kind: "meeting" });
    const again = reduce(s, { type: "tried", kind: "meeting" });
    expect(again).toBe(s);
    s = reduce(reduce(s, { type: "tried", kind: "music" }), { type: "tried", kind: "notification" });
    expect(triedCount(s)).toBe(3);
  });

  it("trạng thái là bất biến (reduce không sửa đối tượng cũ)", () => {
    const s = initialState();
    const frozen = JSON.stringify(s);
    reduce(s, NEXT); reduce(s, { type: "togglePreset", id: "coder" }); reduce(s, { type: "exit" });
    expect(JSON.stringify(s)).toBe(frozen);
  });
});

describe("đường tối thiểu và thời gian dưới 3 phút", () => {
  it("đường tối thiểu: 7 thao tác (1 lựa chọn nhóm + 6 lần Tiếp tục/Hoàn tất) và hoàn tất", () => {
    expect(MINIMAL_PATH).toHaveLength(7);
    const s = replay(MINIMAL_PATH);
    expect(s.outcome).toBe("completed");
    expect(s.presets).toEqual(["coder"]);
    expect(needsPresetApply(s)).toBe(true); // giao diện sẽ gọi applyPreset khi rời bước 2
  });

  it("đường bỏ qua hết: 6 thao tác, vẫn hoàn tất và đánh dấu các bước đã bỏ", () => {
    expect(SKIP_ALL_PATH).toHaveLength(6);
    const s = replay([...SKIP_ALL_PATH]);
    expect(s.outcome).toBe("completed");
    expect(s.skipped).toEqual(["role", "connect", "feel", "try"]);
  });

  it("không có đường nào ngắn hơn 6 thao tác (mỗi bước cần ít nhất một lần bấm)", () => {
    // Duyệt toàn bộ chuỗi hành động điều hướng độ dài ≤ 5: không chuỗi nào hoàn tất.
    const nav: OnbAction[] = [NEXT, { type: "skip" }, { type: "back" }, { type: "finish" }];
    const walk = (s: OnbState, depth: number): boolean => {
      if (s.outcome === "completed") return true;
      if (depth === 0) return false;
      return nav.some((a) => walk(reduce(s, a), depth - 1));
    };
    expect(walk(initialState(), 5)).toBe(false);
    expect(walk(initialState(), 6)).toBe(true);
  });

  it("ước lượng theo mô hình: đường tối thiểu dưới 180 s", () => {
    const min = estimateSeconds(MINIMAL_PATH);
    const skipAll = estimateSeconds(SKIP_ALL_PATH);
    expect(skipAll).toBeLessThan(min);
    expect(min).toBeLessThan(TARGET_S);
  });

  it("đường điển hình (đổi ngôn ngữ, hai nhóm, bật thông báo, cài hai hook, chỉnh ba thứ, thử đủ ba) vẫn dưới 180 s", () => {
    const typical: OnbAction[] = [
      { type: "setLang", lang: "en" }, NEXT,
      { type: "togglePreset", id: "coder" }, { type: "togglePreset", id: "office" }, { type: "presetsApplied" }, NEXT,
      { type: "setConnect", id: "autostart", value: "on" }, { type: "setConnect", id: "notif", value: "on" }, { type: "setConnect", id: "claude", value: "on" }, { type: "setConnect", id: "codex", value: "on" }, { type: "setConnect", id: "mic", value: "on" }, NEXT,
      { type: "setFeel", patch: { delayMs: 250 } }, { type: "setFeel", patch: { sound: true } }, { type: "setFeel", patch: { scheme: "dark" } }, NEXT,
      { type: "tried", kind: "meeting" }, { type: "tried", kind: "notification" }, { type: "tried", kind: "music" }, NEXT, { type: "finish" },
    ];
    const s = replay(typical);
    expect(s.outcome).toBe("completed");
    expect(typical.length).toBe(21);
    const secs = estimateSeconds(typical);
    expect(secs).toBeLessThan(TARGET_S);
    // thao tác chiếm phần nhỏ, thời gian chủ yếu là đọc
    expect(typical.length * CLICK_S).toBeLessThan(secs);
  });
});
