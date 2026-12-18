import { describe, expect, it } from "vitest";
import { createLauncherController } from "../../src/renderer/launcher/controller";
import { rowPropsEqual, type LncRowProps } from "../../src/renderer/launcher/LauncherParts";
import { fakeBridge, fakeTimers, flush, resp, row } from "./helpers";

const make = (over: Parameters<typeof fakeBridge>[0] = {}) => {
  const bridge = fakeBridge(over), timers = fakeTimers();
  const ctl = createLauncherController({ bridge, timers, slowMs: 180, retryIndexingMs: 1500 });
  return { bridge, timers, ctl };
};
const APPS = resp([["apps", [row("1", "apps", "Chrome"), row("2", "apps", "Code")]], ["files", [row("3", "files", "chrome.txt")]]]);

describe("gõ nhanh: không dội IPC mỗi phím", () => {
  it("chỉ MỘT truy vấn bay; gõ thêm 5 phím trong lúc chờ thì chỉ gửi câu mới nhất sau khi truy vấn đang bay về", async () => {
    const { bridge, ctl } = make();
    ctl.setQuery("c");
    expect(bridge.calls.map((c) => c.q)).toEqual(["c"]);
    for (const q of ["ch", "chr", "chro", "chrom", "chrome"]) ctl.setQuery(q);
    expect(bridge.calls).toHaveLength(1);
    bridge.calls[0]!.resolve(APPS);
    await flush();
    expect(bridge.calls.map((c) => c.q)).toEqual(["c", "chrome"]);
    bridge.calls[1]!.resolve(APPS);
    await flush();
    expect(ctl.getState().resQ).toBe("chrome");
    expect(ctl.getState().flat.rows).toHaveLength(3);
  });
  it("kết quả của câu cũ vẫn hiện (chưa settled) cho tới khi câu mới về", async () => {
    const { bridge, ctl } = make();
    ctl.setQuery("a"); ctl.setQuery("ab");
    bridge.calls[0]!.resolve(APPS);
    await flush();
    const s = ctl.getState();
    expect(s.q).toBe("ab");
    expect(s.resQ).toBe("a");
    expect(s.flat.rows).toHaveLength(3);
  });
  it("trả lời có seq cũ hơn đã áp dụng thì bị bỏ", async () => {
    const { bridge, ctl } = make();
    ctl.setQuery("a");
    bridge.calls[0]!.resolve({ ...APPS, seq: 10 });
    await flush();
    ctl.setQuery("ab");
    bridge.calls[1]!.resolve({ ...resp([["apps", [row("9", "apps", "Cũ")]]]), seq: 4 });
    await flush();
    expect(ctl.getState().res!.groups[0]!.rows[0]!.title).toBe("Chrome");
  });
  it("reset (mở lại cửa sổ): trả lời của đời cũ về muộn bị bỏ, ô rỗng được hỏi lại", async () => {
    const { bridge, ctl } = make();
    ctl.setQuery("old");
    ctl.reset();
    expect(ctl.getState().q).toBe("");
    expect(bridge.calls.map((c) => c.q)).toEqual(["old", ""]);
    bridge.calls[0]!.resolve(APPS);
    await flush();
    expect(ctl.getState().res).toBeNull();
    bridge.calls[1]!.resolve(resp([["apps", [row("7", "apps", "Gần đây")]]]));
    await flush();
    expect(ctl.getState().res!.groups[0]!.rows[0]!.title).toBe("Gần đây");
    expect(bridge.calls).toHaveLength(2);
  });
});

describe("bộ gõ IME (đang soạn)", () => {
  it("đang soạn chỉ cập nhật ô nhập, không truy vấn; chốt (compositionend) mới truy vấn đúng câu cuối", async () => {
    const { bridge, ctl } = make();
    ctl.setQuery("x", true); ctl.setQuery("xi", true); ctl.setQuery("xin", true);
    expect(bridge.calls).toHaveLength(0);
    expect(ctl.getState().q).toBe("xin");
    ctl.commit();
    expect(bridge.calls.map((c) => c.q)).toEqual(["xin"]);
  });
});

describe("trạng thái chờ, lỗi, chỉ mục", () => {
  it("chờ quá 180 ms mới báo slow (không nháy khung xương); xong thì tắt", async () => {
    const { bridge, timers, ctl } = make();
    ctl.setQuery("x");
    timers.tick(100);
    expect(ctl.getState().slow).toBe(false);
    timers.tick(100);
    expect(ctl.getState().slow).toBe(true);
    bridge.calls[0]!.resolve(APPS);
    await flush();
    expect(ctl.getState().slow).toBe(false);
  });
  it("lỗi từ main: có thông báo, gõ tiếp thì xóa lỗi, thử lại hỏi lại câu hiện tại", async () => {
    const { bridge, ctl } = make();
    ctl.setQuery("x");
    bridge.calls[0]!.reject(new Error("boom"));
    await flush();
    expect(ctl.getState().error).toBe("boom");
    ctl.retry();
    expect(ctl.getState().error).toBeNull();
    expect(bridge.calls.map((c) => c.q)).toEqual(["x", "x"]);
    bridge.calls[1]!.resolve(APPS);
    await flush();
    expect(ctl.getState().error).toBeNull();
  });
  it("trả lời hỏng cấu trúc không làm vỡ: coi như không có kết quả", async () => {
    const { bridge, ctl } = make();
    ctl.setQuery("x");
    bridge.calls[0]!.resolve({ groups: "rác" } as never);
    await flush();
    expect(ctl.getState().flat.rows).toEqual([]);
    expect(ctl.getState().error).toBeNull();
  });
  it("chỉ mục đang dựng: hỏi lại sau 1,5 s và GIỮ dòng đang chọn theo id; xong thì không còn hẹn giờ nào", async () => {
    const { bridge, timers, ctl } = make();
    ctl.setQuery("chrome");
    bridge.calls[0]!.resolve({ ...APPS, indexing: true });
    await flush();
    ctl.select(2);
    expect(timers.pending()).toBe(1);
    timers.tick(1500);
    expect(bridge.calls.map((c) => c.q)).toEqual(["chrome", "chrome"]);
    bridge.calls[1]!.resolve(resp([["apps", [row("0", "apps", "Mới"), row("1", "apps", "Chrome"), row("2", "apps", "Code")]], ["files", [row("3", "files", "chrome.txt")]]]));
    await flush();
    expect(ctl.getState().flat.rows[ctl.getState().sel]!.id).toBe("3");
    expect(timers.pending()).toBe(0); // rảnh: không timer nào chạy
  });
  it("ô rỗng khi chỉ mục đang dựng không hẹn hỏi lại (không poll vô ích)", async () => {
    const { bridge, timers, ctl } = make();
    ctl.start();
    bridge.calls[0]!.resolve({ ...resp([]), indexing: true });
    await flush();
    expect(timers.pending()).toBe(0);
  });
  it("dispose: hết hẹn giờ, trả lời về sau bị bỏ", async () => {
    const { bridge, timers, ctl } = make();
    ctl.setQuery("x");
    ctl.dispose();
    expect(timers.pending()).toBe(0);
    bridge.calls[0]!.resolve(APPS);
    await flush();
    expect(ctl.getState().res).toBeNull();
  });
});

describe("chọn dòng", () => {
  it("mũi tên vòng quanh, Tab nhảy nhóm, về dòng đầu khi câu mới về", async () => {
    const { bridge, ctl } = make();
    ctl.setQuery("c");
    bridge.calls[0]!.resolve(APPS);
    await flush();
    ctl.move(-1);
    expect(ctl.getState().sel).toBe(2);
    ctl.move(1);
    expect(ctl.getState().sel).toBe(0);
    ctl.group(1);
    expect(ctl.getState().sel).toBe(2);
    ctl.group(1);
    expect(ctl.getState().sel).toBe(0);
    ctl.edge("last");
    expect(ctl.getState().sel).toBe(2);
    ctl.setQuery("ch");
    bridge.calls[1]!.resolve(APPS);
    await flush();
    expect(ctl.getState().sel).toBe(0);
  });
});

describe("chạy hành động", () => {
  const ready = async (r = APPS, q = "c", over: Parameters<typeof fakeBridge>[0] = {}) => {
    const k = make(over);
    k.ctl.setQuery(q);
    k.bridge.calls[0]!.resolve(r);
    await flush();
    return k;
  };
  it("Enter chạy dòng chọn với alt=false; close=true thì đóng", async () => {
    const { bridge, ctl } = await ready();
    ctl.select(1);
    await ctl.run();
    expect(bridge.runs).toEqual([{ id: "2", opts: { alt: false, confirm: false } }]);
    expect(bridge.hides).toBe(1);
  });
  it("close=false: không đóng, hiện thông báo; ok=false hiện lỗi", async () => {
    const k = await ready(APPS, "c", { run: async () => ({ ok: false, message: "Không mở được", close: false }) });
    await k.ctl.run();
    expect(k.bridge.hides).toBe(0);
    expect(k.ctl.getState()).toMatchObject({ msg: "Không mở được", msgOk: false, running: false });
  });
  it("main ném lỗi khi chạy: thông báo lỗi, không đóng", async () => {
    const k = await ready(APPS, "c", { run: () => Promise.reject(new Error("hỏng")) });
    await k.ctl.run();
    expect(k.ctl.getState()).toMatchObject({ msg: "hỏng", msgOk: false });
    expect(k.bridge.hides).toBe(0);
  });
  it("hành động phụ chỉ chạy khi dòng có altHint", async () => {
    const r = resp([["files", [row("f1", "files", "a.txt", { altHint: "Hiện trong thư mục" }), row("f2", "files", "b.txt")]]]);
    const { bridge, ctl } = await ready(r);
    await ctl.run({ alt: true });
    expect(bridge.runs).toEqual([{ id: "f1", opts: { alt: true, confirm: false } }]);
    ctl.select(1);
    await ctl.run({ alt: true });
    expect(bridge.runs).toHaveLength(1);
  });
  it("không chạy hai lần khi đang chạy (bấm đúp)", async () => {
    let release!: () => void;
    const k = await ready(APPS, "c", { run: () => new Promise((res) => { release = () => res({ ok: true, message: "", close: false }); }) });
    const p = k.ctl.run();
    await k.ctl.run();
    expect(k.bridge.runs).toHaveLength(1);
    release();
    await p;
  });
  it("Enter lúc kết quả của câu đang gõ chưa về: chờ, chạy dòng đầu của kết quả MỚI (không chạy nhầm dòng của câu cũ)", async () => {
    const k = make();
    k.ctl.setQuery("a");
    k.bridge.calls[0]!.resolve(resp([["apps", [row("old", "apps", "Cũ")]]]));
    await flush();
    k.ctl.setQuery("ab");
    await k.ctl.run();
    expect(k.bridge.runs).toEqual([]);
    k.bridge.calls[1]!.resolve(resp([["apps", [row("new", "apps", "Mới")]]]));
    await flush();
    expect(k.bridge.runs).toEqual([{ id: "new", opts: { alt: false, confirm: false } }]);
  });
  it("gõ thêm sau Enter thì hủy lần chạy đang chờ", async () => {
    const k = make();
    k.ctl.setQuery("a");
    k.bridge.calls[0]!.resolve(APPS);
    await flush();
    k.ctl.setQuery("ab");
    await k.ctl.run();
    k.ctl.setQuery("abc");
    k.bridge.calls[1]!.resolve(APPS);
    await flush();
    k.bridge.calls[2]!.resolve(APPS);
    await flush();
    expect(k.bridge.runs).toEqual([]);
  });
});

describe("bản nháp: phải xác nhận mới gửi", () => {
  const DRAFT = resp([["draft", [row("d1", "draft", "Gửi cho a@b.c")]]], { mode: "mail", draft: { kind: "mail", fields: { to: "a@b.c", subject: "Hi" }, needsConfirm: true } });
  const ready = async () => {
    const k = make();
    k.ctl.setQuery("m a@b.c Hi");
    k.bridge.calls[0]!.resolve(DRAFT);
    await flush();
    return k;
  };
  it("run() thường (Enter) KHÔNG gọi main khi đang có bản nháp", async () => {
    const { bridge, ctl } = await ready();
    await ctl.run();
    await ctl.run({ index: 0 });
    expect(bridge.runs).toEqual([]);
  });
  it("confirmDraft gọi run với confirm=true, qua id dòng nhóm 'draft'", async () => {
    const { bridge, ctl } = await ready();
    await ctl.confirmDraft();
    expect(bridge.runs).toEqual([{ id: "d1", opts: { alt: false, confirm: true } }]);
    expect(bridge.hides).toBe(1);
  });
  it("bản nháp không kèm dòng nào: dùng id quy ước 'draft'", async () => {
    const k = make();
    k.ctl.setQuery("c họp");
    k.bridge.calls[0]!.resolve(resp([], { mode: "event", draft: { kind: "event", fields: { title: "họp" }, needsConfirm: true } }));
    await flush();
    await k.ctl.confirmDraft();
    expect(k.bridge.runs).toEqual([{ id: "draft", opts: { alt: false, confirm: true } }]);
  });
  it("đang gõ tiếp (bản nháp chưa khớp câu hiện tại): không xác nhận được", async () => {
    const { bridge, ctl } = await ready();
    ctl.setQuery("m a@b.c Hi there");
    await ctl.confirmDraft();
    expect(bridge.runs).toEqual([]);
  });
});

describe("số lần vẽ lại dòng khi gõ (đo bằng so sánh props của React.memo)", () => {
  type Rows = ReturnType<ReturnType<typeof make>["ctl"]["getState"]>["flat"]["rows"];
  const propsOf = (rows: Rows, sel: number, ctl: ReturnType<typeof make>["ctl"]): LncRowProps[] =>
    rows.map((r, i) => ({ row: r, index: i, selected: i === sel, enterLabel: "Enter", altLabel: "Ctrl+Enter", onPick: ctl.select, onHover: ctl.select }));
  const rerenders = (a: LncRowProps[], b: LncRowProps[]) => b.reduce((n, p, i) => n + (a[i] && rowPropsEqual(a[i]!, p) ? 0 : 1), 0);

  it("gõ 7 phím mà kết quả không đổi: 0 dòng vẽ lại", async () => {
    const { bridge, ctl } = make();
    const mk = () => resp([["apps", [row("1", "apps", "Chrome", { hint: "Mở" }), row("2", "apps", "Code")]], ["files", [row("3", "files", "chrome.txt")]]]);
    ctl.setQuery("c");
    bridge.calls[0]!.resolve(mk());
    await flush();
    let prev = propsOf(ctl.getState().flat.rows, ctl.getState().sel, ctl);
    let total = 0;
    for (const q of ["ch", "chr", "chro", "chrom", "chrome", "chrome "]) {
      ctl.setQuery(q);
      bridge.calls[bridge.calls.length - 1]!.resolve(mk()); // main trả lại nội dung y hệt
      await flush();
      const next = propsOf(ctl.getState().flat.rows, ctl.getState().sel, ctl);
      total += rerenders(prev, next);
      prev = next;
    }
    expect(total).toBe(0);
  });
  it("mũi tên đổi chọn: đúng 2 dòng vẽ lại (dòng cũ + dòng mới)", async () => {
    const { bridge, ctl } = make();
    ctl.setQuery("c");
    bridge.calls[0]!.resolve(APPS);
    await flush();
    const a = propsOf(ctl.getState().flat.rows, ctl.getState().sel, ctl);
    ctl.move(1);
    const b = propsOf(ctl.getState().flat.rows, ctl.getState().sel, ctl);
    expect(rerenders(a, b)).toBe(2);
  });
  it("một dòng đổi nội dung: chỉ dòng đó vẽ lại", async () => {
    const { bridge, ctl } = make();
    ctl.setQuery("c");
    bridge.calls[0]!.resolve(APPS);
    await flush();
    const a = propsOf(ctl.getState().flat.rows, ctl.getState().sel, ctl);
    ctl.setQuery("co");
    bridge.calls[1]!.resolve(resp([["apps", [row("1", "apps", "Chrome"), row("2", "apps", "Code - Insiders")]], ["files", [row("3", "files", "chrome.txt")]]]));
    await flush();
    expect(rerenders(a, propsOf(ctl.getState().flat.rows, ctl.getState().sel, ctl))).toBe(1);
  });
});
