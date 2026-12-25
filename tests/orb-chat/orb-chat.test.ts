import { describe, expect, it } from "vitest";
import {
  CAPTION_MAX, DEFAULT_ORB_CHAT, ORB_CHAT_FADE_MS, ORB_CHAT_FADE_MS_REDUCED, ORB_CHAT_HOTKEY, captionHoldMs, decideOrbChat, parseOrbChatSettings, pickCaption, sameCaption, shouldFollow, withHotkey,
  type CaptionSource, type OrbChatState,
} from "../../src/core/orb-chat";
import { DEFAULT_HOTKEYS, captureAccelerator, isValidAccelerator, sameAccelerator } from "../../src/core/hotkey";
import { createHotkeyRegistry, suggestAccelerators, type GlobalShortcutLike, type HotkeySpec } from "../../src/core/hotkey-registry";
import { HOTKEY_WARNING_TEXT, hotkeyWarning, parseAccel } from "../../src/core/hotkey-reserved";
import orbchat from "../../src/main/settings-fragments/orbchat";
import { FRAGMENTS, loadFeatures, mergeFeatures } from "../../src/main/settings-fragments";

const st = (o: Partial<OrbChatState> = {}): OrbChatState => ({ open: false, closing: false, liveOn: false, voiceReady: true, listen: true, ...o });
const src = (o: Partial<CaptionSource> = {}): CaptionSource => ({ you: "", ai: "", reply: "", assistant: "idle", failed: false, ...o });

describe("phím tắt mặc định", () => {
  it("hợp lệ, không trùng phím nào khác, không bị cảnh báo hệ thống", () => {
    expect(isValidAccelerator(ORB_CHAT_HOTKEY)).toBe(true);
    for (const v of Object.values(DEFAULT_HOTKEYS)) expect(sameAccelerator(v, ORB_CHAT_HOTKEY)).toBe(false);
    expect(hotkeyWarning(ORB_CHAT_HOTKEY)).toBeNull();
    expect(DEFAULT_ORB_CHAT).toEqual({ enabled: true, hotkey: ORB_CHAT_HOTKEY, listen: true, quickEnd: true, rate: 115 });
  });
  it("Ctrl+Alt+Space đã thuộc Launcher nên KHÔNG dùng làm mặc định", () => {
    expect(sameAccelerator(DEFAULT_HOTKEYS.launcherHotkey, "CommandOrControl+Alt+Space")).toBe(true);
    expect(sameAccelerator(ORB_CHAT_HOTKEY, "CommandOrControl+Alt+Space")).toBe(false);
  });
  it("chuẩn hóa tổ hợp: thứ tự/hoa thường không quan trọng, ghi phím ra đúng chuỗi", () => {
    expect(sameAccelerator("Alt+Shift+CommandOrControl+O", "commandorcontrol+alt+shift+o")).toBe(true);
    const r = captureAccelerator({ code: "KeyO", ctrlKey: true, altKey: true, shiftKey: true, metaKey: false });
    expect(r).toEqual({ ok: true, accelerator: "CommandOrControl+Alt+Shift+O" });
    expect(r.ok && sameAccelerator(r.accelerator, ORB_CHAT_HOTKEY)).toBe(true);
  });
  it("gợi ý phím khác bỏ qua phím đã dùng", () => {
    expect(suggestAccelerators([ORB_CHAT_HOTKEY, "CommandOrControl+Alt+K"], 20)).not.toContain("CommandOrControl+Alt+K");
  });
});

describe("decideOrbChat", () => {
  it("chưa mở + có giọng + nghe ngay → mở phiên mới bằng giọng", () => {
    expect(decideOrbChat(st())).toEqual({ kind: "open", mode: "live", replaceLive: false });
  });
  it("giọng chưa sẵn sàng (voiceReady=false) hoặc tắt 'nghe ngay' → ô nhập gọn (không mở mic)", () => {
    expect(decideOrbChat(st({ voiceReady: false }))).toMatchObject({ kind: "open", mode: "text" });
    expect(decideOrbChat(st({ listen: false }))).toMatchObject({ kind: "open", mode: "text" });
  });
  it("chưa biết giọng (null) → thử Live (LiveView tự báo thiếu giọng)", () => {
    expect(decideOrbChat(st({ voiceReady: null }))).toMatchObject({ mode: "live" });
  });
  it("đang mở → nhấn lại là đóng", () => {
    expect(decideOrbChat(st({ open: true }))).toEqual({ kind: "close" });
  });
  it("đang đóng dở → nhấn lại mở phiên mới", () => {
    expect(decideOrbChat(st({ open: true, closing: true }))).toMatchObject({ kind: "open" });
  });
  it("đang Live ở phiên khác (island thường) → mở phiên mới và báo thay thế (phiên cũ vẫn được lưu)", () => {
    expect(decideOrbChat(st({ liveOn: true }))).toEqual({ kind: "open", mode: "live", replaceLive: true });
  });
  it("đang mở thì không coi là 'thay thế Live' (không dừng phiên bóng khi nhấn lại: đó là đóng)", () => {
    expect(decideOrbChat(st({ open: true, closing: true, liveOn: true }))).toMatchObject({ replaceLive: false });
  });
});

describe("phụ đề", () => {
  it("chọn dòng theo trạng thái: nói→AI, nghe→bạn, lỗi→lỗi, rảnh→lời cuối", () => {
    expect(pickCaption(src({ assistant: "speaking", ai: "Xin chào", you: "chào" }))).toEqual({ who: "ai", text: "Xin chào" });
    expect(pickCaption(src({ assistant: "listening", ai: "Xin chào", you: "tôi hỏi" }))).toEqual({ who: "you", text: "tôi hỏi" });
    expect(pickCaption(src({ assistant: "listening", ai: "Xin chào" }))).toBeNull();
    expect(pickCaption(src({ assistant: "thinking", you: "câu hỏi" }))).toEqual({ who: "you", text: "câu hỏi" });
    expect(pickCaption(src({ assistant: "thinking", you: "câu hỏi", reply: "đang trả lời..." }))).toEqual({ who: "ai", text: "đang trả lời..." });
    expect(pickCaption(src({ failed: true, ai: "x" }))).toEqual({ who: "error", text: "" });
    expect(pickCaption(src({ reply: "Câu trả lời cuối" }))).toEqual({ who: "ai", text: "Câu trả lời cuối" });
    expect(pickCaption(src())).toBeNull();
  });
  it("sameCaption so sánh theo nội dung", () => {
    expect(sameCaption(null, null)).toBe(true);
    expect(sameCaption({ who: "ai", text: "a" }, { who: "ai", text: "a" })).toBe(true);
    expect(sameCaption({ who: "ai", text: "a" }, { who: "you", text: "a" })).toBe(false);
    expect(sameCaption({ who: "ai", text: "a" }, null)).toBe(false);
  });
  it("thời gian tự mờ: tỉ lệ độ dài, kẹp 2,6–30 s", () => {
    expect(captionHoldMs("")).toBe(2600);
    expect(captionHoldMs("a".repeat(40))).toBe(2200 + 55 * 40);
    expect(captionHoldMs("a".repeat(5000))).toBe(30_000);
  });
  it("thời lượng mờ vào/ra trong 150–250 ms (giảm chuyển động ngắn hơn)", () => {
    expect(ORB_CHAT_FADE_MS).toBeGreaterThanOrEqual(150);
    expect(ORB_CHAT_FADE_MS).toBeLessThanOrEqual(250);
    expect(ORB_CHAT_FADE_MS_REDUCED).toBeLessThan(ORB_CHAT_FADE_MS);
  });
});

describe("câu trả lời dài trong khung cuộn", () => {
  it("giữ từ câu ĐẦU và giữ xuống dòng; lời bạn thì gộp khoảng trắng", () => {
    const long = `Câu mở đầu.\n\n- mục một\n- mục hai\n\n${"Chi tiết thêm nữa. ".repeat(100)}`;
    const c = pickCaption(src({ assistant: "speaking", ai: long }))!;
    expect(c.text).toBe(long.trim());
    expect(c.text.startsWith("Câu mở đầu.\n\n- mục một\n")).toBe(true);
    expect(pickCaption(src({ assistant: "listening", you: " a \n\n b " }))!.text).toBe("a b");
  });
  it("quá trần thì giữ phần đầu, thêm … ở cuối", () => {
    const c = pickCaption(src({ reply: `Đầu. ${"x".repeat(CAPTION_MAX)}` }))!;
    expect(c.text.startsWith("Đầu.")).toBe(true);
    expect(c.text.endsWith("…")).toBe(true);
    expect(c.text.length).toBe(CAPTION_MAX + 1);
  });
  it("shouldFollow: lượt mới đọc từ đầu; chữ đang chảy bám cuối; người dùng cuộn lên thì để yên", () => {
    const a = "ai\nBạn có hai cuộc họp hôm nay.";
    expect(shouldFollow("", a, false)).toBe("top");
    expect(shouldFollow(a, "ai\nMột câu khác hẳn.", true)).toBe("top");
    expect(shouldFollow("you\nHỏi gì đó", a, true)).toBe("top");
    expect(shouldFollow(a, `${a} Cuộc đầu lúc 9 giờ.`, true)).toBe("bottom");
    expect(shouldFollow(`${a} **Cu`, `${a} Cuộc đầu`, true)).toBe("bottom"); // định dạng đóng lại
    expect(shouldFollow(a, `${a} Cuộc đầu lúc 9 giờ.`, false)).toBe("keep");
    expect(shouldFollow(a, a, true)).toBe("keep");
  });
});

describe("tooltip", () => {
  it("kèm phím tắt nếu đã gán, không thì chỉ nhãn", () => {
    expect(withHotkey("Bóng", ORB_CHAT_HOTKEY)).toBe("Bóng (Ctrl + Alt + Shift + O)");
    expect(withHotkey("Bóng", "")).toBe("Bóng");
  });
});

describe("cài đặt (mảnh orbchat)", () => {
  it("mặc định đầy đủ, nằm trong danh sách mảnh", () => {
    expect(FRAGMENTS.some((f) => f.ns === "orbchat")).toBe(true);
    expect(orbchat.defaults).toEqual(DEFAULT_ORB_CHAT);
    expect(loadFeatures({}).orbchat).toEqual(DEFAULT_ORB_CHAT);
  });
  it("lưu bật/tắt và phím tùy chỉnh; phím sai dạng thì giữ phím đang dùng; '' = đã xóa", () => {
    const f = loadFeatures({});
    const a = mergeFeatures(f, { orbchat: { enabled: false, hotkey: "CommandOrControl+Alt+F10" } });
    expect(a.orbchat).toEqual({ ...DEFAULT_ORB_CHAT, enabled: false, hotkey: "CommandOrControl+Alt+F10" });
    expect(mergeFeatures(a, { orbchat: { hotkey: "bậy bạ ++" } }).orbchat).toMatchObject({ hotkey: "CommandOrControl+Alt+F10" });
    expect(mergeFeatures(a, { orbchat: { hotkey: "A" } }).orbchat).toMatchObject({ hotkey: "CommandOrControl+Alt+F10" }); // phím đơn bị từ chối
    expect(mergeFeatures(a, { orbchat: { hotkey: "" } }).orbchat).toMatchObject({ hotkey: "" });
    expect(mergeFeatures(a, { orbchat: { listen: "x", enabled: 1 } }).orbchat).toMatchObject({ listen: true, enabled: false });
  });
  it("parseOrbChatSettings: dữ liệu lạ → mặc định", () => {
    expect(parseOrbChatSettings(undefined)).toEqual(DEFAULT_ORB_CHAT);
    expect(parseOrbChatSettings(null)).toEqual(DEFAULT_ORB_CHAT);
    expect(parseOrbChatSettings([1])).toEqual(DEFAULT_ORB_CHAT);
    expect(parseOrbChatSettings({ enabled: false, hotkey: "x".repeat(99), listen: false })).toEqual({ ...DEFAULT_ORB_CHAT, enabled: false, listen: false });
  });
});

describe("cảnh báo phím hệ thống / quen thuộc", () => {
  it("system", () => {
    for (const a of ["Super+L", "Super+Space", "Alt+Tab", "Alt+F4", "Alt+Space", "CommandOrControl+Alt+Delete", "CommandOrControl+Shift+Escape", "CommandOrControl+Escape"]) expect(hotkeyWarning(a), a).toBe("system");
  });
  it("common", () => {
    for (const a of ["CommandOrControl+C", "CommandOrControl+V", "CommandOrControl+Z", "CommandOrControl+S", "CommandOrControl+Tab", "Alt+Return", "CommandOrControl+Shift+T"]) expect(hotkeyWarning(a), a).toBe("common");
  });
  it("không cảnh báo: bộ Ctrl+Alt+phím và phím F", () => {
    for (const a of ["CommandOrControl+Alt+K", "CommandOrControl+Alt+Shift+O", "CommandOrControl+Alt+F10", "F9", "CommandOrControl+Alt+Space", ""]) expect(hotkeyWarning(a), a).toBeNull();
    expect(Object.keys(HOTKEY_WARNING_TEXT).sort()).toEqual(["common", "system"]);
  });
  it("parseAccel đọc tên phụ phím khác nhau, từ chối lạ", () => {
    expect(parseAccel("Ctrl+Alt+K")).toEqual({ mods: new Set(["ctrl", "alt"]), key: "k" });
    expect(parseAccel("Cmd+K")?.mods.has("meta")).toBe(true);
    expect(parseAccel("Foo+K")).toBeNull();
    expect(parseAccel("")).toBeNull();
  });
});

describe("đăng ký với bộ điều phối phím", () => {
  function fakeGs(taken: string[] = []) {
    const reg = new Map<string, () => void>();
    const gs: GlobalShortcutLike = { register(a, cb) { if (taken.includes(a)) return false; reg.set(a, cb); return true; }, unregister(a) { reg.delete(a); }, isRegistered: (a) => reg.has(a) };
    return { gs, press: (a: string) => reg.get(a)?.() };
  }
  const spec = (acc: string, run: () => void, over: Partial<HotkeySpec> = {}): HotkeySpec => ({ id: "orbChatHotkey", accelerator: acc, enabled: true, run, ...over });
  it("nhấn phím gọi đúng một lần; đổi phím chỉ đăng ký lại phím đó", () => {
    const f = fakeGs(); let n = 0; let t = 0;
    const r = createHotkeyRegistry({ gs: f.gs, now: () => t });
    r.sync([spec(ORB_CHAT_HOTKEY, () => { n++; })]);
    f.press(ORB_CHAT_HOTKEY); expect(n).toBe(1);
    t += 1000; r.sync([spec("CommandOrControl+Alt+F10", () => { n += 10; })]);
    expect(f.press(ORB_CHAT_HOTKEY)).toBeUndefined();
    t += 1000; f.press("CommandOrControl+Alt+F10"); expect(n).toBe(11);
  });
  it("trùng với phím khác → duplicate (phím đứng trước giữ); bị ứng dụng khác chiếm → conflict", () => {
    const f = fakeGs([ORB_CHAT_HOTKEY]);
    const r = createHotkeyRegistry({ gs: f.gs, now: () => 0 });
    r.sync([spec(ORB_CHAT_HOTKEY, () => {})]);
    expect(r.status()[0]).toMatchObject({ state: "conflict", reason: "taken" });
    const g = fakeGs();
    const r2 = createHotkeyRegistry({ gs: g.gs, now: () => 0 });
    r2.sync([{ id: "launcherHotkey", accelerator: "Shift+Alt+CommandOrControl+O", enabled: true, run: () => {} }, spec(ORB_CHAT_HOTKEY, () => {})]);
    expect(r2.status().map((s) => s.state)).toEqual(["registered", "duplicate"]);
  });
  it("tắt (công tắc) hoặc xóa phím → không đăng ký; trigger() chỉ chạy khi đã đăng ký", () => {
    const f = fakeGs(); let n = 0;
    const r = createHotkeyRegistry({ gs: f.gs, now: () => 0 });
    r.sync([spec(ORB_CHAT_HOTKEY, () => { n++; }, { enabled: false, offReason: "feature-orbchat" })]);
    expect(r.status()[0]).toMatchObject({ state: "disabled", reason: "feature-orbchat" });
    expect(r.trigger("orbChatHotkey")).toBe(false);
    r.sync([spec("", () => { n++; })]);
    expect(r.status()[0]!.state).toBe("empty");
    r.sync([spec(ORB_CHAT_HOTKEY, () => { n++; })]);
    expect(r.trigger("orbChatHotkey")).toBe(true);
    expect(n).toBe(1);
  });
});
