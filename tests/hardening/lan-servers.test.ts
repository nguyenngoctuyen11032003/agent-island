import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Server } from "node:http";
import { Shelf } from "../../src/main/shelf";

describe("shelf: chia sẻ đồng thời", () => {
  let dir = "";
  let shelf: Shelf;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "shelf-h-")); shelf = new Shelf(join(dir, "shelf.json"), () => "127.0.0.1"); });
  afterEach(async () => { shelf.stop(); await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); }); // bất đồng bộ: xem tests/shelf.test.ts

  it("hai lần share cùng lúc dùng chung một server (không rò server/cổng)", async () => {
    let listens = 0;
    const orig = Server.prototype.listen;
    Server.prototype.listen = function (this: Server, ...a: unknown[]) { listens++; return (orig as (...x: unknown[]) => Server).apply(this, a); } as typeof orig;
    try {
    const a = join(dir, "a.txt"); writeFileSync(a, "a");
    const b = join(dir, "b.txt"); writeFileSync(b, "b");
    await shelf.add([a, b]);
    const [x, y] = await Promise.all(shelf.list().map((i) => shelf.share(i.id)));
    expect(new URL(x!.url).port).toBe(new URL(y!.url).port);
    // Cả hai liên kết đều dùng được
    expect((await fetch(x!.url + "/download")).status).toBe(200);
    expect((await fetch(y!.url + "/download")).status).toBe(200);
    expect(listens).toBe(1);
    } finally { Server.prototype.listen = orig; }
  });
});
