import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Gợi ý nhận dạng từ ứng dụng người dùng thật sự mở (lịch sử Launcher + mở bằng giọng), đọc-chỉ, không ghi đĩa. */
const env = vi.hoisted(() => ({ dir: "", frecency: true, apps: [] as Array<{ name: string; path: string }> }));
vi.mock("../../src/main/paths", () => ({ get DATA_DIR() { return env.dir; } }));
vi.mock("../../src/main/app/context", () => ({ ctx: { get settings() { return { features: { lnc: { frecency: env.frecency } } }; } }, launcherIndex: { get apps() { return env.apps; } } }));
vi.mock("../../src/main/cu/apps", () => ({ BUILTIN_APPS: [] }));

const ZALO = { name: "Zalo", path: "C:\\Menu\\Zalo.lnk" };
const FIGMA = { name: "Figma", path: "C:\\Menu\\Figma.lnk" };
const PS = { name: "Windows PowerShell", path: "C:\\Menu\\Windows PowerShell.lnk" };
const usage = (items: Array<[string, number]>) => writeFileSync(join(env.dir, "launcher-usage.json"), JSON.stringify({ v: 1, items: Object.fromEntries(items.map(([p, n]) => [`app:${p.toLowerCase()}`, [n, Date.now()]])) }));

async function load() {
  // Lịch sử được đọc nền: đợi đúng lượt đọc đó xong (ngủ một quãng cố định thì máy bận là hụt).
  const reads = vi.spyOn((await import("../../src/core/lnc-frecency")).Frecency.prototype, "load");
  const m = await import("../../src/main/app/voice-apps");
  m.usedAppVocab();
  await Promise.all(reads.mock.results.map((r) => r.value));
  return m;
}

beforeEach(() => { vi.resetModules(); env.dir = mkdtempSync(join(tmpdir(), "voice-vocab-")); env.frecency = true; env.apps = [ZALO, FIGMA, PS, { name: "Excel", path: "C:\\Menu\\Excel.lnk" }]; });
afterEach(() => rmSync(env.dir, { recursive: true, force: true }));

describe("usedAppVocab", () => {
  it("xếp theo mức dùng, bỏ ứng dụng chưa dùng và ứng dụng dòng lệnh, không ghi gì ra đĩa", async () => {
    usage([[ZALO.path, 2], [FIGMA.path, 9], [PS.path, 50]]);
    const m = await load();
    expect(m.usedAppVocab().map((x) => x.text)).toEqual(["Figma", "Zalo"]);
    expect(readdirSync(env.dir)).toEqual(["launcher-usage.json"]);
  });
  it("chỉ mục launcher chưa dựng → lấy tên từ lối tắt", async () => {
    usage([[FIGMA.path, 3]]);
    env.apps = [];
    expect((await load()).usedAppVocab().map((x) => x.text)).toEqual(["Figma"]);
  });
  it("người dùng tắt lịch sử mở của Launcher → không đọc lịch sử; mở bằng giọng trong phiên vẫn nhớ", async () => {
    usage([[FIGMA.path, 9]]);
    env.frecency = false;
    const m = await load();
    expect(m.usedAppVocab()).toEqual([]);
    m.noteAppOpened("Zalo");
    expect(m.usedAppVocab().map((x) => x.text)).toEqual(["Zalo"]);
  });
  it("giới hạn số tên để gợi ý ngắn", async () => {
    env.apps = Array.from({ length: 12 }, (_, i) => ({ name: `App so ${i}`, path: `C:\\Menu\\a${i}.lnk` }));
    usage(env.apps.map((a, i) => [a.path, i + 1]));
    expect((await load()).usedAppVocab()).toHaveLength(4);
  });
});
