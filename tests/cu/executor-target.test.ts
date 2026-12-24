import { describe, expect, it, vi } from "vitest";
import type { CuAction, DisplayGeom } from "../../src/core/cu";
import { createExecutor, type ExecutorDeps } from "../../src/main/cu/executor";
import type { HelperClient, HelperReply } from "../../src/main/cu/helper";

const D1: DisplayGeom = { id: 1, x: 0, y: 0, width: 1000, height: 800, scaleFactor: 1, primary: true };
function mk(replies: Record<string, HelperReply | ((args: ReadonlyArray<string | number>) => HelperReply)> = {}, onPoint?: (x: number, y: number) => void) {
  const calls: string[] = []; const moved: Array<[number, number]> = [];
  const helper: HelperClient = { alive: true, call: vi.fn(async (cmd, args = []) => { calls.push(cmd); const r = replies[cmd]; return typeof r === "function" ? r(args) : r ?? { ok: true }; }), close: () => undefined, onExit: () => undefined };
  let t = 0;
  const deps: ExecutorDeps = { helper, displays: () => [D1], capture: async () => ({ hash: 1, encode: () => ({ data: "I", mimeType: "image/jpeg" as const }) }), captureRegion: async () => ({ data: "Z", mimeType: "image/jpeg" as const, width: 1, height: 1 }), findApp: () => null, openShortcut: async () => "", spawnBuiltin: () => undefined, sleep: async (ms) => { t += ms; }, now: () => t, alive: () => true, beforePoint: (x, y) => { moved.push([x, y]); onPoint?.(x, y); } };
  return { ex: createExecutor(deps), calls, moved, replies };
}
const click = (x: number | null, y: number | null): CuAction => ({ type: "click", x, y, button: "left", count: 1, mods: [] });
const AT = { ok: true, title: "Zalo", exe: "zalo.exe", hwnd: 5, up: 0, hung: 0, own: 0, t: "button", n: "Gửi", pw: false };

describe("targetInfo: điều khiển nằm dưới điểm sắp nhấp", () => {
  it("trả tên nút, ứng dụng; lớp phủ được dời khỏi điểm đó TRƯỚC khi hỏi", async () => {
    const m = mk({ at: AT }); expect(await m.ex.targetInfo!(click(100, 100))).toEqual({ name: "Gửi", role: "button", exe: "zalo.exe", windowTitle: "Zalo", hwnd: 5 }); expect(m.moved.length).toBe(1);
  });
  it("chỉ đọc cho nhấp/nhấn chuột/ui_invoke; việc khác không tốn lượt helper", async () => { const m = mk({ at: AT }); expect(await m.ex.targetInfo!({ type: "move", x: 1, y: 1 })).toBeNull(); expect(await m.ex.targetInfo!({ type: "mouse_button", down: false, x: 1, y: 1 })).toBeNull(); expect(m.calls).toEqual([]); });
  it("kéo và vẽ: hỏi nơi bắt đầu; bản vẽ nhiều nét trong cùng khung vẽ chỉ hỏi MỘT lần, nét rơi vào nút thì lộ ra", async () => {
    expect((await mk({ at: AT }).ex.targetInfo!({ type: "drag", fromX: 5, fromY: 5, toX: 6, toY: 5, mods: [] }))?.name).toBe("Gửi");
    await expect(mk({ at: AT }).ex.targetInfo!({ type: "drag", fromX: 5, fromY: 5, toX: 5000, toY: 5, mods: [] })).rejects.toMatchObject({ code: "invalid" });
    const line = (x: number, y: number) => ({ kind: "path" as const, points: [{ x, y }, { x: x + 5, y }], smooth: false, closed: false });
    const at = (a: ReadonlyArray<string | number>): HelperReply => (Number(a[0]) < 500 ? { ...AT, t: "image", n: "Khung vẽ", rc: [0, 0, 500, 500] } : AT);
    const m = mk({ at }); expect((await m.ex.targetInfo!({ type: "draw", strokes: [line(10, 10), line(100, 200), line(400, 400)] }))?.name).toBe("Khung vẽ"); expect(m.calls).toEqual(["at"]); expect(m.moved.length).toBe(1);
    expect((await mk({ at }).ex.targetInfo!({ type: "draw", strokes: [line(10, 10), line(700, 10)] }))?.name).toBe("Gửi");
  });
  it("kéo: nêu nơi thả khi nơi đó thuộc ứng dụng khác; cùng ứng dụng thì không; exeAt cho biết ứng dụng dưới một điểm, không ném lỗi", async () => {
    const at = (a: ReadonlyArray<string | number>): HelperReply => (Number(a[0]) < 500 ? { ...AT, exe: "Explorer.EXE", title: "Tài liệu", t: "listitem", n: "a.docx" } : { ...AT, title: "Thắng" });
    const drag = (toX: number): CuAction => ({ type: "drag", fromX: 5, fromY: 5, toX, toY: 5, mods: [] });
    expect((await mk({ at }).ex.targetInfo!(drag(700)))?.drop).toEqual({ exe: "zalo.exe", windowTitle: "Thắng" }); expect((await mk({ at }).ex.targetInfo!(drag(400)))?.drop).toBeUndefined();
    expect(await mk({ at }).ex.exeAt!(700, 5)).toBe("zalo.exe"); expect(await mk({ at: { ok: false, why: "x" } }).ex.exeAt!(1, 1)).toBeNull(); expect(await mk({ at }).ex.exeAt!(5000, 1)).toBeNull();
  });
  it("mọi lần hỏi \"có gì ở đó\" đều dọn điểm ấy TRƯỚC (nét vẽ, nơi thả, exeAt): không thì island đang hứng chuột che mất ứng dụng thật", async () => {
    const order: string[] = [];
    const m = mk({ at: (a) => { order.push(`at:${a[0]},${a[1]}`); return { ...AT, t: "image", n: "Khung vẽ", rc: [0, 0, 500, 500] }; } }, (x, y) => { order.push(`clear:${x},${y}`); });
    const cleared = (): boolean => order.every((e, i) => !e.startsWith("at:") || order.slice(0, i).includes(`clear:${e.slice(3)}`));
    const line = (x: number, y: number) => ({ kind: "path" as const, points: [{ x, y }, { x: x + 5, y }], smooth: false, closed: false });
    await m.ex.targetInfo!({ type: "draw", strokes: [line(10, 10), line(700, 300)] }); expect(order.filter((e) => e.startsWith("at:"))).toHaveLength(2); expect(cleared()).toBe(true);
    order.length = 0; await m.ex.targetInfo!({ type: "drag", fromX: 5, fromY: 5, toX: 600, toY: 5, mods: [] }); expect(order.filter((e) => e.startsWith("at:"))).toHaveLength(2); expect(cleared()).toBe(true);
    order.length = 0; await m.ex.exeAt!(300, 200); expect(order).toEqual(["clear:300,200", "at:300,200"]);
    order.length = 0; await m.ex.exeAt!(null, null); expect(order).toEqual(["clear:-100000,-100000", "at:-100000,-100000"]);
  });
  it("helper không trả lời được: null (giữ mức hỏi như cũ), không ném lỗi", async () => { expect(await mk({ at: { ok: false, why: "x" } }).ex.targetInfo!(click(1, 1))).toBeNull(); });
  it("toạ độ ngoài màn hình: ném lỗi invalid trước khi ai phải duyệt", async () => { await expect(mk({ at: AT }).ex.targetInfo!(click(5000, 1))).rejects.toMatchObject({ code: "invalid" }); });
  it("cửa sổ chạy quyền quản trị: Windows bỏ mọi cú nhấp → nói rõ, không giả vờ đã nhấp", async () => { await expect(mk({ at: { ...AT, up: 1, title: "Regedit" } }).ex.targetInfo!(click(1, 1))).rejects.toMatchObject({ code: "blocked", message: expect.stringMatching(/administrator/) }); });
  it("điểm vẫn bị chính Agent Island che: đợi một nhịp rồi thử lại; vẫn che thì từ chối (trợ lý không được bấm vào giao diện của app)", async () => {
    let n = 0; const m = mk({ at: () => ({ ...AT, own: n++ === 0 ? 1 : 0 }) }); expect((await m.ex.targetInfo!(click(1, 1)))?.name).toBe("Gửi"); expect(n).toBe(2);
    await expect(mk({ at: { ...AT, own: 1 } }).ex.targetInfo!(click(1, 1))).rejects.toMatchObject({ code: "blocked", message: expect.stringMatching(/Agent Island/) });
  });
  it("ui_invoke: tên THẬT của phần tử khớp (tên model đưa chỉ là một phần của tên), và không tìm lại khi thực thi", async () => {
    const m = mk({ windows: { ok: true, fg: 5, wins: [{ h: 5, t: "Zalo", e: "zalo.exe", m: 0, z: 0, l: 0, tp: 0, r: 9, b: 9 }] }, uifind: { ok: true, count: 1, els: [{ t: "button", n: "Gửi tin nhắn", id: "", l: 1, tp: 1, r: 9, b: 9, en: 1, pw: 0 }] }, uiact: { ok: true, how: "invoke" } });
    const a: CuAction = { type: "ui_invoke", target: { name: "tin nh", role: null, windowId: null } as never };
    expect(await m.ex.targetInfo!(a)).toEqual({ name: "Gửi tin nhắn", role: "button", exe: "zalo.exe", windowTitle: "Zalo", hwnd: 5 }); await m.ex.execute(a); expect(m.calls.filter((c) => c === "uifind")).toHaveLength(1); expect(m.calls).toContain("uiact");
  });
});

describe("gõ/nhấn phím vào cửa sổ quyền quản trị", () => {
  it("báo ngay, không gửi phím", async () => { const m = mk({ fg: { ok: true, title: "Regedit", exe: "regedit.exe", up: 1 } }); await expect(m.ex.execute({ type: "type_text", text: "a" })).rejects.toMatchObject({ code: "blocked", message: expect.stringMatching(/administrator/) }); expect(m.calls).not.toContain("text"); });
  it("cửa sổ treo được nêu trong kết quả", async () => { const m = mk({ fg: { ok: true, title: "App", exe: "app.exe", hung: 1 } }); expect((await m.ex.execute(click(1, 1))).text).toMatch(/not responding/); });
  it("đưa cửa sổ treo lên trước: lỗi dễ hiểu", async () => { const m = mk({ raise: { ok: false, why: "not-responding" }, windows: { ok: true, fg: 1, wins: [{ h: 5, t: "App", e: "a.exe", m: 0, z: 0, l: 0, tp: 0, r: 9, b: 9 }] } }); await expect(m.ex.execute({ type: "focus_window", id: 5, title: null })).rejects.toMatchObject({ message: expect.stringMatching(/not responding/) }); });
});

describe("outgoing: nội dung sắp gửi", () => {
  it("đọc ô đang soạn; ô không đọc được thì lấy chữ trợ lý vừa gõ trong chính ứng dụng đó, không lấy chữ gõ ở ứng dụng khác", async () => {
    const m = mk({ focustext: { ok: true, text: "Chào Lan" }, fg: { ok: true, title: "Zalo", exe: "zalo.exe" } }); expect(await m.ex.outgoing!("high:send")).toBe("Chào Lan");
    m.replies.focustext = { ok: true, text: "" }; expect(await m.ex.outgoing!("high:send")).toBeNull();
    await m.ex.execute({ type: "type_text", text: "Hẹn 3 giờ" }); expect(await m.ex.outgoing!("high:send")).toBe("Hẹn 3 giờ");
    m.replies.fg = { ok: true, title: "a", exe: "notepad.exe" }; expect(await m.ex.outgoing!("high:send")).toBeNull();
  });
  it("gõ nhiều lần thì nối lại; bấm phím/chuột khác xen vào thì bỏ (không cho xem sai); chữ gõ vào ô mật khẩu không bao giờ hiện lại; độ dài hỏi là số thật", async () => {
    const type = (text: string): CuAction => ({ type: "type_text", text });
    const m = mk({ focustext: (a) => { expect(Number(a[0])).toBeGreaterThan(100); return { ok: true, text: "" }; }, fg: { ok: true, title: "Zalo", exe: "zalo.exe" } });
    await m.ex.execute(type("Chào ")); await m.ex.execute(type("Lan")); expect(await m.ex.outgoing!("high:send")).toBe("Chào Lan");
    await m.ex.execute({ type: "key", keys: ["ctrl", "v"], then: [] }); expect(await m.ex.outgoing!("high:send")).toBeNull();
    m.replies.focus = { ok: true, pw: true, name: "Mật khẩu", exe: "zalo.exe" }; await m.ex.focusInfo(); await m.ex.execute(type("bimat")); expect(await m.ex.outgoing!("high:send")).toBeNull();
  });
  it("xóa: đọc chữ của hộp xác nhận; không phải hộp xác nhận thì không đọc", async () => {
    const m = mk({ fg: { ok: true, title: "Delete File", exe: "explorer.exe" }, uitext: { ok: true, text: "Are you sure you want to permanently delete a.txt?" } }); expect(await m.ex.outgoing!("high:delete")).toMatch(/a\.txt/);
    m.replies.fg = { ok: true, title: "Zalo", exe: "zalo.exe" }; expect(await m.ex.outgoing!("high:delete")).toBeNull();
  });
});

describe("phím chữ/số đơn lẻ khi bộ gõ tiếng Việt đang bật", () => {
  const key = (keys: string[], then: string[][] = []): CuAction => ({ type: "key", keys, then });
  const sent = async (focus: HelperReply, a: CuAction, look = true) => { const out: string[] = []; const m = mk({ focus, keys: (q) => { out.push(`vk${q[0]}`); return { ok: true }; }, text: (q) => { out.push(Buffer.from(String(q[0]), "base64").toString()); return { ok: true }; } }); if (look) await m.ex.focusInfo(); await m.ex.execute(a); return { out, m, a }; };
  it("đang ở ô chữ: đưa thẳng ký tự (bộ gõ không ghép a a s thành ấ)", async () => { expect((await sent({ ok: true, ed: 1 }, key(["a"], [["a"], ["shift", "s"], ["1"]]))).out).toEqual(["a", "a", "S", "1"]); });
  it("không ở ô chữ, hoặc tổ hợp phím: vẫn là phím thật (phím tắt của trang web, trò chơi)", async () => {
    expect((await sent({ ok: true }, key(["j"]))).out).toEqual(["vk74"]); expect((await sent({ ok: true, ed: 1 }, key(["ctrl", "a"]))).out).toEqual(["vk17,65"]); expect((await sent({ ok: true, ed: 1 }, key(["a"]), false)).out).toEqual(["vk65"]);
  });
  it("sau một phím điều hướng hoặc một hành động khác thì không còn chắc đang ở ô chữ", async () => { expect((await sent({ ok: true, ed: 1 }, key(["a"], [["tab"], ["j"]]))).out).toEqual(["a", "vk9", "vk74"]); const r = await sent({ ok: true, ed: 1 }, click(1, 1)); await r.m.ex.execute(key(["j"])); expect(r.out).toEqual(["vk74"]); });
});

describe("cửa sổ của chính Agent Island và cửa sổ không có trong danh sách", () => {
  const OWN = { ok: true, title: "Cài đặt", exe: "agent island.exe", hwnd: 77, own: 1 };
  const empty = { ok: true, fg: 77, wins: [] };
  it("trợ lý không được gõ, nhấn phím, giữ phím hay kích hoạt điều khiển trong cửa sổ của app (kể cả nới mức hỏi của chính nó)", async () => {
    for (const a of [{ type: "type_text", text: "a" }, { type: "key", keys: ["enter"], then: [] }, { type: "hold_key", keys: ["a"], ms: 100 }] as CuAction[]) { const m = mk({ fg: OWN }); await expect(m.ex.execute(a), a.type).rejects.toMatchObject({ code: "blocked", message: expect.stringMatching(/Agent Island.*focus_window/) }); expect(m.calls.filter((c) => /text|keys|kdown/.test(c))).toEqual([]); }
    const m = mk({ fg: OWN, windows: empty, uifind: { ok: true, count: 1, els: [{ t: "button", n: "Gia hạn thêm 10 phút", id: "", l: 1, tp: 1, r: 9, b: 9, en: 1, pw: 0 }] } });
    await expect(m.ex.targetInfo!({ type: "ui_invoke", target: { name: "Gia hạn", role: null, windowId: null } as never })).rejects.toMatchObject({ code: "blocked", message: expect.stringMatching(/Agent Island/) }); expect(m.calls).not.toContain("uifind");
  });
  it("hộp thoại con (không nằm trong danh sách cửa sổ) vẫn dùng được và được nhận đúng ứng dụng; hộp thoại bảo mật thì chặn", async () => {
    const find = { ok: true, count: 1, els: [{ t: "button", n: "Lưu", id: "", l: 1, tp: 1, r: 9, b: 9, en: 1, pw: 0 }] }; const a = { type: "ui_invoke", target: { name: "Lưu", role: null, windowId: null } as never } as CuAction;
    expect(await mk({ fg: { ok: true, title: "Lưu thành", exe: "notepad.exe", hwnd: 77 }, windows: empty, uifind: find }).ex.targetInfo!(a)).toMatchObject({ exe: "notepad.exe", windowTitle: "Lưu thành", hwnd: 77 });
    await expect(mk({ fg: { ok: true, title: "Windows Security", exe: "x.exe", hwnd: 77 }, windows: empty, uifind: find }).ex.targetInfo!(a)).rejects.toMatchObject({ code: "blocked" });
  });
  it("outgoing không đưa chữ của cửa sổ đang ở trước ra khi nút gửi nằm ở cửa sổ khác", async () => {
    const m = mk({ focustext: { ok: true, text: "chữ trong Notepad" }, fg: { ok: true, title: "a", exe: "notepad.exe", hwnd: 1 } }); expect(await m.ex.outgoing!("high:send", 9)).toBeNull(); expect(await m.ex.outgoing!("high:send", 1)).toBe("chữ trong Notepad");
  });
});

describe("focus_window theo tên: mơ hồ thì hỏi lại mô hình, không đoán", () => {
  const w = (h: number, t: string, e: string) => ({ h, t, e, m: 0, z: 0, l: 0, tp: 0, r: 9, b: 9 });
  const wins = { ok: true, fg: 1, wins: [w(1, "Thắng Nguyễn (khách hàng)", "zalo.exe"), w(2, "Báo cáo Thắng.docx - Word", "winword.exe"), w(3, "Google - Google Chrome", "chrome.exe"), w(4, "Thời tiết - Google Chrome", "chrome.exe")] };
  const go = (title: string) => mk({ windows: wins, raise: { ok: true } }).ex.execute({ type: "focus_window", id: null, title } as CuAction);
  it("nhiều cửa sổ khớp: trả danh sách kèm id, không đưa cửa sổ nào lên", async () => { const m = mk({ windows: wins }); await expect(m.ex.execute({ type: "focus_window", id: null, title: "Thắng" } as CuAction)).rejects.toMatchObject({ code: "invalid", message: expect.stringMatching(/id 1.*id 2/s) }); expect(m.calls).not.toContain("raise"); });
  it("khớp đúng, chỉ một cửa sổ khớp, hay gọi bằng tên ứng dụng thì vẫn chạy ngay", async () => { for (const t of ["Báo cáo", "Google - Google Chrome", "Chrome", "Google Chrome"]) expect((await go(t)).text, t).toMatch(/Brought window/); });
});
