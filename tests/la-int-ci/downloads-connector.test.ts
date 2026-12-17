import { describe, expect, it } from "vitest";
import type { LaDownloadsSettings, LiveActivityInput } from "../../src/core/m9-types";
import { createDownloadsConnector } from "../../src/main/la-int/downloads";
import { checkInput, fakeDeps } from "./helpers";
import { fakeEnv } from "./downloads-fake";

const cfg = (o: Partial<LaDownloadsSettings> = {}): LaDownloadsSettings => ({ enabled: true, dir: "", ...o });
function boot(c: Partial<LaDownloadsSettings> = {}) {
  const env = fakeEnv();
  const deps = fakeDeps({ now: env.now() });
  // đồng bộ đồng hồ của deps với đồng hồ giả
  (deps as any).now = env.now;
  const conn = createDownloadsConnector(() => cfg(c), env.io);
  conn.start(deps);
  const last = (id: string): LiveActivityInput | undefined => [...deps.pushed].reverse().find((p) => p.id === id);
  return { env, deps, conn, last };
}

describe("downloads: khởi động / thư mục", () => {
  it("dir rỗng → thư mục Downloads của io; dir cho trước → dùng nó; không timer/không push khi rảnh", () => {
    const a = boot();
    expect(a.env.stats.watchedDir).toBe(a.env.dir);
    expect(a.env.timerCount()).toBe(0);
    expect(a.deps.pushed).toEqual([]);
    const b = boot({ dir: "D:\\Tai" });
    expect(b.env.stats.watchedDir).toBe("D:\\Tai");
    a.env.advance(3_600_000);
    expect(a.deps.pushed).toEqual([]);
    expect(a.env.stats.statCalls).toBe(0); // không quét, không stat khi không có sự kiện
  });
  it("đường dẫn tương đối / thư mục không tồn tại / watch ném → fail, không ném", () => {
    const rel = boot({ dir: "tai\\xuong" });
    expect(rel.deps.failed.length).toBe(1);
    expect(rel.env.stats.watchOpened).toBe(0);
    const e = fakeEnv(); e.stats.dirExists = false;
    const d1 = fakeDeps(); createDownloadsConnector(() => cfg(), e.io).start(d1);
    expect(d1.failed.length).toBe(1);
    const e2 = fakeEnv(); e2.stats.throwOnWatch = true;
    const d2 = fakeDeps(); const c2 = createDownloadsConnector(() => cfg(), e2.io);
    expect(() => c2.start(d2)).not.toThrow();
    expect(d2.failed.length).toBe(1);
    expect(() => c2.stop()).not.toThrow();
    const d3 = fakeDeps();
    createDownloadsConnector(() => { throw new Error("cfg"); }, e.io).start(d3);
    expect(d3.failed.length).toBe(1);
    expect(JSON.stringify([d1.failed, d2.failed, rel.deps.failed])).not.toContain("Downloads");
  });
  it("lỗi của watcher → fail với lý do không chứa đường dẫn", () => {
    const { env, deps } = boot();
    env.emitError(new Error("C:\\bí mật"));
    expect(deps.failed.length).toBe(1);
    expect(deps.failed[0]).not.toMatch(/[A-Z]:\\/);
  });
  it("start lặp lại không mở thêm watcher", () => {
    const { env, deps, conn } = boot();
    conn.start(deps);
    expect(env.stats.watchOpened).toBe(1);
  });
});

describe("downloads: vòng đời một tệp", () => {
  it("bắt đầu → lớn dần (gộp ≤ 1 lần/2 s) → xong khi đổi tên thành tên cuối", () => {
    const { env, deps, last } = boot();
    env.create("video.mp4.crdownload", 1024 * 1024);
    expect(deps.pushed.length).toBe(1);
    const p = deps.pushed[0]!;
    expect(p).toMatchObject({ kind: "progress", title: "video.mp4", subtitle: "1,0 MB", tone: "run", privacy: "private", progress: null });
    expect(p.expiresIn).toBeGreaterThanOrEqual(1);
    expect(checkInput(p)).toEqual([]);
    // 10 sự kiện ghi trong 1 s: chưa thể đẩy thêm (đã đẩy lúc t=0)
    for (let i = 0; i < 10; i++) { env.advance(100); env.write("video.mp4.crdownload", (2 + i) * 1024 * 1024); }
    expect(deps.pushed.length).toBe(1);
    env.advance(1100); // tới mốc 2 s: một lần đẩy gộp với kích thước mới nhất
    expect(deps.pushed.length).toBe(2);
    expect(last(p.id)!.subtitle).toBe("11,0 MB");
    env.rename("video.mp4.crdownload", "video.mp4");
    const done = last(p.id)!;
    expect(done).toMatchObject({ kind: "status", title: "Đã tải xong", subtitle: "video.mp4", tone: "done", privacy: "private" });
    expect(done.expiresIn).toBeLessThanOrEqual(120);
    expect(checkInput(done)).toEqual([]);
    expect(deps.removed).toEqual([]);
    expect(env.timerCount()).toBe(0); // xong hết → timer tắt hẳn
  });
  it("Firefox (.part) và Opera (.opdownload) cũng xong theo tên cuối", () => {
    for (const [partial, final] of [["a.zip.part", "a.zip"], ["b.bin.opdownload", "b.bin"], ["c.pdf.download", "c.pdf"]]) {
      const { env, deps } = boot();
      env.create(partial!, 500);
      env.rename(partial!, final!);
      expect(deps.pushed.at(-1)).toMatchObject({ title: "Đã tải xong", subtitle: final });
    }
  });
  it("Chrome 'Unconfirmed N.crdownload': xong khi tên cuối xuất hiện sau (hoặc trước) sự kiện biến mất", () => {
    for (const order of ["old-first", "new-first"] as const) {
      const { env, deps } = boot();
      env.create("Unconfirmed 123456.crdownload", 100);
      expect(deps.pushed[0]).toMatchObject({ title: "Tệp đang tải" });
      env.rename("Unconfirmed 123456.crdownload", "anh.png", order);
      expect(deps.pushed.at(-1), order).toMatchObject({ kind: "status", title: "Đã tải xong", subtitle: "anh.png" });
      expect(deps.removed, order).toEqual([]);
    }
  });
  it("Chrome đổi tên tạm → tên thật (vẫn .crdownload): giữ nguyên một activity", () => {
    const { env, deps } = boot();
    env.create("Unconfirmed 1.crdownload", 100);
    const id = deps.pushed[0]!.id;
    env.rename("Unconfirmed 1.crdownload", "bao-cao.pdf.crdownload");
    expect(new Set(deps.pushed.map((p) => p.id))).toEqual(new Set([id]));
    expect(deps.pushed.at(-1)!.title).toBe("bao-cao.pdf");
    env.rename("bao-cao.pdf.crdownload", "bao-cao.pdf");
    expect(deps.pushed.at(-1)).toMatchObject({ id, title: "Đã tải xong", subtitle: "bao-cao.pdf" });
  });
  it("bị xóa không có tên cuối → gỡ activity sau thời gian chờ; không để timer", () => {
    const { env, deps } = boot();
    env.create("x.zip.crdownload", 10);
    const id = deps.pushed[0]!.id;
    env.remove("x.zip.crdownload");
    expect(deps.removed).toEqual([]); // còn chờ xem có đổi tên không
    env.advance(3000);
    expect(deps.removed).toEqual([id]);
    expect(env.timerCount()).toBe(0);
  });
  it("tệp thường bình thường (không phải tải) không sinh activity và không stat", () => {
    const { env, deps } = boot();
    env.create("ghi-chu.txt", 5); env.write("ghi-chu.txt", 9); env.remove("ghi-chu.txt");
    env.create(".hidden.part", 1); env.create("~$x.docx", 1); env.create("desktop.ini", 1);
    expect(deps.pushed).toEqual([]);
    expect(env.stats.statCalls).toBe(0);
    expect(env.timerCount()).toBe(0);
    env.emit("rename", null);
    expect(deps.pushed).toEqual([]);
  });
  it("tải dở có sẵn lúc bật (không có sự kiện tạo): nhận khi có sự kiện ghi đầu tiên", () => {
    const { env, deps } = boot();
    env.files.set("cu.iso.part", 5 * 1024 * 1024);
    env.emit("change", "cu.iso.part");
    expect(deps.pushed[0]).toMatchObject({ title: "cu.iso", subtitle: "5,0 MB" });
  });
  it("sự kiện bị mất: tick kiểm lại kích thước và phát hiện tệp biến mất", () => {
    const { env, deps } = boot();
    env.create("m.zip.crdownload", 1000);
    env.files.set("m.zip.crdownload", 3 * 1024 * 1024); // lớn dần nhưng không có sự kiện nào
    env.advance(2100);
    expect(deps.pushed.at(-1)!.subtitle).toBe("3,0 MB");
    env.files.delete("m.zip.crdownload"); env.files.set("m.zip", 3 * 1024 * 1024); // đổi tên mà không có sự kiện nào
    env.advance(2100);
    expect(deps.pushed.at(-1)).toMatchObject({ title: "Đã tải xong", subtitle: "m.zip" });
  });
});

describe("downloads: nhiều tệp và giới hạn", () => {
  it("quá 5 tệp: tổng activity ≤ 5, phần dư gộp 'và N tệp nữa'", () => {
    const { env, deps } = boot();
    for (let i = 1; i <= 8; i++) { env.create(`f${i}.bin.crdownload`, i * 1000); env.advance(10); }
    env.advance(2100); // cập nhật dòng gộp được gộp tối đa mỗi 2 s
    const live = new Map<string, LiveActivityInput>();
    const removed = new Set(deps.removed);
    for (const p of deps.pushed) live.set(p.id, p);
    for (const id of removed) live.delete(id);
    expect(live.size).toBeLessThanOrEqual(5);
    const more = live.get("dl:more");
    expect(more).toBeDefined();
    expect(more!.title).toBe("và 4 tệp nữa");
    expect(more!.privacy).toBe("private");
    for (const p of live.values()) expect(checkInput(p)).toEqual([]);
    // Tệp dư xong dần → dòng gộp biến mất khi ≤ 5
    for (let i = 1; i <= 4; i++) env.rename(`f${i}.bin.crdownload`, `f${i}.bin`);
    env.advance(2500);
    expect(deps.removed).toContain("dl:more");
  });
  it("tệp xong nhường ô cho tệp đang tải mới", () => {
    const { env, deps } = boot();
    for (let i = 1; i <= 3; i++) { env.create(`d${i}.crdownload`, 10); env.rename(`d${i}.crdownload`, `d${i}`); }
    for (let i = 1; i <= 5; i++) env.create(`n${i}.zip.crdownload`, 10);
    const live = new Map<string, LiveActivityInput>();
    for (const p of deps.pushed) live.set(p.id, p);
    for (const id of deps.removed) live.delete(id);
    expect(live.size).toBe(5);
    expect([...live.values()].every((p) => p.kind === "progress")).toBe(true);
  });
  it("activity 'đã xong' hết hạn theo expiresIn 120 s (đồng hồ giả), không để timer", () => {
    const { env, deps } = boot();
    env.create("k.bin.part", 5); env.rename("k.bin.part", "k.bin");
    expect(env.timerCount()).toBe(0);
    expect(deps.pushed.at(-1)!.expiresIn).toBe(120);
  });
});

describe("downloads: hạn mức, timer, stop", () => {
  it("push bị từ chối (hết hạn mức): không ném, không dồn dập, thử lại sau", () => {
    const { env, deps } = boot();
    deps.rejectPush = true;
    env.create("q.zip.crdownload", 1);
    for (let i = 0; i < 20; i++) env.write("q.zip.crdownload", 100 + i);
    deps.rejectPush = false;
    env.advance(2100);
    expect(deps.pushed.length).toBe(1);
  });
  it("timer chỉ chạy khi có tệp tải dở; hết thì tắt hẳn", () => {
    const { env } = boot();
    expect(env.timerCount()).toBe(0);
    env.create("a.crdownload", 1);
    expect(env.timerCount()).toBe(1);
    env.rename("a.crdownload", "a");
    expect(env.timerCount()).toBe(0);
    env.create("b.crdownload", 1); env.remove("b.crdownload");
    expect(env.timerCount()).toBe(1); // đang chờ tên cuối
    env.advance(3000);
    expect(env.timerCount()).toBe(0);
  });
  it("stop(): đóng watcher, hủy timer, gỡ mọi activity (kể cả 'đã xong'); idempotent; sau stop sự kiện bị bỏ", () => {
    const { env, deps, conn } = boot();
    env.create("a.crdownload", 1); env.create("b.crdownload", 1); env.create("c.crdownload", 1);
    env.rename("c.crdownload", "c");
    const ids = new Set(deps.pushed.map((p) => p.id));
    conn.stop(); conn.stop();
    expect(env.stats.watchClosed).toBe(1);
    expect(env.timerCount()).toBe(0);
    expect(new Set(deps.removed)).toEqual(ids);
    const n = deps.pushed.length;
    env.emit("rename", "z.crdownload");
    env.advance(10_000);
    expect(deps.pushed.length).toBe(n);
    // bật lại sạch
    conn.start(deps);
    expect(env.stats.watchOpened).toBe(2);
    env.create("again.crdownload", 1);
    expect(deps.pushed.length).toBe(n + 1);
  });
  it("stop() khi chưa start không ném", () => {
    const conn = createDownloadsConnector(() => cfg(), fakeEnv().io);
    expect(() => conn.stop()).not.toThrow();
  });
  it("tên tệp không bao giờ vào log", () => {
    const { env, deps, conn } = boot();
    env.create("rieng-tu-12345.pdf.crdownload", 1);
    env.rename("rieng-tu-12345.pdf.crdownload", "rieng-tu-12345.pdf");
    (deps as any).push = () => { throw new Error("rieng-tu-12345"); };
    env.create("khac.crdownload", 1);
    conn.stop();
    expect(JSON.stringify(deps.logs)).not.toContain("rieng-tu");
  });
  it("mọi activity: privacy private, văn bản sạch, ≤ 4 KB", () => {
    const { env, deps } = boot();
    env.create("<b>evil\u202E</b>.exe.crdownload", 1);
    env.rename("<b>evil\u202E</b>.exe.crdownload", "<b>evil\u202E</b>.exe");
    for (const p of deps.pushed) { expect(p.privacy).toBe("private"); expect(checkInput(p)).toEqual([]); }
  });
});
