import { describe, expect, it } from "vitest";
import {
  evalDisplay, evalFullscreen, evalHooks, evalHotkeys, evalNotifications, evaluate,
  type DisplayFacts, type FullscreenFacts, type HooksFacts, type HotkeysFacts, type NotificationsFacts,
} from "../../src/core/trouble-eval";
import { CODE_LEVELS, LEVEL_RANK, TROUBLE_IDS, type Finding, type TroubleId } from "../../src/core/trouble-model";

const codes = (fs: Finding[]) => fs.map((f) => f.code);
const find = (fs: Finding[], code: string) => fs.find((f) => f.code === code);

const N: NotificationsFacts = { moduleOn: true, mirrorOn: true, access: "Allowed", dndManual: false, dndHost: false, focusSession: false, qns: 5, test: { pushed: true, listed: true }, sourceProblems: [], privacyMode: false };
const H: HooksFacts = {
  agentsOn: true, agents: [{ id: "claude", name: "Claude Code", found: true, canInstall: true, installed: true, outdated: false }], nodeOk: true, serverOk: true, port: 47600,
  spoolBytes: 0, lastEventAt: 1_000_000 - 120_000, now: 1_000_000, liveSessions: 2,
};
const D: DisplayFacts = {
  islandAlive: true, islandVisible: true, choice: "primary", placedId: 1, fellBack: false, islandDisplayId: 1,
  displays: [{ id: 1, label: "Chính", primary: true, scale: 1.5, w: 1920, h: 1080, internal: true }],
};
const K: HotkeysFacts = {
  items: [
    { key: "hotkey", accelerator: "CommandOrControl+Alt+K", active: true, valid: true, registered: true },
    { key: "assistantHotkey", accelerator: "CommandOrControl+Alt+G", active: true, valid: true, registered: true },
    { key: "liveHotkey", accelerator: "", active: true, valid: true, registered: null },
  ],
  failed: [], doubleCtrl: false,
};
const F: FullscreenFacts = { avoid: true, yielding: false, fg: { exe: "code", covers: false, zoomed: true, ignored: false }, qns: 5, exceptions: [], smartMode: "normal", probeOk: true };

describe("thông báo không hiện", () => {
  it("mọi thứ ổn: chỉ ok, không cảnh báo", () => {
    const fs = evalNotifications(N);
    expect(fs.every((f) => LEVEL_RANK[f.level] <= LEVEL_RANK.ok)).toBe(true);
    expect(codes(fs)).toEqual(expect.arrayContaining(["testOk", "winAccepts", "accessOk"]));
  });
  it("module tắt → cảnh báo + nút mở Tính năng, không có kết quả thử", () => {
    const fs = evalNotifications({ ...N, moduleOn: false, test: null });
    expect(find(fs, "moduleOff")).toMatchObject({ level: "warn", fix: ["goto-features"] });
    expect(codes(fs)).not.toContain("testOk");
    expect(codes(fs)).not.toContain("testFail");
  });
  it("thông báo thử không tới → bad testFail", () => {
    expect(find(evalNotifications({ ...N, test: { pushed: true, listed: false } }), "testFail")?.level).toBe("bad");
    expect(find(evalNotifications({ ...N, test: { pushed: false, listed: false } }), "testFail")?.level).toBe("bad");
  });
  it("Focus Assist của Windows (qns 6) → cảnh báo kèm nút mở Cài đặt Windows", () => {
    const f = find(evalNotifications({ ...N, qns: 6 }), "focusAssist");
    expect(f).toMatchObject({ level: "warn", fix: ["open-win-notifications"] });
    expect(codes(evalNotifications({ ...N, qns: 6 }))).not.toContain("winAccepts");
  });
  it("qns 3/4 → winFullscreen, 2 → winBusy, 0 → qnsUnknown", () => {
    expect(codes(evalNotifications({ ...N, qns: 3 }))).toContain("winFullscreen");
    expect(codes(evalNotifications({ ...N, qns: 4 }))).toContain("winFullscreen");
    expect(codes(evalNotifications({ ...N, qns: 2 }))).toContain("winBusy");
    expect(codes(evalNotifications({ ...N, qns: 0 }))).toContain("qnsUnknown");
  });
  it("Không làm phiền của người dùng / module khác / phiên tập trung", () => {
    const fs = evalNotifications({ ...N, dndManual: true, dndHost: true, focusSession: true });
    expect(find(fs, "dndManual")?.level).toBe("warn");
    expect(find(fs, "dndHost")?.level).toBe("info");
    expect(find(fs, "focusSession")?.level).toBe("info");
  });
  it("quyền đọc thông báo Windows: Denied bad, Unspecified warn, error warn; chỉ xét khi đang bật chép", () => {
    expect(find(evalNotifications({ ...N, access: "Denied" }), "accessDenied")).toMatchObject({ level: "bad", fix: ["open-win-privacy-notifications"] });
    expect(find(evalNotifications({ ...N, access: "Unspecified" }), "accessUnspecified")?.level).toBe("warn");
    expect(find(evalNotifications({ ...N, access: "error" }), "accessError")?.level).toBe("warn");
    expect(codes(evalNotifications({ ...N, access: "starting" }))).toContain("accessPending");
    const off = evalNotifications({ ...N, mirrorOn: false, access: "Denied" });
    expect(codes(off)).not.toContain("accessDenied");
    expect(find(off, "mirrorOff")).toMatchObject({ level: "info", fix: ["goto-notify"] });
  });
  it("nguồn hộp thư lỗi: tối đa 3 dòng, kèm tên và trạng thái", () => {
    const fs = evalNotifications({ ...N, sourceProblems: [1, 2, 3, 4, 5].map((i) => ({ label: `S${i}`, status: "failing" })) });
    expect(fs.filter((f) => f.code === "sourceBad")).toHaveLength(3);
    expect(find(fs, "sourceBad")?.params).toEqual({ label: "S1", status: "failing" });
  });
  it("lỗi module và chế độ riêng tư", () => {
    expect(find(evalNotifications({ ...N, moduleError: "boom" }), "moduleError")).toMatchObject({ level: "bad", params: { error: "boom" } });
    expect(find(evalNotifications({ ...N, privacyMode: true }), "privacyBody")?.level).toBe("info");
  });
});

describe("hook không hoạt động", () => {
  it("ổn: server, hook, sự kiện gần nhất tính theo phút", () => {
    const fs = evalHooks(H);
    expect(codes(fs)).toEqual(["serverOk", "hookOk", "lastEvent"]);
    expect(find(fs, "lastEvent")?.params).toEqual({ min: 2, live: 2 });
  });
  it("chưa cài / cũ / lỗi cấu hình / không có công cụ", () => {
    const mk = (over: Partial<HooksFacts["agents"][number]>) => evalHooks({ ...H, agents: [{ ...H.agents[0]!, ...over }] });
    expect(find(mk({ installed: false }), "hookMissing")).toMatchObject({ level: "warn", fix: ["goto-agents"], params: { name: "Claude Code" } });
    expect(find(mk({ outdated: true }), "hookOutdated")?.level).toBe("warn");
    expect(find(mk({ installed: false, found: false }), "agentNotFound")?.level).toBe("info");
    // nhiều agent vắng mặt → gộp MỘT dòng
    const many = evalHooks({ ...H, agents: ["A", "B", "C"].map((n) => ({ id: n, name: n, found: false, canInstall: true, installed: false, outdated: false })) });
    expect(many.filter((f) => f.code === "agentNotFound")).toEqual([{ code: "agentNotFound", level: "info", params: { name: "A, B, C" }, fix: ["goto-agents"] }]);
    expect(find(mk({ error: "JSON hỏng" }), "agentError")).toMatchObject({ level: "warn", params: { name: "Claude Code", error: "JSON hỏng" } });
  });
  it("agent không cài được hook thì không bị tính (không báo 'chưa cài')", () => {
    const fs = evalHooks({ ...H, agents: [{ id: "x", name: "X", found: true, canInstall: false, installed: false, outdated: false }] });
    expect(codes(fs)).toEqual(["serverOk"]);
  });
  it("máy chủ không nghe → bad; thiếu Node → bad; dò không ra (null) → im lặng", () => {
    expect(find(evalHooks({ ...H, serverOk: false }), "serverDown")).toMatchObject({ level: "bad", params: { port: 47600 } });
    expect(find(evalHooks({ ...H, nodeOk: false }), "nodeMissing")?.level).toBe("bad");
    const q = evalHooks({ ...H, serverOk: null, nodeOk: null });
    expect(codes(q)).not.toContain("serverDown"); expect(codes(q)).not.toContain("serverOk"); expect(codes(q)).not.toContain("nodeMissing");
  });
  it("spool có sự kiện → cảnh báo KB làm tròn lên ít nhất 1; chưa có sự kiện nào → noEvents", () => {
    expect(find(evalHooks({ ...H, spoolBytes: 10 }), "spool")?.params).toEqual({ kb: 1 });
    expect(find(evalHooks({ ...H, spoolBytes: 5 * 1024 }), "spool")?.params).toEqual({ kb: 5 });
    const { lastEventAt: _l, ...noEv } = H;
    expect(codes(evalHooks(noEv))).toContain("noEvents");
  });
  it("module Agent tắt hoặc lỗi", () => {
    expect(find(evalHooks({ ...H, agentsOn: false }), "agentsOff")?.level).toBe("warn");
    expect(find(evalHooks({ ...H, moduleError: "x" }), "moduleError")?.level).toBe("bad");
  });
});

describe("island ở sai màn hình", () => {
  const two = { ...D, displays: [...D.displays, { id: 2, label: "Dell U2723", primary: false, scale: 1, w: 2560, h: 1440, internal: false }] };
  it("đúng chỗ: placedOk kèm cỡ và tỉ lệ", () => {
    expect(find(evalDisplay(D), "placedOk")?.params).toMatchObject({ name: "Chính", w: 1920, h: 1080, scale: 150, primary: 1 });
  });
  it("chọn 'màn hình có chuột' → onCursorDisplay", () => {
    expect(codes(evalDisplay({ ...D, choice: "cursor" }))).toContain("onCursorDisplay");
  });
  it("tâm island ngoài mọi màn hình → bad offscreen + nút đưa về", () => {
    const f = find(evalDisplay({ ...D, islandDisplayId: null }), "offscreen");
    expect(f).toMatchObject({ level: "bad", fix: ["replace-island", "goto-general"] });
  });
  it("màn hình đã chọn đã rút (fellBack) → chosenMissing, không báo placedOk", () => {
    const fs = evalDisplay({ ...two, choice: 2, fellBack: true, placedId: 1, islandDisplayId: 1 });
    expect(find(fs, "chosenMissing")).toMatchObject({ level: "warn", params: { id: 2, now: "Chính" } });
    expect(codes(fs)).not.toContain("placedOk");
  });
  it("island đang ở màn hình khác với nơi đã đặt → movedAway (trừ khi theo con trỏ)", () => {
    const fs = evalDisplay({ ...two, choice: 1, placedId: 1, islandDisplayId: 2 });
    expect(find(fs, "movedAway")).toMatchObject({ level: "warn", params: { expected: "Chính", actual: "Dell U2723" }, fix: ["replace-island"] });
    expect(codes(evalDisplay({ ...two, choice: "cursor", placedId: 1, islandDisplayId: 2 }))).not.toContain("movedAway");
  });
  it("nhiều màn hình → liệt kê, đánh dấu màn chính; island ẩn → islandHidden", () => {
    const fs = evalDisplay({ ...two, islandVisible: false });
    expect(find(fs, "manyDisplays")?.params).toEqual({ n: 2, list: "Chính*, Dell U2723" });
    expect(codes(fs)).toContain("islandHidden");
  });
  it("cửa sổ island không còn → bad islandGone; không có màn hình → info", () => {
    expect(evalDisplay({ ...D, islandAlive: false })).toEqual([{ code: "islandGone", level: "bad", fix: ["goto-health"] }]);
    expect(codes(evalDisplay({ ...D, displays: [], islandDisplayId: null }))).toEqual(["noDisplays"]);
  });
});

describe("trùng phím tắt", () => {
  it("ổn: đếm số phím đã đăng ký, bỏ phím trống", () => {
    expect(evalHotkeys(K)).toEqual([{ code: "registeredOk", level: "ok", params: { n: 2 } }]);
  });
  it("hai chức năng cùng tổ hợp (kể cả viết khác thứ tự/hoa thường) → duplicate bad", () => {
    const k: HotkeysFacts = { ...K, items: [K.items[0]!, { ...K.items[1]!, accelerator: "alt+commandorcontrol+k" }] };
    const f = find(evalHotkeys(k), "duplicate");
    expect(f).toMatchObject({ level: "bad", fix: ["goto-hotkeys"], params: { a: "hotkey", b: "assistantHotkey" } });
    expect(codes(evalHotkeys(k))).not.toContain("registeredOk");
  });
  it("bị ứng dụng khác chiếm (có trong failed) → taken; hợp lệ nhưng chưa đăng ký → notRegistered", () => {
    const taken = evalHotkeys({ ...K, failed: ["CommandOrControl+Alt+G"], items: K.items.map((i) => (i.key === "assistantHotkey" ? { ...i, registered: false } : i)) });
    expect(find(taken, "taken")).toMatchObject({ level: "bad", params: { key: "assistantHotkey" } });
    expect(codes(taken)).not.toContain("notRegistered");
    const lost = evalHotkeys({ ...K, items: K.items.map((i) => (i.key === "hotkey" ? { ...i, registered: false } : i)) });
    expect(find(lost, "notRegistered")?.level).toBe("warn");
  });
  it("giá trị không hợp lệ → invalid; phím của module tắt không bị xét", () => {
    expect(find(evalHotkeys({ ...K, items: [{ key: "hotkey", accelerator: "K", active: true, valid: false, registered: null }] }), "invalid")?.level).toBe("bad");
    const off = evalHotkeys({ ...K, items: K.items.map((i) => ({ ...i, active: false })) });
    expect(codes(off)).toEqual(["noHotkeys"]);
  });
  it("registered = null (không hỏi được) không bị coi là hỏng", () => {
    const fs = evalHotkeys({ ...K, items: [{ key: "hotkey", accelerator: "CommandOrControl+Alt+K", active: true, valid: true, registered: null }] });
    expect(codes(fs)).toEqual([]);
  });
  it("Ctrl hai lần chỉ là ghi chú", () => {
    expect(find(evalHotkeys({ ...K, doubleCtrl: true }), "doubleCtrl")?.level).toBe("info");
  });
});

describe("game / toàn màn hình chặn island", () => {
  const game = { exe: "hades", covers: true, zoomed: false, ignored: false };
  it("không có gì chặn: ok", () => {
    expect(evalFullscreen(F)).toEqual([{ code: "noFullscreenNow", level: "ok", params: { exe: "code" } }]);
  });
  it("island đang nhường chỗ → yielding kèm nút Island thông minh", () => {
    expect(find(evalFullscreen({ ...F, fg: game, yielding: true }), "yielding")).toMatchObject({ level: "info", params: { exe: "hades" }, fix: ["goto-smart"] });
  });
  it("toàn màn hình nhưng tính năng nhường chỗ tắt (mặc định) → avoidOff chỉ là thông tin, không phải lỗi", () => {
    expect(find(evalFullscreen({ ...F, avoid: false, fg: game }), "avoidOff")?.level).toBe("info");
  });
  it("trình duyệt/trình phát video toàn màn hình khi nhường chỗ đang bật: island vẫn hiện (mediaExempt), trừ khi bật includeMedia", () => {
    const yt = { exe: "chrome", covers: true, zoomed: false, ignored: false };
    expect(codes(evalFullscreen({ ...F, fg: yt }))).toContain("mediaExempt");
    expect(codes(evalFullscreen({ ...F, fg: { ...yt, exe: "vlc" } }))).toContain("mediaExempt");
    expect(codes(evalFullscreen({ ...F, fg: yt, includeMedia: true }))).toContain("fullscreenNotYielding");
  });
  it("game Direct3D độc quyền (qns 3): tắt nhường → exclusiveAvoidOff; bật mà không nhường → exclusiveNotYielding", () => {
    expect(codes(evalFullscreen({ ...F, avoid: false, fg: game, qns: 3 }))).toContain("exclusiveAvoidOff");
    expect(codes(evalFullscreen({ ...F, fg: game, qns: 3 }))).toContain("exclusiveNotYielding");
    expect(codes(evalFullscreen({ ...F, fg: null, qns: 4 }))).toContain("exclusiveNotYielding");
  });
  it("toàn màn hình, bật nhường nhưng chưa nhường (khác màn hình) → fullscreenNotYielding", () => {
    expect(find(evalFullscreen({ ...F, fg: game }), "fullscreenNotYielding")?.level).toBe("warn");
  });
  it("ứng dụng trong danh sách ngoại lệ (không phân biệt hoa thường/.exe) → excepted", () => {
    expect(codes(evalFullscreen({ ...F, fg: game, exceptions: ["Hades.EXE"] }))).toContain("excepted");
  });
  it("cửa sổ phóng to thường (zoomed) hoặc cửa sổ bị bỏ qua không phải toàn màn hình", () => {
    expect(codes(evalFullscreen({ ...F, fg: { ...game, zoomed: true } }))).toEqual(["noFullscreenNow"]);
    expect(codes(evalFullscreen({ ...F, fg: { ...game, ignored: true } }))).toEqual(["noFullscreenNow"]);
  });
  it("Island thông minh giữ island (orb/ẩn) và dò hỏng được báo", () => {
    expect(codes(evalFullscreen({ ...F, smartMode: "orb" }))).toContain("orbMode");
    expect(codes(evalFullscreen({ ...F, smartMode: "hidden" }))).toContain("smartHidden");
    expect(find(evalFullscreen({ ...F, probeOk: false, fg: null }), "probeFail")?.level).toBe("warn");
    expect(codes(evalFullscreen({ ...F, avoid: false }))).toContain("avoidDisabled");
    // Cửa sổ phía trước là chính Agent Island: không khẳng định "không có gì chặn"
    expect(codes(evalFullscreen({ ...F, selfFg: true, fg: { exe: "electron", covers: false, zoomed: true, ignored: false } }))).toEqual(["selfForeground"]);
    expect(codes(evalFullscreen({ ...F, selfFg: true, yielding: true }))).toContain("yielding");
  });
});

describe("bảng mã CODE_LEVELS khớp với những gì evaluator trả", () => {
  it("mỗi mã trả ra nằm trong bảng và đúng mức; mọi mã trong bảng đều có thể được trả ra", () => {
    const sets: Record<TroubleId, Set<string>> = { notifications: new Set(), hooks: new Set(), display: new Set(), hotkeys: new Set(), fullscreen: new Set() };
    const take = (id: TroubleId, fs: Finding[]) => { for (const f of fs) { expect(CODE_LEVELS[id][f.code], `${id}/${f.code}`).toBe(f.level); sets[id].add(f.code); } };
    const n = (o: Partial<NotificationsFacts>) => take("notifications", evalNotifications({ ...N, ...o }));
    [{}, { moduleOn: false, test: null }, { test: { pushed: false, listed: false } }, { dndManual: true, dndHost: true, focusSession: true, privacyMode: true }, { qns: 6 }, { qns: 3 }, { qns: 2 }, { qns: 0 },
      { access: "Denied" }, { access: "Unspecified" }, { access: "error" }, { access: "off" }, { mirrorOn: false }, { moduleError: "x", sourceProblems: [{ label: "a", status: "failing" }] }].forEach(n);
    const h = (o: Partial<HooksFacts>) => take("hooks", evalHooks({ ...H, ...o }));
    const a0 = H.agents[0]!;
    [{}, { agentsOn: false, moduleError: "x", serverOk: false, nodeOk: false, spoolBytes: 9 }, { agents: [{ ...a0, installed: false }] }, { agents: [{ ...a0, outdated: true }] },
      { agents: [{ ...a0, installed: false, found: false }] }, { agents: [{ ...a0, error: "e" }] }, { lastEventAt: undefined as unknown as number },
      { nodeOk: false, psFallback: true, agents: [{ ...a0, powershell: true }] }].forEach((o) => h(o as Partial<HooksFacts>));
    const d = (o: Partial<DisplayFacts>) => take("display", evalDisplay({ ...D, ...o }));
    const two = [...D.displays, { id: 2, label: "B", primary: false, scale: 1, w: 1, h: 1, internal: false }];
    [{}, { choice: "cursor" as const }, { islandDisplayId: null }, { displays: two, choice: 2, fellBack: true }, { displays: two, choice: 1, islandDisplayId: 2, islandVisible: false }, { islandAlive: false }, { displays: [], islandDisplayId: null }].forEach(d);
    const k = (o: Partial<HotkeysFacts>) => take("hotkeys", evalHotkeys({ ...K, ...o }));
    [{}, { doubleCtrl: true, items: [] }, { items: [K.items[0]!, { ...K.items[1]!, accelerator: K.items[0]!.accelerator }] }, { failed: [K.items[0]!.accelerator] },
      { items: [{ ...K.items[0]!, registered: false }] }, { items: [{ ...K.items[0]!, valid: false }] }].forEach(k);
    const g = { exe: "hades", covers: true, zoomed: false, ignored: false };
    const f = (o: Partial<FullscreenFacts>) => take("fullscreen", evalFullscreen({ ...F, ...o }));
    [{}, { probeOk: false }, { fg: g, yielding: true }, { fg: g, exceptions: ["hades"] }, { avoid: false, fg: g, qns: 3 }, { avoid: false, fg: g }, { fg: { ...g, exe: "chrome" } }, { fg: g, qns: 3 }, { fg: g }, { smartMode: "orb" as const }, { smartMode: "hidden" as const }, { avoid: false }, { selfFg: true }].forEach(f);
    for (const id of TROUBLE_IDS) expect([...sets[id]].sort(), id).toEqual(Object.keys(CODE_LEVELS[id]).sort());
  });
  it("evaluate() dùng đúng evaluator, gộp mức tệ nhất và luôn có ít nhất một dòng", () => {
    const r = evaluate("hotkeys", { ...K, doubleCtrl: false, items: [] }, 5, 7);
    expect(r).toMatchObject({ id: "hotkeys", at: 5, ms: 7 });
    expect(r.findings.length).toBeGreaterThan(0);
    expect(evaluate("display", { ...D, islandDisplayId: null }, 1, 1).level).toBe("bad");
    const empty = evaluate("hotkeys", { items: [{ key: "hotkey", accelerator: "CommandOrControl+Alt+K", active: true, valid: true, registered: null }], failed: [], doubleCtrl: false }, 1, 1);
    expect(empty.findings).toEqual([{ code: "nothing", level: "ok" }]);
  });
});
