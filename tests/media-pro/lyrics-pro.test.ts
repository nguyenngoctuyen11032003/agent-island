import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { applyOffset, cacheKey, clampOffset, lineIndexAt, parseLrc } from "../../src/core/lyrics-lrc";
import { createLyricsService, lyricsSources, type LyricsDeps } from "../../src/main/modules/lyrics";

const LINES = [{ t: 1, text: "một" }, { t: 5, text: "hai" }, { t: 9.5, text: "ba" }];

describe("applyOffset", () => {
  it("dương = muộn hơn, âm = sớm hơn; không sửa đầu vào", () => {
    const src = LINES.map((l) => ({ ...l }));
    expect(applyOffset(src, 500).map((l) => l.t)).toEqual([1.5, 5.5, 10]);
    expect(applyOffset(src, -500).map((l) => l.t)).toEqual([0.5, 4.5, 9]);
    expect(src).toEqual(LINES);
  });
  it("0 → bản sao y nguyên; mốc không âm; giữ thứ tự và lời", () => {
    expect(applyOffset(LINES, 0)).toEqual(LINES);
    expect(applyOffset(LINES, 0)).not.toBe(LINES);
    const early = applyOffset(LINES, -3000);
    expect(early.map((l) => l.t)).toEqual([0, 2, 6.5]);
    expect(early.map((l) => l.text)).toEqual(["một", "hai", "ba"]);
  });
  it("kẹp ±10000 ms, giá trị lạ → 0, dòng trùng mốc giữ thứ tự ban đầu", () => {
    expect(applyOffset(LINES, 99999)[0]!.t).toBe(11);
    expect(applyOffset(LINES, -99999)[2]!.t).toBe(0);
    expect(clampOffset(Infinity)).toBe(0);
    expect(clampOffset("abc")).toBe(0);
    expect(clampOffset(123.6)).toBe(124);
    expect(clampOffset(-20000)).toBe(-10000);
    const tie = applyOffset([{ t: 0.2, text: "a" }, { t: 0.4, text: "b" }, { t: 5, text: "c" }], -1000);
    expect(tie.map((l) => l.text)).toEqual(["a", "b", "c"]);
  });
  it("ăn khớp lineIndexAt: lệch +1 s thì dòng 1 chỉ sáng từ giây thứ 2", () => {
    const sh = applyOffset(LINES, 1000);
    expect(lineIndexAt(LINES, 1.5)).toBe(0);
    expect(lineIndexAt(sh, 1.5)).toBe(-1);
    expect(lineIndexAt(sh, 2.0)).toBe(0);
  });
  it("làm việc trên kết quả parseLrc", () => {
    const l = parseLrc("[00:01.00]a\n[00:02.50]b").lines;
    expect(applyOffset(l, -1000).map((x) => x.t)).toEqual([0, 1.5]);
  });
});

describe("lyricsSources: trung thực, chỉ LRCLIB", () => {
  it("đúng một nguồn LRCLIB, nêu rõ không tự tải từ nguồn khác", () => {
    const s = lyricsSources();
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ id: "lrclib", name: "LRCLIB", url: "https://lrclib.net", enabled: true });
    expect(s[0]!.license).toMatch(/người đóng góp/);
    expect(s[0]!.license).toMatch(/Không tự tải lời từ nguồn khác/);
    expect(lyricsSources(false)[0]!.enabled).toBe(false);
  });
});

const rec = { id: 7, trackName: "Hello", artistName: "Adele", duration: 295, instrumental: false, plainLyrics: "Hello", syncedLyrics: "[00:01.00]Hello\n[00:05.00]It's me" };
const ok = () => new Response(JSON.stringify(rec), { status: 200 });
let dir = "";
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); dir = ""; });
function svc(over: Partial<LyricsDeps> = {}, f: () => Promise<Response> = async () => ok()) {
  dir = mkdtempSync(join(tmpdir(), "ai-lyrics-pro-"));
  const fx = vi.fn(f);
  let now = 100 * 86400_000;
  const s = createLyricsService({ fetch: fx as unknown as typeof fetch, dir, now: () => now, allowed: () => "ok", cacheDays: () => 30, ...over });
  return { s, fx, tick: (ms: number) => { now += ms; }, now: () => now };
}

describe("dịch vụ lời: offset, expandedOnly, dọn cache", () => {
  it("kết quả có lời mang expandedOnly + key bài; khớp cacheKey", async () => {
    const { s } = svc();
    const r = await s.get("Hello", "Adele", 295);
    expect(r.status).toBe("ok");
    expect(r.expandedOnly).toBe(true);
    expect(r.key).toBe(cacheKey("Hello", "Adele", 295));
    expect(r.key).toBe(s.trackKey("Hello", "Adele", 295));
    expect(r.offsetMs).toBeUndefined();
    expect(r.lines!.map((l) => l.t)).toEqual([1, 5]);
  });
  it("offsetFor(trackKey) được áp vào lines, cache đĩa vẫn là bản gốc", async () => {
    const offs: Record<string, number> = {};
    const { s, fx } = svc({ offsetFor: (k) => offs[k] ?? 0 });
    const key = cacheKey("Hello", "Adele", 295);
    offs[key] = 2000;
    const r1 = await s.get("Hello", "Adele", 295);
    expect(r1.lines!.map((l) => l.t)).toEqual([3, 7]);
    expect(r1.offsetMs).toBe(2000);
    offs[key] = -500;
    const r2 = await s.get("Hello", "Adele", 295);
    expect(r2.cached).toBe(true);
    expect(r2.lines!.map((l) => l.t)).toEqual([0.5, 4.5]);
    expect(fx).toHaveBeenCalledTimes(1);
    offs[key] = 0;
    expect((await s.get("Hello", "Adele", 295)).lines!.map((l) => l.t)).toEqual([1, 5]);
  });
  it("offsetFor ném lỗi hoặc trả rác → coi như 0, không làm hỏng kết quả", async () => {
    const a = svc({ offsetFor: () => { throw new Error("x"); } });
    expect((await a.s.get("Hello", "Adele", 295)).lines!.map((l) => l.t)).toEqual([1, 5]);
    const b = svc({ offsetFor: () => NaN });
    expect((await b.s.get("Hello", "Adele", 295)).status).toBe("ok");
  });
  it("không lời / tắt / chưa đồng ý: không có expandedOnly, không gọi mạng khi chưa được phép", async () => {
    const { s, fx } = svc({ allowed: () => "consent" });
    const r = await s.get("Hello", "Adele", 295);
    expect(r).toEqual({ status: "consent" });
    expect(fx).not.toHaveBeenCalled();
    expect(s.sources()[0]!.enabled).toBe(false);
  });
  it("sources() phản ánh trạng thái bật + đồng ý", () => {
    expect(svc().s.sources()[0]).toMatchObject({ id: "lrclib", enabled: true });
  });
  it("dọn cache quá hạn đúng một lần ở lần tra đầu: bản tìm thấy theo cacheDays, bản trượt theo 24 giờ, tệp hỏng; không đụng tệp lạ", async () => {
    const t = svc();
    mkdirSync(dir, { recursive: true });
    const now = t.now();
    const put = (name: string, body: unknown) => writeFileSync(join(dir, name), typeof body === "string" ? body : JSON.stringify(body));
    const h = (c: string) => c.repeat(32);
    put(`${h("a")}.json`, { v: 1, at: now - 40 * 86400_000, found: true, synced: "[00:01.00]x" }); // quá 30 ngày → xóa
    put(`${h("b")}.json`, { v: 1, at: now - 10 * 86400_000, found: true, synced: "[00:01.00]x" }); // còn hạn → giữ
    put(`${h("c")}.json`, { v: 1, at: now - 2 * 86400_000, found: false }); // trượt quá 24 giờ → xóa
    put(`${h("d")}.json`, { v: 1, at: now - 3600_000, found: false }); // trượt còn hạn → giữ
    put(`${h("e")}.json`, "không phải json"); // hỏng → xóa
    put("ghi-chu.json", "{}"); // không đúng dạng tên cache → giữ
    expect(existsSync(join(dir, `${h("a")}.json`))).toBe(true);
    await t.s.get("Hello", "Adele", 295);
    const left = readdirSync(dir).filter((f) => f !== "ghi-chu.json").sort();
    expect(left).toContain(`${h("b")}.json`);
    expect(left).toContain(`${h("d")}.json`);
    expect(left).not.toContain(`${h("a")}.json`);
    expect(left).not.toContain(`${h("c")}.json`);
    expect(left).not.toContain(`${h("e")}.json`);
    expect(readdirSync(dir)).toContain("ghi-chu.json");
    // Lần tra thứ hai không quét lại (tệp đặt thêm quá hạn vẫn còn).
    put(`${h("f")}.json`, { v: 1, at: 0, found: true });
    await t.s.get("Hello", "Adele", 295);
    expect(readdirSync(dir)).toContain(`${h("f")}.json`);
    // Quét thủ công thì dọn.
    expect(await t.s.sweep()).toBeGreaterThanOrEqual(1);
    expect(readdirSync(dir)).not.toContain(`${h("f")}.json`);
  });
  it("size() đếm tệp và dung lượng; thư mục chưa có → 0", async () => {
    const t = svc();
    expect(await t.s.size()).toEqual({ files: 0, bytes: 0 });
    await t.s.get("Hello", "Adele", 295);
    const z = await t.s.size();
    expect(z.files).toBe(1);
    expect(z.bytes).toBeGreaterThan(10);
  });
});
