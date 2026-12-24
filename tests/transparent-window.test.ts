import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { keepTransparent } from "../src/main/transparent-window";

const fake = (destroyed = false) => {
  const colors: string[] = [];
  let load: (() => void) | undefined;
  return {
    colors,
    finish: () => load?.(),
    win: { isDestroyed: () => destroyed, setBackgroundColor: (c: string) => { colors.push(c); }, webContents: { on: (_e: string, cb: () => void) => { load = cb; } } } as unknown as Parameters<typeof keepTransparent>[0],
  };
};

const sources = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? sources(p) : p.endsWith(".ts") ? [p] : []; });

describe("cửa sổ trong suốt", () => {
  it("nạp xong trang thì đổi màu nền rồi trả về trong suốt (chỉ đặt lại màu cũ là vô tác dụng)", () => {
    const f = fake();
    keepTransparent(f.win);
    expect(f.colors).toEqual([]);
    f.finish();
    expect(f.colors).toEqual(["#ff000000", "#00000000"]);
  });

  it("cửa sổ đã hủy thì không đụng tới", () => {
    const f = fake(true);
    keepTransparent(f.win);
    f.finish();
    expect(f.colors).toEqual([]);
  });

  it("mọi tệp tạo cửa sổ transparent đều gọi keepTransparent", () => {
    const missing = sources(join(__dirname, "../src/main")).filter((p) => { const s = readFileSync(p, "utf8"); return /transparent: true/.test(s) && !/keepTransparent\(/.test(s); });
    expect(missing).toEqual([]);
  });
});
