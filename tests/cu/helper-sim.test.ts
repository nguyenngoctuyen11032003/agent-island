/** C# thật của helper với Win32 giả (xem helper-sim.ts): không di chuột/gõ phím thật. Chỉ chạy trên Windows. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CURSOR } from "../../src/main/cu/executor";
import { textArg } from "../../src/main/cu/helper";
import { startSim, type Sim } from "./helper-sim";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe.skipIf(process.platform !== "win32")("helper C# với chuột/phím giả", () => {
  let s: Sim;
  beforeAll(async () => { s = await startSim(); }, 60_000);
  afterAll(async () => { await s?.close(); });
  beforeEach(async () => { for (const [k, v] of [["uvx", 0], ["btn", 0], ["lag", 0], ["over", 0], ["fgafter", 0], ["fg", 100], ["mx", 0], ["mw", 1920], ["x", 500], ["y", 500]] as const) await s.set(k, v); await s.h.call("release"); await s.h.call("mark"); await s.log(); });
  const state = () => s.h.call("state");

  // Lỗi cú pháp ở phần đọc điều khiển (UIA) hay phần chụp không làm helper chết: nó chỉ lặng lẽ trả "không rõ", nên phải biên dịch thật ở đây.
  it("mã C# đọc điều khiển và chụp màn hình biên dịch được", async () => { expect(await s.h.call("warm", [], 30_000)).toMatchObject({ ok: true }); }, 40_000);

  describe("người dùng chạm máy", () => {
    it("nhích chuột nhẹ (đụng bàn, vài px, qua lại) KHÔNG phải can thiệp", async () => {
      await sleep(80);
      for (const dx of [3, -4, 9, 14, 0, -12]) { await s.set("x", 500 + dx); expect(await state(), `dx=${dx}`).toMatchObject({ user: false }); await sleep(70); }
      expect((await state()).maybe).toBe(false);
    });
    it("di chuột hẳn đi, hoặc nhấn nút chuột → can thiệp ngay", async () => {
      await s.set("x", 620); expect(await state()).toMatchObject({ user: true });
      await s.set("x", 500); await s.h.call("mark"); expect(await state()).toMatchObject({ user: false });
      await s.set("btn", 1); expect(await state()).toMatchObject({ user: true });
    });
    it("một phím tắt lẻ (vd. gọi trợ lý để nói): chưa rõ rồi tự lắng, không can thiệp", async () => {
      await sleep(80); await s.set("key", 1); expect(await state()).toMatchObject({ user: false, maybe: true });
      await sleep(150); await s.set("key", 1); expect(await state()).toMatchObject({ user: false, maybe: true });
      await sleep(800); expect(await state()).toMatchObject({ user: false, maybe: false });
    });
    it("gõ phím liên tục → can thiệp trong dưới 1 giây", async () => {
      await sleep(80); let t = 0; const t0 = Date.now(); let user = false;
      while (!user && t < 15) { await s.set("key", 1); user = (await state()).user === true; t++; await sleep(100); }
      expect(user).toBe(true); expect(Date.now() - t0).toBeLessThan(1100);
    });
    it("state báo số ms đã ngừng tay (idle) và có đang giữ nút chuột không (down): để biết lúc nào làm tiếp", async () => {
      await s.set("x", 500); await sleep(300);
      const a = await state(); expect(a.idle as number).toBeGreaterThanOrEqual(250); expect(a.down).toBe(false);
      await s.set("btn", 1); expect((await state()).down).toBe(true);
      await s.set("btn", 0); await s.set("key", 1); const b = await state(); expect(b.down).toBe(false); expect(b.idle as number).toBeLessThan(250);
    });
    it("nhấp 'tại con trỏ' sau khi chuột bị nhích nhẹ: vẫn nhấp đúng chỗ trợ lý đã đặt", async () => {
      await s.h.call("move", [700, 400]); await s.set("x", 710); await s.log();
      await s.h.call("click", [CURSOR, CURSOR, "l", 1, "-"]); const down = (await s.log()).mouse.find((e) => e.k === "Dl")!; expect(Math.abs(down.x - 700)).toBeLessThanOrEqual(1);
    });
  });

  it("màn hình bên TRÁI màn hình chính (toạ độ âm): nhấp, nhấn giữ, cuộn, kéo đều tới đúng điểm", async () => {
    await s.set("mx", -1920); await s.set("mw", 3840);
    for (const [cmd, args] of [["click", [-900, 300, "l", 1, "-"]], ["mbtn", [-900, 300, "l", 1]], ["mbtn", [-900, 300, "l", 0]], ["drag", [-900, 300, -800, 350, "l", "-"]]] as const) {
      await s.set("x", 500); await s.h.call("mark"); await s.log(); await s.h.call(cmd, args as never);
      const e = (await s.log()).mouse.find((q) => q.k === "Dl" || q.k === "Ul")!; expect(Math.abs(e.x + 900), `${cmd} ${JSON.stringify(args)}`).toBeLessThanOrEqual(1); expect(Math.abs(e.y - 300)).toBeLessThanOrEqual(1);
    }
    await s.set("x", 500); await s.h.call("mark"); await s.log(); await s.h.call("wheel", [-900, 300, 0, 1, "-"]); expect((await s.log()).mouse[0]).toMatchObject({ k: "m" });
  });

  describe("bút vẽ", () => {
    const path = (n: number, dt = 8) => Array.from({ length: n }, (_, i) => `${300 + i * 9},${300 + i * 4},${dt}`).join(";");
    it("nhấn đúng điểm đầu, di qua mọi điểm theo nhịp, nhả ở điểm cuối", async () => {
      expect(await s.h.call("pdown", [291, 296, 0])).toMatchObject({ ok: true, hwnd: 100 });
      expect(await s.h.call("pmove", [path(12)])).toMatchObject({ ok: true, user: false }); expect((await s.h.call("pup")).ok).toBe(true);
      const { mouse } = await s.log(); const d = mouse.findIndex((e) => e.k === "Dl"), u = mouse.findIndex((e) => e.k === "Ul");
      expect(Math.abs(mouse[d]!.x - 291)).toBeLessThanOrEqual(1); const mv = mouse.slice(d + 1, u).filter((e) => e.k === "m" || e.k === "s"); expect(mv).toHaveLength(12);
      mv.forEach((e, i) => { expect(Math.abs(e.x - (300 + i * 9))).toBeLessThanOrEqual(1); expect(Math.abs(e.y - (300 + i * 4))).toBeLessThanOrEqual(1); });
      const dur = mv.at(-1)!.t - mv[0]!.t; expect(dur).toBeGreaterThanOrEqual(80); expect(dur).toBeLessThan(170); // 11 × 8 ms
      expect(Math.abs(mouse[u]!.x - 399)).toBeLessThanOrEqual(1);
    });
    it("Windows báo vị trí con trỏ TRỄ một nhịp: không nhận nhầm là người dùng giành chuột", async () => {
      await s.set("lag", 12); await s.h.call("pdown", [291, 296, 0]);
      for (let k = 0; k < 3; k++) expect(await s.h.call("pmove", [path(12)]), `lượt ${k}`).toMatchObject({ user: false });
      await s.h.call("pup");
    });
    it("bàn rung nhẹ giữa nét: vẽ tiếp; người dùng kéo chuột đi: NHẢ nút ngay và báo", async () => {
      await s.h.call("move", [291, 296]); await s.log(); // chuột đã ở điểm đầu: chỉ đếm cú di của nét vẽ
      await s.h.call("pdown", [291, 296, 0]); await s.set("uvx", 60); expect(await s.h.call("pmove", [path(12)])).toMatchObject({ user: false });
      await s.set("uvx", 900); const r = await s.h.call("pmove", [path(40)]); expect(r).toMatchObject({ ok: true, user: true });
      const { mouse } = await s.log(); expect(mouse.at(-1)!.k).toBe("Ul"); expect(mouse.filter((e) => e.k === "m").length).toBeLessThan(45);
    });
    it("release giữa nét nhả nút; pmove khi không cầm bút không làm gì", async () => {
      await s.h.call("pdown", [291, 296, 0]); await s.h.call("release"); expect((await s.log()).mouse.at(-1)!.k).toBe("Ul");
      expect(await s.h.call("pmove", [path(3)])).toMatchObject({ ok: false, why: "pen-up" }); expect((await s.log()).mouse).toEqual([]);
    });
    it("điểm nằm trên cửa sổ KHÁC, hoặc cửa sổ trước nhất đã đổi: không nhấn, không di chuột", async () => {
      await s.set("over", 222); expect(await s.h.call("pdown", [291, 296, 0])).toMatchObject({ ok: false, why: "other-window" });
      await s.set("over", 0); await s.set("fg", 333); expect(await s.h.call("pdown", [291, 296, 100])).toMatchObject({ ok: false, why: "focus-changed" });
      expect((await s.log()).mouse).toEqual([]);
    });
  });

  it("gõ tiếng Việt có dấu và emoji: đúng từng đơn vị UTF-16, đủ nhấn và nhả", async () => {
    const t = "Vẽ con mèo rất đẹp – ưỡn ẹo 🐱"; await s.h.call("text", [textArg(t)]); const { keys } = await s.log();
    expect(String.fromCharCode(...keys.filter((k) => !k.up).map((k) => k.scan))).toBe(t); expect(keys.filter((k) => k.up)).toHaveLength(t.length); expect(keys.every((k) => k.vk === 0)).toBe(true);
  });
  it("cửa sổ khác bật lên giữa lúc gõ: DỪNG gõ, báo số ký tự đã gõ (không gõ phần còn lại vào cửa sổ lạ)", async () => {
    await s.set("fgnext", 777); await s.set("fgafter", 2);
    const r = await s.h.call("text", [textArg("x".repeat(400))]); expect(r).toMatchObject({ ok: false, why: "focus-changed", sent: 32 }); expect((await s.log()).keys.filter((k) => !k.up)).toHaveLength(32);
  });
  it("raise: cửa sổ đã ở trước thì không gửi phím nào; cửa sổ khác thì Alt được che để không mở menu", async () => {
    await s.h.call("raise", [100]); expect((await s.log()).keys).toEqual([]);
    expect((await s.h.call("raise", [200])).ok).toBe(true); const vk = (await s.log()).keys.map((k) => `${k.vk}${k.up ? "u" : "d"}`); expect(vk).toEqual(["18d", "232d", "232u", "18u"]);
  });
  // Đo giờ thật nên máy bận (cả bộ test chạy song song) làm một lượt kéo chậm như thiếu timeBeginPeriod. Lấy lượt NHANH NHẤT trong nhiều lượt: tải chỉ làm chậm thêm,
  // còn helper mất đồng hồ 1 ms thì không lượt nào xuống nổi 900 (90 bước × 15,6 ms = 1,4 s).
  it("kéo 900 px không bị đồng hồ 15,6 ms của Windows kéo dài", async () => {
    let best = Infinity;
    for (const t0 = Date.now(); best >= 900 && Date.now() - t0 < 90_000; await sleep(best >= 900 ? 1000 : 0)) {
      await s.set("x", 500); await s.set("y", 500); await s.h.call("mark"); await s.log();
      await s.h.call("drag", [100, 300, 1000, 300, "l", "-"]); const { mouse } = await s.log(); const d = mouse.find((e) => e.k === "Dl")!, u = mouse.find((e) => e.k === "Ul")!; best = Math.min(best, u.t - d.t);
    }
    expect(best).toBeLessThan(900);
  }, 120_000);
});
