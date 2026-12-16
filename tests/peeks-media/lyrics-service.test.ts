import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLyricsService, type LyricsDeps } from "../../src/main/modules/lyrics";

const rec = { id: 7, trackName: "Hello", artistName: "Adele", albumName: "25", duration: 295, instrumental: false, plainLyrics: "Hello", syncedLyrics: "[00:01.00]Hello\n[00:05.00]It's me" };
const json = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(status === 200 ? JSON.stringify(body) : "{}", { status, headers });

let dir = "";
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); dir = ""; });

function svc(fetchImpl: (url: string, init?: RequestInit) => Promise<Response>, over: Partial<LyricsDeps> = {}) {
  dir = mkdtempSync(join(tmpdir(), "ai-lyrics-"));
  const f = vi.fn(fetchImpl);
  let now = 1_000_000;
  const s = createLyricsService({ fetch: f as unknown as typeof fetch, dir, now: () => now, allowed: () => "ok", cacheDays: () => 30, ...over });
  return { s, f, tick: (ms: number) => { now += ms; } };
}

describe("lyrics service", () => {
  it("chưa đồng ý / module tắt → không gọi mạng", async () => {
    const { s, f } = svc(async () => json(200, rec), { allowed: () => "consent" });
    expect(await s.get("Hello", "Adele", 295)).toEqual({ status: "consent" });
    expect(f).not.toHaveBeenCalled();
  });
  it("chỉ gửi tên bài, nghệ sĩ (đã chuẩn hóa), thời lượng; UA không định danh người dùng; trả dòng đã parse", async () => {
    const { s, f } = svc(async () => json(200, rec));
    const r = await s.get("Adele - Hello (Official Music Video)", "AdeleVEVO", 295.4);
    expect(r.status).toBe("ok");
    expect(r.lines?.map((l) => l.text)).toEqual(["Hello", "It's me"]);
    const url = new URL(f.mock.calls[0]![0]);
    expect(url.origin + url.pathname).toBe("https://lrclib.net/api/get");
    expect([...url.searchParams.keys()].sort()).toEqual(["artist_name", "duration", "track_name"]);
    expect(url.searchParams.get("track_name")).toBe("Hello");
    expect(url.searchParams.get("artist_name")).toBe("Adele");
    expect(url.searchParams.get("duration")).toBe("295");
    const ua = (f.mock.calls[0]![1]!.headers as Record<string, string>)["User-Agent"];
    expect(ua).toMatch(/^AgentIsland\//);
  });
  it("cache đĩa: lần hai không gọi mạng; tên file là băm", async () => {
    const { s, f } = svc(async () => json(200, rec));
    await s.get("Hello", "Adele", 295);
    const r = await s.get("hello", "ADELE", 295);
    expect(r).toMatchObject({ status: "ok", cached: true });
    expect(f).toHaveBeenCalledTimes(1);
    const files = readdirSync(dir);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^[a-f0-9]{32}\.json$/);
    expect(readFileSync(join(dir, files[0]!), "utf8")).not.toContain("Adele\"");
  });
  it("404 → thử /api/search và chọn bản khớp", async () => {
    const { s, f } = svc(async (u) => (u.includes("/api/get") ? json(404, null) : json(200, [{ ...rec, id: 1, trackName: "Other" }, rec])));
    const r = await s.get("Hello", "Adele", 295);
    expect(r.status).toBe("ok");
    expect(f).toHaveBeenCalledTimes(2);
    expect(new URL(f.mock.calls[1]![0]).pathname).toBe("/api/search");
  });
  it("không tìm thấy: cache âm 1 ngày rồi thử lại", async () => {
    const { s, f, tick } = svc(async () => json(404, null));
    expect((await s.get("Nope", "X", 100)).status).toBe("notfound");
    expect((await s.get("Nope", "X", 100)).status).toBe("notfound");
    expect(f).toHaveBeenCalledTimes(2);
    tick(25 * 3600_000);
    await s.get("Nope", "X", 100);
    expect(f).toHaveBeenCalledTimes(4);
  });
  it("429 → tôn trọng Retry-After (không gọi lại trong lúc chờ)", async () => {
    const { s, f, tick } = svc(async () => json(429, null, { "retry-after": "30" }));
    expect((await s.get("A", "B", 1)).status).toBe("busy");
    expect((await s.get("C", "D", 1)).status).toBe("busy");
    expect(f).toHaveBeenCalledTimes(1);
    tick(31_000);
    await s.get("C", "D", 1);
    expect(f).toHaveBeenCalledTimes(2);
  });
  it("lỗi mạng / timeout → status error, không ném", async () => {
    const { s } = svc(async () => { const e = new Error("t"); e.name = "TimeoutError"; throw e; });
    expect(await s.get("A", "B", 1)).toEqual({ status: "error", error: "timeout" });
  });
  it("bài không lời, tham số sai, gọi trùng lúc dùng chung một yêu cầu, xóa cache", async () => {
    const { s, f } = svc(async () => json(200, { ...rec, instrumental: true, syncedLyrics: null, plainLyrics: null }));
    const [a, b] = await Promise.all([s.get("Hello", "Adele", 295), s.get("Hello", "Adele", 295)]);
    expect(a.status).toBe("instrumental"); expect(b.status).toBe("instrumental");
    expect(f).toHaveBeenCalledTimes(1);
    expect((await s.get(42, "x", 1)).status).toBe("error");
    expect(await s.clear()).toBe(1);
    expect(readdirSync(dir)).toEqual([]);
  });
});
