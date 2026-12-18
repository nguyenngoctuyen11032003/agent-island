import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { INBOX_CHANNELS } from "../../../src/core/inbox-ipc";

const src = (p: string) => readFileSync(p, "utf8");

describe("hộp thư: nối dismissDigest (qa-loss mục 2)", () => {
  it("mọi kênh trong INBOX_CHANNELS đều có ctx.handle('inbox:<kênh>') ở main (hợp đồng kênh ↔ handler)", () => {
    const f = src("src/main/features/inbox.ts");
    const handled = new Set([...f.matchAll(/ctx\.handle\("inbox:([A-Za-z]+)"/g)].map((m) => m[1]));
    for (const ch of INBOX_CHANNELS) expect(handled.has(ch), ch).toBe(true);
    for (const h of handled) expect((INBOX_CHANNELS as readonly string[]).includes(h!), `handler thừa ${h}`).toBe(true);
    expect(INBOX_CHANNELS).toContain("dismissDigest");
  });

  it("handler gọi svc.dismissDigest, trả 0 khi hộp thư tắt", () => {
    expect(src("src/main/features/inbox.ts")).toMatch(/ctx\.handle\("inbox:dismissDigest", \(\) => svc\(\)\?\.dismissDigest\(\) \?\? 0\)/);
  });

  it("thẻ 'Bạn đã bỏ lỡ': đóng / xem tất cả / đã đọc hết / hoãn đều gọi inbox.dismissDigest rồi ẩn thẻ", () => {
    const t = src("src/renderer/InboxTab.tsx");
    expect(t).toMatch(/const dismissDigest = \(\) => \{ void inbox\.dismissDigest\(\)[^}]*data\.dropDigest\(\); \}/);
    expect(t).toMatch(/const seeAll = [^\n]*dismissDigest\(\)/);
    expect(t).toMatch(/const readAll = \(\) => \{ void inbox\.dismissDigest\(\)/);
    expect(t).toMatch(/const snoozeDigest = \(\) => \{ void inbox\.dismissDigest\(\)/);
    expect(t).toMatch(/onDismiss=\{dismissDigest\}/);
    expect(src("src/renderer/types/inbox.d.ts")).toContain("dismissDigest(): Promise<number>");
  });
});

describe("hộp thư ↔ island: verdict 'show' (qa-loss mục 4) — CỐ Ý chưa nối", () => {
  it("chỉ MỘT chỗ hộp thư phát hoạt động lên island: nhắc lại tin khẩn (đã qua trần ≤3 lời/phút). Thêm đường khác = phải chạy lại tests/qa/loss/loss-storm với arbiter thật", () => {
    const m = src("src/main/modules/inbox.ts");
    expect((m.match(/mctx\.emit\(/g) ?? []).length).toBe(1);
    expect(m).toMatch(/remind: \(v: InboxView\) => \{\s*mctx\.emit\(\{ key: `remind\|\$\{v\.id\}`/);
  });
});
