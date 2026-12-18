import { describe, expect, it } from "vitest";
import { createHotkeyRegistry, suggestAccelerators, type GlobalShortcutLike, type HotkeySpec } from "../../src/core/hotkey-registry";
import { decideToggle } from "../../src/core/pin-policy";

/** globalShortcut giả: nhớ phím đã đăng ký, có thể giả lập "ứng dụng khác đang chiếm" và "bị gỡ từ bên ngoài". */
function fakeGs(taken: string[] = []) {
  const reg = new Map<string, () => void>();
  const calls: string[] = [];
  const gs: GlobalShortcutLike = {
    register(a, cb) { calls.push(`reg ${a}`); if (taken.includes(a)) return false; reg.set(a, cb); return true; },
    unregister(a) { calls.push(`unreg ${a}`); reg.delete(a); },
    isRegistered: (a) => reg.has(a),
  };
  return { gs, reg, calls, press: (a: string) => reg.get(a)?.() };
}

const spec = (id: string, accelerator: string, run: () => void = () => {}, over: Partial<HotkeySpec> = {}): HotkeySpec => ({ id, accelerator, enabled: true, run, ...over });

describe("hotkey-registry", () => {
  it("đăng ký, nhấn gọi đúng hàm xử lý", () => {
    const f = fakeGs(); let n = 0; let t = 0;
    const r = createHotkeyRegistry({ gs: f.gs, now: () => t });
    r.sync([spec("hotkey", "CommandOrControl+Alt+K", () => { n++; })]);
    expect(r.status()).toEqual([{ id: "hotkey", accelerator: "CommandOrControl+Alt+K", state: "registered" }]);
    f.press("CommandOrControl+Alt+K");
    expect(n).toBe(1);
  });

  it("đổi phím áp dụng ngay: gỡ phím cũ, đăng ký phím mới, phím không đổi giữ nguyên", () => {
    const f = fakeGs(); let t = 0;
    const r = createHotkeyRegistry({ gs: f.gs, now: () => t });
    r.sync([spec("a", "CommandOrControl+Alt+K"), spec("b", "CommandOrControl+Alt+G")]);
    f.calls.length = 0;
    r.sync([spec("a", "CommandOrControl+Alt+J"), spec("b", "CommandOrControl+Alt+G")]);
    expect(f.calls).toEqual(["unreg CommandOrControl+Alt+K", "reg CommandOrControl+Alt+J"]);
    expect(f.reg.has("CommandOrControl+Alt+K")).toBe(false);
    expect(f.reg.has("CommandOrControl+Alt+J")).toBe(true);
  });

  it("thay hàm xử lý mới nhất mà không đăng ký lại (không có trạng thái cũ trong closure)", () => {
    const f = fakeGs(); let t = 0; const seen: string[] = [];
    const r = createHotkeyRegistry({ gs: f.gs, now: () => t });
    r.sync([spec("a", "CommandOrControl+Alt+K", () => seen.push("cũ"))]);
    r.sync([spec("a", "CommandOrControl+Alt+K", () => seen.push("mới"))]);
    f.press("CommandOrControl+Alt+K");
    expect(seen).toEqual(["mới"]);
  });

  it("tắt chức năng thì gỡ phím; bật lại thì đăng ký lại", () => {
    const f = fakeGs(); let t = 0;
    const r = createHotkeyRegistry({ gs: f.gs, now: () => t });
    r.sync([spec("v", "CommandOrControl+Alt+W", () => {}, { enabled: false, offReason: "module-assistant" })]);
    expect(f.reg.size).toBe(0);
    expect(r.status()[0]).toMatchObject({ state: "disabled", reason: "module-assistant" });
    r.sync([spec("v", "CommandOrControl+Alt+W")]);
    expect(f.reg.has("CommandOrControl+Alt+W")).toBe(true);
    r.sync([spec("v", "CommandOrControl+Alt+W", () => {}, { enabled: false })]);
    expect(f.reg.size).toBe(0);
  });

  it("xung đột: ứng dụng khác chiếm → conflict, báo trong failedAccelerators; verify thử lại khi hết chiếm", () => {
    const taken = ["CommandOrControl+Alt+K"];
    const f = fakeGs(taken); let t = 0;
    const r = createHotkeyRegistry({ gs: f.gs, now: () => t });
    r.sync([spec("a", "CommandOrControl+Alt+K")]);
    expect(r.status()[0]).toMatchObject({ state: "conflict", reason: "taken" });
    expect(r.failedAccelerators()).toEqual(["CommandOrControl+Alt+K"]);
    expect(r.trigger("a")).toBe(false);
    taken.length = 0;
    expect(r.verify()[0]!.state).toBe("registered");
  });

  it("không hợp lệ và trùng nhau được phân loại, không đăng ký", () => {
    const f = fakeGs(); let t = 0;
    const r = createHotkeyRegistry({ gs: f.gs, now: () => t });
    r.sync([spec("a", "K"), spec("b", "CommandOrControl+Alt+K"), spec("c", "Alt+CommandOrControl+K"), spec("d", "")]);
    expect(r.status().map((s) => s.state)).toEqual(["invalid", "registered", "duplicate", "empty"]);
    expect(f.reg.size).toBe(1);
  });

  it("phím bị gỡ từ bên ngoài (unregisterAll) được đăng ký lại ở lần sync/verify sau", () => {
    const f = fakeGs(); let t = 0;
    const r = createHotkeyRegistry({ gs: f.gs, now: () => t });
    r.sync([spec("a", "CommandOrControl+Alt+K")]);
    f.reg.clear();
    r.verify();
    expect(f.reg.has("CommandOrControl+Alt+K")).toBe(true);
  });

  it("releaseAll nhả mọi phím rồi sync đăng ký lại (đang ghi phím mới)", () => {
    const f = fakeGs(); let t = 0;
    const r = createHotkeyRegistry({ gs: f.gs, now: () => t });
    r.sync([spec("a", "CommandOrControl+Alt+K")]);
    r.releaseAll();
    expect(f.reg.size).toBe(0);
    r.verify();
    expect(f.reg.size).toBe(1);
  });

  it("chống nhấn dồn: phím giữ lặp bị bỏ, hai lần nhấn thật cách xa đều qua", () => {
    const f = fakeGs(); let t = 1000; let n = 0;
    const r = createHotkeyRegistry({ gs: f.gs, now: () => t });
    r.sync([spec("a", "CommandOrControl+Alt+K", () => { n++; })]);
    f.press("CommandOrControl+Alt+K"); // lần 1
    for (let i = 0; i < 10; i++) { t += 30; f.press("CommandOrControl+Alt+K"); } // lặp tự động 30 ms
    expect(n).toBe(1);
    t += 400; f.press("CommandOrControl+Alt+K"); // lần 2 thật
    expect(n).toBe(2);
    t += 250; f.press("CommandOrControl+Alt+K"); // lần 3 thật (nhấn nhanh nhưng > khoảng chống dồn)
    expect(n).toBe(3);
  });

  it("lỗi trong hàm xử lý không làm hỏng phím", () => {
    const f = fakeGs(); let t = 0; let n = 0;
    const r = createHotkeyRegistry({ gs: f.gs, now: () => t, log: () => {} });
    r.sync([spec("a", "CommandOrControl+Alt+K", () => { n++; if (n === 1) throw new Error("x"); })]);
    f.press("CommandOrControl+Alt+K"); t += 500; f.press("CommandOrControl+Alt+K");
    expect(n).toBe(2);
  });

  it("gợi ý tránh phím đã dùng", () => {
    const s = suggestAccelerators(["CommandOrControl+Alt+K", "ctrl+alt+g"].map((x) => x), 3);
    expect(s).not.toContain("CommandOrControl+Alt+K");
    expect(s).toHaveLength(3);
  });
});

/** Mô hình island: dùng đúng decideToggle như renderer (App.tsx), kiểm chuỗi nhấn 1→2→3 = mở→thu→mở cho mọi phím kiểu bật/tắt. */
function island() {
  const st = { expanded: false, view: "home" };
  return {
    st,
    toggle() { if (decideToggle(st) === "collapse") { st.expanded = false; } else { st.expanded = true; } },
    toggleTab(tab: string) { if (decideToggle(st, "assistant") === "collapse") { st.expanded = false; st.view = "home"; } else { st.expanded = true; st.view = "assistant"; void tab; } },
  };
}

describe("chuỗi nhấn bật/tắt qua bộ điều phối", () => {
  const cases: Array<[string, string, (i: ReturnType<typeof island>) => void]> = [
    ["hotkey", "CommandOrControl+Alt+K", (i) => i.toggle()],
    ["assistantHotkey", "CommandOrControl+Alt+G", (i) => i.toggleTab("assistant")],
    ["liveHotkey", "CommandOrControl+Alt+Shift+L", (i) => i.toggleTab("live")],
    ["voiceHotkey", "CommandOrControl+Alt+W", (i) => i.toggleTab("voice")],
  ];
  for (const [id, acc, act] of cases) {
    it(`${id}: nhấn 1 mở, 2 thu, 3 mở`, () => {
      const f = fakeGs(); let t = 0; const isl = island();
      const r = createHotkeyRegistry({ gs: f.gs, now: () => t });
      r.sync([spec(id, acc, () => act(isl))]);
      const seq: boolean[] = [];
      for (let i = 0; i < 3; i++) { t += 400; f.press(acc); seq.push(isl.st.expanded); }
      expect(seq).toEqual([true, false, true]);
    });
  }
  it("island mở bằng rê chuột (chưa ghim): phím bung/thu vẫn thu được ở lần nhấn đầu", () => {
    expect(decideToggle({ expanded: true, view: "home" })).toBe("collapse");
  });
  it("đang ở tab khác: phím trợ lý chuyển sang trợ lý thay vì thu", () => {
    expect(decideToggle({ expanded: true, view: "media" }, "assistant")).toBe("open");
    expect(decideToggle({ expanded: true, view: "assistant" }, "assistant")).toBe("collapse");
  });
});
