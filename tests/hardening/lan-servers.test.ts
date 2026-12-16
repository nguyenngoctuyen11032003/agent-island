import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Server } from "node:http";
import type { PermissionView } from "../../src/core/types";
import { PhoneLink } from "../../src/main/phone";
import { Shelf } from "../../src/main/shelf";

const perm: PermissionView = { id: 1, sessionId: "s", tool: "Bash", target: "npm test", detail: "npm test", danger: false, createdAt: 0 };
const broker = { decided: [] as unknown[], list: () => [perm], decide(id: number, d: string) { this.decided.push([id, d]); return true; } };

describe("phone: đầu vào xấu không làm sập tiến trình chính", () => {
  let link: PhoneLink | null = null;
  afterEach(() => { link?.stop(); link = null; });

  it("body JSON hợp lệ nhưng không phải object (null, số, mảng) trả 400, không ném lỗi", async () => {
    const errors: unknown[] = [];
    const onErr = (e: unknown) => errors.push(e);
    process.on("uncaughtException", onErr);
    try {
      link = new PhoneLink(broker, () => true, () => "127.0.0.1");
      const { url } = await link.start();
      for (const body of ["null", "42", "[]", '"x"']) {
        const r = await fetch(url + "/decide", { method: "POST", body });
        expect(r.status, body).toBe(400);
      }
      await new Promise((r) => setTimeout(r, 50));
      expect(errors).toEqual([]);
    } finally {
      process.off("uncaughtException", onErr);
    }
  });

  it("đường dẫn ngoài (traversal, mã hóa %2e) đều 404", async () => {
    link = new PhoneLink(broker, () => true, () => "127.0.0.1");
    const { url } = await link.start();
    const origin = new URL(url).origin;
    const token = new URL(url).pathname.split("/")[2]!;
    for (const p of [`/p/${token}/../../etc/passwd`, `/p/${token}/%2e%2e/x`, `/p/${token}/list/..`]) {
      const r = await fetch(origin + p);
      expect([404, 400], p).toContain(r.status);
    }
  });
});

describe("shelf: chia sẻ đồng thời", () => {
  let dir = "";
  let shelf: Shelf;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "shelf-h-")); shelf = new Shelf(join(dir, "shelf.json"), () => "127.0.0.1"); });
  // stop() đóng kết nối nhưng file đang gửi chỉ đóng ở vòng lặp sự kiện sau. rmSync (kể cả có maxRetries) chạy đồng bộ,
  // chặn vòng lặp nên file không kịp đóng → Windows + Node 20 báo ENOTEMPTY. rm bất đồng bộ có thử lại thì kịp.
  afterEach(async () => { shelf.stop(); await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); });

  it("hai lần share cùng lúc dùng chung một server (không rò server/cổng)", async () => {
    let listens = 0;
    const orig = Server.prototype.listen;
    Server.prototype.listen = function (this: Server, ...a: unknown[]) { listens++; return (orig as (...x: unknown[]) => Server).apply(this, a); } as typeof orig;
    try {
    const a = join(dir, "a.txt"); writeFileSync(a, "a");
    const b = join(dir, "b.txt"); writeFileSync(b, "b");
    shelf.add([a, b]);
    const [x, y] = await Promise.all(shelf.list().map((i) => shelf.share(i.id)));
    expect(new URL(x!.url).port).toBe(new URL(y!.url).port);
    // Cả hai liên kết đều dùng được
    expect((await fetch(x!.url + "/download")).status).toBe(200);
    expect((await fetch(y!.url + "/download")).status).toBe(200);
    expect(listens).toBe(1);
    } finally { Server.prototype.listen = orig; }
  });
});
