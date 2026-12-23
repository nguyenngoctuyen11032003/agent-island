import { describe, expect, it } from "vitest";
import { CAPTURE_HOLD_MS, decideSmart, ENTER_DELAY_MS, EXIT_DELAY_MS, EXPAND_GRACE_MS, expandSmart, initialSmartMemory, sameSmartState, type SmartInput, type SmartMemory } from "../../src/core/smart-decide";
import { DEFAULT_SMART_SETTINGS, type SmartSettings } from "../../src/core/smart-settings";

const S = (p: Partial<SmartSettings> = {}): SmartSettings => ({ ...DEFAULT_SMART_SETTINGS, hideOnCapture: true, ...p });
const IN = (p: Partial<SmartInput> = {}): SmartInput => ({ settings: S(), fgExe: "", game: false, pinned: false, assistant: "idle", captureNow: false, ...p });

/** Chạy nhiều bước với đồng hồ giả; trả bộ nhớ + trạng thái cuối. */
function run(steps: Array<{ at: number; input: Partial<SmartInput> }>, start = 0) {
  let mem: SmartMemory | undefined = initialSmartMemory(start);
  let last!: ReturnType<typeof decideSmart>;
  for (const st of steps) { last = decideSmart(IN(st.input), mem, st.at); mem = last.memory; }
  return last;
}

describe("decideSmart: mặc định và công tắc", () => {
  it("không có gì đặc biệt → normal/none, không hẹn giờ", () => {
    const r = decideSmart(IN(), undefined, 1000);
    expect(r.state).toMatchObject({ mode: "normal", reason: "none", captureProtected: false, assistant: "idle", level: 0, attention: 0 });
    expect(r.wakeAt).toBeNull();
  });
  it("công tắc tổng tắt: mọi quy tắc vô hiệu, kể cả chụp", () => {
    const s = S({ enabled: false });
    const r = run([{ at: 0, input: { settings: s, game: true, assistant: "speaking", captureNow: true } }, { at: 5000, input: { settings: s, game: true, assistant: "speaking", captureNow: true } }]);
    expect(r.state.mode).toBe("normal");
    expect(r.state.captureProtected).toBe(false);
  });
  it("level/attention chỉ được chuyển tiếp, được kẹp vào khoảng hợp lệ", () => {
    const r = decideSmart(IN({ level: 7, attention: 9, assistant: "listening" }), undefined, 0);
    expect(r.state.level).toBe(1);
    expect(r.state.attention).toBe(4);
    expect(decideSmart(IN({ level: -1, attention: Number.NaN }), undefined, 0).state).toMatchObject({ level: 0, attention: 0 });
  });
});

describe("game → orb (vào nhanh, ra chậm)", () => {
  it("vào sau ENTER_DELAY (0,3 s), chưa đủ thì còn normal và có hẹn giờ", () => {
    const a = run([{ at: 0, input: { game: true } }]);
    expect(a.state.mode).toBe("normal");
    expect(a.wakeAt).toBe(ENTER_DELAY_MS.game);
    const b = run([{ at: 0, input: { game: true } }, { at: ENTER_DELAY_MS.game, input: { game: true } }]);
    expect(b.state).toMatchObject({ mode: "orb", reason: "game" });
  });
  it("alt-tab thoáng qua (game biến mất < ENTER_DELAY) không vào orb", () => {
    const r = run([{ at: 0, input: { game: true } }, { at: 100, input: { game: false } }, { at: 200, input: { game: true } }, { at: 450, input: { game: true } }]);
    expect(r.state.mode).toBe("normal"); // bộ đếm bắt đầu lại ở 200
    const r2 = run([{ at: 0, input: { game: true } }, { at: 100, input: { game: false } }, { at: 200, input: { game: true } }, { at: 500, input: { game: true } }]);
    expect(r2.state.mode).toBe("orb");
  });
  it("ra orb chậm: rời game rồi quay lại trong EXIT_DELAY thì KHÔNG nhấp nháy", () => {
    const into = [{ at: 0, input: { game: true } }, { at: 1000, input: { game: true } }];
    const r = run([...into, { at: 2000, input: { game: false } }, { at: 2000 + EXIT_DELAY_MS.game - 1, input: { game: false } }, { at: 5100, input: { game: true } }]);
    expect(r.state).toMatchObject({ mode: "orb", reason: "game" });
    const out = run([...into, { at: 2000, input: { game: false } }, { at: 2000 + EXIT_DELAY_MS.game, input: { game: false } }]);
    expect(out.state.mode).toBe("normal");
  });
  it("tắt quy tắc orbOnGame → game không làm gì", () => {
    const s = S({ orbOnGame: false });
    expect(run([{ at: 0, input: { settings: s, game: true } }, { at: 9000, input: { settings: s, game: true } }]).state.mode).toBe("normal");
  });
  it("island đang ghim → không thu orb khi chơi game", () => {
    const r = run([{ at: 0, input: { game: true, pinned: true } }, { at: 9000, input: { game: true, pinned: true } }]);
    expect(r.state.mode).toBe("normal");
  });
});

describe("trợ lý bỏ ghim → orb", () => {
  it("vào orb NGAY khi trợ lý đang nghe/nói/nghĩ mà không ghim", () => {
    for (const a of ["listening", "speaking", "thinking"] as const) {
      expect(decideSmart(IN({ assistant: a }), undefined, 0).state).toMatchObject({ mode: "orb", reason: "assistant-unpinned", assistant: a });
    }
  });
  it("đang ghim thì không orb; ghim lại khi đang orb → bung NGAY (không chờ trễ)", () => {
    expect(decideSmart(IN({ assistant: "speaking", pinned: true }), undefined, 0).state.mode).toBe("normal");
    const orb = run([{ at: 0, input: { assistant: "speaking" } }]);
    const pinned = decideSmart(IN({ assistant: "speaking", pinned: true }), orb.memory, 100);
    expect(pinned.state.mode).toBe("normal");
  });
  it("trợ lý xong (idle): ra orb chậm EXIT_DELAY (2,5 s)", () => {
    const r1 = run([{ at: 0, input: { assistant: "speaking" } }, { at: 5000, input: { assistant: "idle" } }, { at: 5000 + EXIT_DELAY_MS["assistant-unpinned"] - 1, input: {} }]);
    expect(r1.state.mode).toBe("orb");
    const r2 = run([{ at: 0, input: { assistant: "speaking" } }, { at: 5000, input: { assistant: "idle" } }, { at: 5000 + EXIT_DELAY_MS["assistant-unpinned"], input: {} }]);
    expect(r2.state.mode).toBe("normal");
  });
  it("tắt quy tắc → không orb", () => {
    expect(decideSmart(IN({ settings: S({ orbOnAssistantUnpinned: false }), assistant: "speaking" }), undefined, 0).state.mode).toBe("normal");
  });
  it("game + trợ lý cùng lúc: lý do game thắng, không nhấp nháy giữa hai lý do", () => {
    const r = run([{ at: 0, input: { assistant: "speaking" } }, { at: 400, input: { assistant: "speaking", game: true } }]);
    expect(r.state).toMatchObject({ mode: "orb", reason: "game" });
  });
});

describe("chụp/quay màn hình", () => {
  it("captureProtected bật NGAY (cùng lượt), tắt sau CAPTURE_HOLD_MS", () => {
    const a = run([{ at: 0, input: { captureNow: true } }]);
    expect(a.state.captureProtected).toBe(true);
    expect(a.state.mode).toBe("normal"); // kiểu protect: island vẫn hiện cho người dùng
    const b = decideSmart(IN({ captureNow: false }), a.memory, CAPTURE_HOLD_MS - 1);
    expect(b.state.captureProtected).toBe(true);
    expect(b.wakeAt).toBe(CAPTURE_HOLD_MS); // hẹn giờ đúng lúc hết hạn giữ
    const c = decideSmart(IN({ captureNow: false }), b.memory, CAPTURE_HOLD_MS);
    expect(c.state.captureProtected).toBe(false);
    expect(c.wakeAt).toBeNull();
  });
  it("hideOnCapture tắt → không bao giờ bảo vệ", () => {
    expect(decideSmart(IN({ settings: S({ hideOnCapture: false }), captureNow: true }), undefined, 0).state.captureProtected).toBe(false);
  });
  it("captureAction=hide: ẩn hẳn ngay, trở lại sau trễ ra", () => {
    const s = S({ captureAction: "hide" });
    const a = run([{ at: 0, input: { settings: s, captureNow: true } }]);
    expect(a.state).toMatchObject({ mode: "hidden", reason: "capture", captureProtected: true });
    // hết bằng chứng: giữ bảo vệ 1,5 s rồi mới muốn normal, rồi thêm trễ ra 1,5 s
    const b = decideSmart(IN({ settings: s }), a.memory, CAPTURE_HOLD_MS + 10);
    expect(b.state.mode).toBe("hidden");
    const c = decideSmart(IN({ settings: s }), b.memory, CAPTURE_HOLD_MS + 10 + EXIT_DELAY_MS.capture);
    expect(c.state.mode).toBe("normal");
  });
  it("capture-hide thắng game (orb): đang orb vì game, bắt đầu chụp → hidden ngay", () => {
    const s = S({ captureAction: "hide" });
    const orb = run([{ at: 0, input: { settings: s, game: true } }, { at: 400, input: { settings: s, game: true } }]);
    expect(orb.state.mode).toBe("orb");
    expect(decideSmart(IN({ settings: s, game: true, captureNow: true }), orb.memory, 500).state).toMatchObject({ mode: "hidden", reason: "capture" });
  });
});

describe("ghi đè theo ứng dụng", () => {
  const ov = (app: string, mode: "normal" | "orb" | "hidden") => S({ overrides: [{ app, mode }] });
  it("orb: ứng dụng này luôn thu orb, ngay lập tức", () => {
    expect(decideSmart(IN({ settings: ov("code", "orb"), fgExe: "Code" }), undefined, 0).state).toMatchObject({ mode: "orb", reason: "user" });
  });
  it("hidden: ẩn hẳn khi ứng dụng ở tiền cảnh", () => {
    expect(decideSmart(IN({ settings: ov("zoom", "hidden"), fgExe: "zoom" }), undefined, 0).state).toMatchObject({ mode: "hidden", reason: "user" });
  });
  it("normal: chống nhận nhầm game (hồ sơ nói game nhưng người dùng muốn island bình thường)", () => {
    const r = run([{ at: 0, input: { settings: ov("blender", "normal"), fgExe: "blender", game: true } }, { at: 9000, input: { settings: ov("blender", "normal"), fgExe: "blender", game: true } }]);
    expect(r.state.mode).toBe("normal");
  });
  it("không áp cho ứng dụng khác", () => {
    expect(decideSmart(IN({ settings: ov("code", "orb"), fgExe: "notepad" }), undefined, 0).state.mode).toBe("normal");
  });
});

describe("bấm Orb (expand) và ghim", () => {
  it("expand: bung NGAY dù hồ sơ vẫn là game; sau EXPAND_GRACE_MS mới quay lại orb (có vào-trễ)", () => {
    const orb = run([{ at: 0, input: { game: true } }, { at: 400, input: { game: true } }]);
    expect(orb.state.mode).toBe("orb");
    const m = expandSmart(orb.memory, 1000);
    const a = decideSmart(IN({ game: true }), m, 1001);
    expect(a.state.mode).toBe("normal");
    const b = decideSmart(IN({ game: true }), a.memory, 1000 + EXPAND_GRACE_MS + 1);
    expect(b.state.mode).toBe("normal"); // vừa hết ân hạn: chờ ENTER_DELAY rồi mới vào orb
    expect(b.wakeAt).not.toBeNull();
    const c = decideSmart(IN({ game: true }), b.memory, 1000 + EXPAND_GRACE_MS + 1 + ENTER_DELAY_MS.game);
    expect(c.state.mode).toBe("orb");
  });
  it("expand khi đang ẩn vì chụp (hide) thì KHÔNG bung (không lộ ra ảnh)", () => {
    const s = S({ captureAction: "hide" });
    const h = run([{ at: 0, input: { settings: s, captureNow: true } }]);
    const m = expandSmart(h.memory, 100);
    expect(decideSmart(IN({ settings: s, captureNow: true }), m, 101).state.mode).toBe("hidden");
  });
});

describe("tính chất: không chuyển trạng thái quá nhanh", () => {
  it("game ngắt 100 ms mỗi giây trong 20 s → đúng 1 lần đổi chế độ (vào orb rồi giữ), không nhấp nháy", () => {
    let mem: SmartMemory | undefined;
    let changes = 0, prev = "normal";
    for (let t = 0; t <= 20_000; t += 100) {
      const r = decideSmart(IN({ game: (t / 100) % 10 !== 0 }), mem, t);
      mem = r.memory;
      if (r.state.mode !== prev) { changes++; prev = r.state.mode; }
    }
    expect(changes).toBe(1);
  });
});

describe("sameSmartState", () => {
  it("bỏ qua dao động level nhỏ, phân biệt mọi trường quan sát được", () => {
    const a = decideSmart(IN({ level: 0.5 }), undefined, 0).state;
    expect(sameSmartState(a, { ...a, level: 0.51 })).toBe(true);
    expect(sameSmartState(a, { ...a, level: 0.6 })).toBe(false);
    expect(sameSmartState(a, { ...a, mode: "orb" })).toBe(false);
    expect(sameSmartState(a, { ...a, captureProtected: true })).toBe(false);
  });
});

describe("tính chất: ngắt liên tục nhanh hơn độ trễ vào thì không bao giờ vào orb", () => {
  it("game bật 200 ms / tắt 100 ms trong 20 s → 0 lần đổi", () => {
    let mem: SmartMemory | undefined;
    for (let t = 0; t <= 20_000; t += 100) {
      const r = decideSmart(IN({ game: (t / 100) % 3 !== 0 }), mem, t);
      mem = r.memory;
      expect(r.state.mode).toBe("normal");
    }
  });
});
