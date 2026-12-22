import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EXE, keys, makeService, serve, signed, startFeed, v2Manifest, type Feed } from "./v2-helpers";

/** rv8: bấm "Cài đặt" hai lần liền (hộp thoại xác nhận + băm lại tệp hàng trăm MB mất vài giây) không được chạy trình cài hai lần. */

let f: Feed;
let dir = "";
beforeEach(async () => { f = await startFeed(); dir = mkdtempSync(join(tmpdir(), "ai-rv8-")); });
afterEach(async () => { await f.close(); await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); });

describe("install(): chống gọi chồng", () => {
  const k = keys();
  it("hai install() đồng thời → trình cài chạy đúng MỘT lần, app thoát đúng MỘT lần", async () => {
    serve(f, signed(k, v2Manifest(`${f.base}${EXE}`)));
    let asked = 0;
    const h = makeService(f, dir, { publicKey: k.raw, beforeInstall: async () => { asked++; await new Promise((r) => setTimeout(r, 30)); return true; } });
    await h.s.check(); await h.s.download();
    const [a, b] = await Promise.all([h.s.install(), h.s.install()]);
    expect(asked).toBe(1);
    expect(h.launched).toHaveLength(1);
    expect(h.quits()).toBe(1);
    expect([a.state, b.state]).toContain("installing");
  });
  it("người dùng hủy hộp thoại → không kẹt busy: bấm lại vẫn cài được", async () => {
    serve(f, signed(k, v2Manifest(`${f.base}${EXE}`)));
    let answer = false;
    const h = makeService(f, dir, { publicKey: k.raw, beforeInstall: () => answer });
    await h.s.check(); await h.s.download();
    expect(await h.s.install()).toMatchObject({ state: "ready" });
    answer = true;
    expect(await h.s.install()).toMatchObject({ state: "installing" });
    expect(h.launched).toHaveLength(1);
  });
  it("trình cài mở lỗi → báo launch-failed và không kẹt busy (kiểm tra lại được)", async () => {
    serve(f, signed(k, v2Manifest(`${f.base}${EXE}`)));
    const h = makeService(f, dir, { publicKey: k.raw, launchInstaller: () => { throw new Error("EACCES"); } });
    await h.s.check(); await h.s.download();
    expect(await h.s.install()).toMatchObject({ state: "error", code: "launch-failed" });
    expect(h.quits()).toBe(0);
    expect(await h.s.check()).toMatchObject({ state: "available" });
  });
});
