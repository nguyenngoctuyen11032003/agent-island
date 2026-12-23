import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { dispositionName, Shelf, SHARE_LIFETIME_MS } from "../src/main/shelf";

let dir = "";
let shelf: Shelf;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "shelf-")); shelf = new Shelf(join(dir, "shelf.json"), () => "127.0.0.1"); });
// Xoá bất đồng bộ: trên Node 20/Windows tệp vừa tải còn bị giữ ~100 ms; rmSync thử lại sẽ chặn event loop nên tệp không bao giờ kịp đóng.
afterEach(async () => { shelf.stop(); await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); });
const file = (name: string, content = "hello") => { const p = join(dir, name); writeFileSync(p, content); return p; };

describe("kệ", () => {
  it("thêm tệp/thư mục, bỏ qua trùng, đường dẫn tương đối hoặc không tồn tại", async () => {
    const a = file("a.txt");
    mkdirSync(join(dir, "sub"));
    const r = await shelf.add([a, a, "relative.txt", join(dir, "nope.txt"), join(dir, "sub")]);
    expect(r.added.map((i) => i.name).sort()).toEqual(["a.txt", "sub"]);
    expect(r.skipped.map((s) => s.reason).sort()).toEqual(["duplicate", "invalid", "missing"]);
    expect(shelf.list().find((i) => i.name === "sub")!.dir).toBe(true);
  });
  it("lưu qua lần mở lại; tệp bị xóa được đánh dấu missing", async () => {
    const a = file("a.txt");
    await shelf.add([a]);
    rmSync(a);
    const again = new Shelf(join(dir, "shelf.json"));
    expect(again.list()).toHaveLength(1);
    expect(again.list()[0]!.missing).toBe(true);
  });
  it("giới hạn 50 mục; remove/clear", async () => {
    const paths = Array.from({ length: 60 }, (_, i) => file(`f${i}.txt`));
    await shelf.add(paths);
    expect(shelf.list()).toHaveLength(50);
    shelf.remove(shelf.list()[0]!.id);
    expect(shelf.list()).toHaveLength(49);
    shelf.clear();
    expect(shelf.list()).toHaveLength(0);
  });
  it("tên tải về an toàn", async () => {
    expect(dispositionName('a"b;c.txt')).toContain('filename="a_b_c.txt"');
    expect(dispositionName("Báo cáo.pdf")).toContain("filename*=UTF-8''B%C3%A1o%20c%C3%A1o.pdf");
    expect(dispositionName("x\r\nSet-Cookie: a=b")).not.toMatch(/[\r\n]/);
  });
});

describe("chia sẻ cho điện thoại (HTTP thật)", () => {
  it("trang + tải về đúng nội dung; liên kết 10 phút", async () => {
    await shelf.add([file("báo cáo.txt", "nội dung")]);
    const info = await shelf.share(shelf.list()[0]!.id);
    expect(info.expiresAt - Date.now()).toBeLessThanOrEqual(SHARE_LIFETIME_MS);
    expect(info.qr.startsWith("<svg")).toBe(true);
    const page = await (await fetch(info.url)).text();
    expect(page).toContain("báo cáo.txt");
    const dl = await fetch(info.url + "/download");
    expect(dl.status).toBe(200);
    expect(await dl.text()).toBe("nội dung");
    expect(dl.headers.get("content-disposition")).toContain("attachment");
  });
  it("hệ điều hành báo lỗi nhận kết nối nhiều lần: không thành lỗi chưa bắt, liên kết vẫn tải được", async () => {
    await shelf.add([file("a.txt", "A")]);
    const info = await shelf.share(shelf.list()[0]!.id);
    const port = Number(new URL(info.url).port);
    const srv = (process as unknown as { _getActiveHandles(): Array<import("node:net").Server> })._getActiveHandles()
      .find((s) => typeof s?.address === "function" && s.listening && (s.address() as { port?: number } | null)?.port === port)!;
    const boom = () => srv.emit("error", Object.assign(new Error("accept EMFILE"), { code: "EMFILE" }));
    expect(boom).not.toThrow();
    expect(boom).not.toThrow();
    expect(await (await fetch(info.url + "/download")).text()).toBe("A");
  });
  it("ký tự đặc biệt trong tên bị thoát trong trang (không XSS)", async () => {
    await shelf.add([file("a&b'c&lt;.txt")]);
    const info = await shelf.share(shelf.list()[0]!.id);
    const page = await (await fetch(info.url)).text();
    expect(page).toContain("a&amp;b&#39;c&amp;lt;.txt");
    expect(page).not.toContain("a&b'c");
  });
  it("sai token 404; thư mục không gửi được; xóa mục thì liên kết chết và máy chủ đóng", async () => {
    mkdirSync(join(dir, "d"));
    await shelf.add([join(dir, "d"), file("a.txt")]);
    const [aItem, dItem] = [shelf.list().find((i) => i.name === "a.txt")!, shelf.list().find((i) => i.name === "d")!];
    await expect(shelf.share(dItem.id)).rejects.toThrow();
    const info = await shelf.share(aItem.id);
    expect((await fetch(new URL(info.url).origin + "/s/wrongtoken0000000000")).status).toBe(404);
    expect((await fetch(info.url, { method: "POST" })).status).toBe(405);
    shelf.remove(aItem.id);
    expect(shelf.activeShares).toBe(0);
    await expect(fetch(info.url)).rejects.toThrow();
  });
  it("tệp bị xóa sau khi chia sẻ thì trả 410, không lộ đường dẫn", async () => {
    const p = file("gone.txt");
    await shelf.add([p]);
    const info = await shelf.share(shelf.list()[0]!.id);
    rmSync(p);
    const r = await fetch(info.url + "/download");
    expect(r.status).toBe(410);
    expect(await r.text()).not.toContain(dir);
  });
});
