/** Dừng khẩn cấp ở tận helper: C# thật với Win32 giả. Mỗi trường hợp dùng một helper riêng vì sau khi dừng helper không nhận chuột/phím nữa. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { textArg } from "../../src/main/cu/helper";
import { startSim, type Sim } from "./helper-sim";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe.skipIf(process.platform !== "win32")("helper: dừng ngay cả khi đang bận", () => {
  let s: Sim; let events: string[];
  beforeEach(async () => { s = await startSim(); events = []; s.h.onEvent?.((e) => events.push(e)); await s.h.call("mark"); await s.log(); }, 60_000);
  afterEach(async () => { await s?.close(); });
  const tapEsc = async (hold = 60) => { await s.set("btn", 27); await sleep(hold); await s.set("btn", 0); };

  // Đo tới PHÍM CUỐI chứ không tới lúc lệnh `text` trả lời: lần đầu một lệnh ném lỗi, PowerShell nạp bộ máy xử lý lỗi mất 40-120 ms, trên máy bận hơn 1 s, trong khi chữ đã ngừng từ lâu.
  it("dừng giữa lúc gõ 4000 ký tự: chữ ngừng ngay, không gõ nốt phần còn lại", async () => {
    await s.set("tell", 1); const p = s.h.call("text", [textArg("x".repeat(4000))], 30_000);
    await vi.waitFor(() => expect(events).toContain("go"), { timeout: 10_000, interval: 5 }); await sleep(100); const t0 = Date.now(); s.h.halt!();
    expect((await p).ok).toBe(false); const { keys } = await s.log(); expect(keys.at(-1)!.t - t0).toBeLessThan(400);
    const n = keys.filter((k) => !k.up).length; expect(n).toBeGreaterThan(0); expect(n).toBeLessThan(2500);
  }, 20_000);

  it("dừng giữa lúc kéo và đang giữ phím: nhả nút chuột, nhả phím, không còn cú di chuột nào sau đó", async () => {
    await s.h.call("move", [100, 300]); await s.h.call("kdown", ["17"]); const p = s.h.call("drag", [100, 300, 1000, 300, "l", "16"], 20_000); await sleep(250); s.h.halt!();
    expect((await p).ok).toBe(false); const l = await s.log();
    expect(l.mouse.at(-1)!.k).toBe("Ul"); expect(l.mouse.filter((e) => e.k === "Dl")).toHaveLength(1);
    for (const vk of [16, 17]) expect(l.keys.filter((k) => k.vk === vk).at(-1), `phím ${vk}`).toMatchObject({ up: true });
    expect((await s.h.call("click", [50, 50, "l", 1, "-"])).ok).toBe(false); expect((await s.h.call("keys", ["13"])).ok).toBe(false);
    const after = await s.log(); expect(after.mouse).toEqual([]); expect(after.keys).toEqual([]);
  }, 20_000);

  it("Esc hai lần liền: báo ngay kể cả khi helper đang chạy một lệnh dài, và chặn mọi chuột/phím tiếp theo", async () => {
    await tapEsc(); await sleep(120); await tapEsc(); await sleep(80); expect(events).toEqual(["escape"]);
    expect((await s.h.call("click", [50, 50, "l", 1, "-"])).ok).toBe(false); expect((await s.log()).mouse).toEqual([]);
  }, 20_000);

  it("Esc một lần, hoặc hai lần cách nhau lâu, hoặc giữ lì phím Esc: KHÔNG dừng", async () => {
    await tapEsc(); await sleep(900); await tapEsc(); await sleep(900); await tapEsc(700); await sleep(60); expect(events).toEqual([]);
    expect((await s.h.call("click", [50, 50, "l", 1, "-"])).ok).toBe(true);
  }, 20_000);

  it("trợ lý tự nhấn Esc hai lần (đóng hộp thoại): không tự dừng chính mình", async () => {
    await s.h.call("keys", ["27"]); await s.h.call("keys", ["27"]); await s.h.call("kdown", ["27"]); await sleep(60); await s.h.call("kup", ["27"]); await s.h.call("keys", ["27"]); await sleep(100);
    expect(events).toEqual([]); expect((await s.h.call("click", [50, 50, "l", 1, "-"])).ok).toBe(true);
  }, 20_000);

  it("unstick: chỉ nhả những gì Windows còn coi là đang nhấn, không nhấn thêm gì", async () => {
    await s.set("btn", 1); await s.h.call("kdown", ["17"]); await s.h.call("kdown", ["87"]); await s.log(); expect(await s.h.call("unstick", ["87"])).toMatchObject({ ok: true, n: 3 });
    const l = await s.log(); expect(l.mouse.map((e) => e.k)).toEqual(["Ul"]); expect(l.keys.every((k) => k.up)).toBe(true); expect(l.keys.map((k) => k.vk).sort((a, b) => a - b)).toEqual([17, 87]);
    await s.set("btn", 0); expect(await s.h.call("unstick", ["-"])).toMatchObject({ ok: true, n: 0 });
  }, 20_000);

  it("Agent Island chết đột ngột lúc helper đang kẹt trong một lệnh dài: helper tự thoát trong vài giây, không mồ côi", async () => {
    void s.h.call("hold", ["17", 9000], 20_000).catch(() => undefined); await sleep(150); expect(await s.hangUp()).toBeLessThan(5000);
  }, 20_000);
});
