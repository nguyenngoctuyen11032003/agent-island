import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { decideClip } from "../../src/core/clip-decide";
import { createClipStore, MAX_IMAGE_BYTES, MAX_IMAGE_TOTAL } from "../../src/core/clip-store";
import type { ClipSettings } from "../../src/core/m8-types";
import { createClipController } from "../../src/main/clip/controller";
import { createClipWatcher, type ClipboardLike } from "../../src/main/clip/watcher";
import { parseItems, type ClipStatusView } from "../../src/renderer/clip/api";
import { ClipPanelView } from "../../src/renderer/clip/ClipPanel";
import { makeTc } from "../../src/renderer/clip/i18n";
import { clock, fakeBox, fakeTimers, memFs, settings } from "./helpers";

const THUMB = "data:image/jpeg;base64,AAAA";
const png = (seed: number, size = 8) => new Uint8Array(size).fill(seed);
const describeImage = (b: Uint8Array) => (b[0] === 0xff ? undefined : { w: 1920, h: 1080, thumb: THUMB });

/** Clipboard giả như Electron 45: chữ, ảnh PNG và định dạng riêng của Windows (đọc được dữ liệu thô). */
function fakeClip() {
  const st = { text: "", image: undefined as Uint8Array | undefined, raw: {} as Record<string, number[]>, imageReads: 0 };
  const clip: ClipboardLike = {
    readText: async () => st.text,
    has: async (f) => (f === "image/png" ? !!st.image : f in st.raw),
    readRaw: async (f) => (st.raw[f] ? new Uint8Array(st.raw[f]) : undefined),
    readImage: async () => { st.imageReads++; return st.image; },
  };
  const put = (o: { text?: string; image?: Uint8Array; raw?: Record<string, number[]> }) => { st.text = o.text ?? ""; st.image = o.image; st.raw = o.raw ?? {}; };
  return { clip, st, put };
}

function setup(over: Partial<ClipSettings> = {}, app?: string, busy?: () => boolean) {
  const c = clock(), tm = fakeTimers(), m = memFs(), fc = fakeClip();
  const ctl = createClipController({ now: c.now, settings: () => settings(over), box: fakeBox(), fs: m.fs, file: "clip.bin", setTimer: tm.setTimer, clearTimer: tm.clearTimer, describeImage });
  ctl.start();
  let t = 0;
  const w = createClipWatcher({ clip: fc.clip, controller: ctl, ...(app ? { foreground: { appName: async () => app } } : {}), baseMs: () => 1000, setTimer: tm.setTimer, clearTimer: tm.clearTimer, now: () => (t += 1), ...(busy ? { busy } : {}) });
  const step = async () => { tm.run(); await new Promise((r) => setTimeout(r, 5)); };
  const begin = async () => { w.start(); await new Promise((r) => setTimeout(r, 5)); };
  return { c, m, fc, ctl, w, step, begin, skip: (ms: number) => { t += ms; } };
}

describe("ảnh chụp màn hình vào lịch sử clipboard", () => {
  it("ảnh mới được lưu, kèm kích thước, ảnh xem trước và ảnh gốc để chép lại", async () => {
    const s = setup({}, "SnippingTool.exe"); await s.begin();
    s.fc.put({ image: png(1) }); await s.step();
    const [it0] = s.ctl.list();
    expect(it0).toMatchObject({ text: "Ảnh 1920×1080", app: "SnippingTool.exe", image: { w: 1920, h: 1080, thumb: THUMB, bytes: 8 } });
    expect(s.ctl.imageOf(it0!.id)).toEqual(png(1));
  });
  it("công cụ chụp của Windows đặt CanIncludeInClipboardHistory = 1: vẫn lưu", async () => {
    const s = setup(); await s.begin();
    s.fc.put({ image: png(1), raw: { CanIncludeInClipboardHistory: [1, 0, 0, 0] } }); await s.step();
    expect(s.ctl.list()).toHaveLength(1);
  });
  it.each([
    ["ExcludeClipboardContentFromMonitorProcessing", [1, 0, 0, 0]],
    ["Clipboard Viewer Ignore", [1, 0, 0, 0]],
    ["CanIncludeInClipboardHistory", [0, 0, 0, 0]],
  ])("ảnh riêng tư (%s): không lưu, không đọc điểm ảnh", async (f, v) => {
    const s = setup(); await s.begin();
    s.fc.put({ image: png(1), raw: { [f]: v } }); await s.step();
    expect(s.ctl.list()).toEqual([]);
    expect(s.ctl.status(true).lastSkip).toBe("private-format");
    expect(s.fc.st.imageReads).toBe(0);
  });
  it("ứng dụng loại trừ và ảnh quá lớn bị bỏ", () => {
    const cfg = settings({ excludedApps: ["keepass.exe"] });
    expect(decideClip({ text: "", image: { bytes: 10 }, app: "KeePass.exe", settings: cfg })).toEqual({ store: false, reason: "excluded-app" });
    expect(decideClip({ text: "", image: { bytes: MAX_IMAGE_BYTES + 1 }, settings: cfg })).toEqual({ store: false, reason: "too-large" });
  });
  it("có chữ thì chữ thắng (Excel/Word chép kèm ảnh)", async () => {
    const s = setup(); await s.begin();
    s.fc.put({ text: "ô bảng tính", image: png(1) }); await s.step();
    expect(s.ctl.list().map((i) => [i.text, !!i.image])).toEqual([["ô bảng tính", false]]);
  });
  it("ảnh có sẵn lúc bật không được lưu; ảnh sau đó thì có", async () => {
    const s = setup(); s.fc.put({ image: png(1) }); await s.begin(); s.skip(60_000); await s.step();
    expect(s.ctl.list()).toEqual([]);
    s.fc.put({ image: png(2) }); s.skip(60_000); await s.step();
    expect(s.ctl.list()).toHaveLength(1);
  });
  it("ảnh nằm yên: không đọc lại mỗi nhịp, nhưng ảnh chụp tiếp theo vẫn được nhận", async () => {
    const s = setup(); await s.begin();
    s.fc.put({ image: png(1) }); await s.step();
    const n = s.fc.st.imageReads;
    await s.step(); await s.step(); await s.step();
    expect(s.fc.st.imageReads).toBe(n);
    s.fc.put({ image: png(2) }); s.skip(60_000); await s.step();
    expect(s.ctl.list()).toHaveLength(2);
  });
  // Đọc ảnh chặn tiến trình chính (mọi phím gõ đi qua đó): đang gõ trong cửa sổ của app thì không đọc lại ảnh đã đọc.
  it("đang ở trong cửa sổ của app: ảnh đã đọc không bị đọc lại dù đến hạn; rời cửa sổ thì đọc tiếp và nhận ảnh mới", async () => {
    let typing = false;
    const s = setup({}, undefined, () => typing); await s.begin();
    s.fc.put({ image: png(1) }); await s.step();
    const n = s.fc.st.imageReads;
    typing = true; s.fc.put({ image: png(2) }); s.skip(60_000); await s.step(); s.skip(60_000); await s.step();
    expect(s.fc.st.imageReads).toBe(n);
    typing = false; await s.step();
    expect(s.ctl.list()).toHaveLength(2);
  });
  it("chụp trùng: đưa lên đầu, không nhân đôi; ảnh không giải mã được thì bỏ", () => {
    const { ctl } = setup();
    ctl.ingest({ text: "", image: png(1) }); ctl.ingest({ text: "chữ" });
    expect(ctl.ingest({ text: "", image: png(1) })).toMatchObject({ stored: true, created: false });
    expect(ctl.list().map((i) => !!i.image)).toEqual([true, false]);
    expect(ctl.ingest({ text: "", image: png(0xff) }).stored).toBe(false);
  });
  it("chữ trùng nhãn ảnh là mục riêng", () => {
    const { ctl } = setup();
    ctl.ingest({ text: "", image: png(1) }); ctl.ingest({ text: "Ảnh 1920×1080" });
    expect(ctl.list()).toHaveLength(2);
  });
  it("xóa mục / xóa hết / hết hạn: ảnh gốc cũng mất khỏi bộ nhớ", () => {
    const { ctl, c } = setup({ ttlMinutes: 10 });
    const add = (n: number) => { ctl.ingest({ text: "", image: png(n) }); return ctl.list()[0]!.id; };
    const a = add(1); ctl.remove(a); expect(ctl.imageOf(a)).toBeUndefined();
    const b = add(2); c.tick(11 * 60_000); ctl.tick(); expect(ctl.imageOf(b)).toBeUndefined();
    const d = add(3); ctl.clear(); expect(ctl.imageOf(d)).toBeUndefined();
  });
  it("lưu đĩa bật: chỉ chữ được ghi, ảnh không bao giờ ra đĩa", () => {
    const s = setup({ persist: true });
    s.ctl.ingest({ text: "chữ thường" }); s.ctl.ingest({ text: "", image: png(1) }); s.ctl.flush();
    const saved = JSON.parse(fakeBox().decrypt(s.m.files.get("clip.bin")!)) as { items: unknown[] };
    expect(saved.items).toHaveLength(1);
    expect(JSON.stringify(saved)).not.toContain("data:image");
  });
  it("tìm được ảnh bằng tiếng Việt không dấu, tiếng Anh hoặc kích thước", () => {
    const { ctl } = setup(); ctl.ingest({ text: "", image: png(1) }); ctl.ingest({ text: "ghi chú" });
    for (const q of ["anh chup", "screenshot", "1920"]) expect(ctl.search(q).map((i) => !!i.image), q).toEqual([true]);
  });
  it("tổng dung lượng ảnh có trần: bỏ ảnh chưa ghim cũ nhất, giữ chữ và ảnh đã ghim", () => {
    let now = 0;
    const store = createClipStore({ now: () => ++now, maxItems: 50, ttlMs: 1e9 });
    const add = (n: number) => store.add(`a${n}`, undefined, { w: 1, h: 1, hash: `h${n}`, bytes: MAX_IMAGE_TOTAL / 4, thumb: THUMB }).item.id;
    const first = add(0); store.pin(first, true); store.add("chữ cũ");
    for (let n = 1; n <= 5; n++) add(n);
    expect(store.list().map((i) => i.text)).toEqual(["a0", "a5", "a4", "a3", "chữ cũ"]);
  });
});

describe("giao diện mục ảnh", () => {
  const it0 = { id: 1, text: "Ảnh 800×600", ts: 1, pinned: false, image: { w: 800, h: 600, bytes: 9, hash: "x", thumb: THUMB } };
  it("parseItems chỉ nhận ảnh xem trước dạng data URL", () => {
    expect(parseItems([it0])[0]!.image?.thumb).toBe(THUMB);
    expect(parseItems([{ ...it0, image: { ...it0.image, thumb: "https://x.test/a.png" } }])[0]!.image).toBeUndefined();
  });
  it("hiện ảnh xem trước (che được ở chế độ riêng tư) và nhãn theo ngôn ngữ", () => {
    const status: ClipStatusView = { enabled: true, count: 1, pinned: 0, persisted: false, encrypted: true, persistWanted: false, watching: true };
    const f = vi.fn();
    const html = renderToStaticMarkup(h(ClipPanelView, { t: makeTc("en"), load: "ready", status, items: [it0], query: "", now: 1, feedback: "", confirmClear: false, onQuery: f, onPaste: f, onCopy: f, onPin: f, onRemove: f, onClear: f, onRetry: f }));
    expect(html).toContain(`clp-thumb sens"><img src="${THUMB}" alt=""`);
    expect(html).toContain("Image 800×600");
    expect(html).toContain('aria-label="Paste: Image 800×600"');
  });
});
