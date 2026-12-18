import { describe, expect, it } from "vitest";
import { callReducer, errorText, type CallState } from "../../src/renderer/onboarding/call";
import {
  assertOk, checkTryVisible, createOnbApi, normalizeCodex, normalizeNotifAccess, normalizePresets, OnbUnavailableError, windowTransport, type OnbTransport,
} from "../../src/renderer/onboarding/onbApi";

describe("trạng thái một lệnh gọi (trống · tải · lỗi)", () => {
  it("idle → loading → ok / error → reset", () => {
    let s: CallState<number> = { status: "idle" };
    s = callReducer(s, { type: "start" });
    expect(s).toEqual({ status: "loading" });
    expect(callReducer(s, { type: "start" })).toBe(s);
    expect(callReducer(s, { type: "ok", value: 7 })).toEqual({ status: "ok", value: 7 });
    const e = callReducer(s, { type: "fail", message: "hỏng" });
    expect(e).toEqual({ status: "error", message: "hỏng" });
    expect(callReducer(e, { type: "start" })).toEqual({ status: "loading" }); // thử lại
    expect(callReducer(e, { type: "reset" })).toEqual({ status: "idle" });
  });

  it("errorText: một dòng, bỏ tiền tố IPC, có dự phòng, cắt dài", () => {
    expect(errorText(new Error("Error invoking remote method 'onb:tryMusic': Error: không có trình phát\n  at x"), "dự phòng")).toBe("không có trình phát");
    expect(errorText(new Error(""), "dự phòng")).toBe("dự phòng");
    expect(errorText(undefined, "dự phòng")).toBe("dự phòng");
    expect(errorText("lỗi chuỗi", "x")).toBe("lỗi chuỗi");
    expect(errorText({ a: 1 }, "dự phòng")).toBe("dự phòng");
    expect(errorText(new Error("a".repeat(1000)), "x").length).toBeLessThanOrEqual(240);
  });
});

/** Transport giả: ghi lại lệnh gọi; `ns` là tập namespace có sẵn; `replies` trả theo "ns:name" hoặc kênh thô. */
function fake(ns: string[], replies: Record<string, unknown | ((...a: unknown[]) => unknown)>) {
  const calls: Array<{ key: string; args: unknown[] }> = [];
  const answer = (key: string, args: unknown[]) => {
    calls.push({ key, args });
    const r = replies[key];
    if (!(key in replies)) return Promise.reject(new Error(`no reply ${key}`));
    const v = typeof r === "function" ? (r as (...a: unknown[]) => unknown)(...args) : r;
    return v instanceof Error ? Promise.reject(v) : Promise.resolve(v);
  };
  const t: OnbTransport = {
    has: (n) => ns.includes(n),
    call: (n, name, ...args) => (ns.includes(n) ? answer(`${n}:${name}`, args) : Promise.reject(new OnbUnavailableError(n))),
    raw: (ch, ...args) => answer(ch, args),
  };
  return { t, calls };
}

describe("onbApi: gọi kênh onb:* qua transport giả", () => {
  it("presets: chỉ giữ id biết, đúng thứ tự, bỏ trùng và rác", async () => {
    const { t } = fake(["onb"], { "onb:presets": [
      { id: "gamer", modules: ["system"], tabs: ["system"], profiles: [] },
      { id: "coder", modules: ["agents", 3], tabs: ["agents"], profiles: ["dev"] },
      { id: "coder", modules: [], tabs: [], profiles: [] },
      { id: "wizard" }, null, "x",
    ] });
    const list = await createOnbApi(t).presets();
    expect(list.map((p) => p.id)).toEqual(["coder", "gamer"]);
    expect(list[0]).toEqual({ id: "coder", modules: ["agents"], tabs: ["agents"], profiles: ["dev"] });
    expect(normalizePresets("không phải mảng")).toEqual([]);
  });

  it("applyPreset truyền danh sách id; {ok:false} thành lỗi có thông điệp", async () => {
    const ok = fake(["onb"], { "onb:applyPreset": { ok: true } });
    await createOnbApi(ok.t).applyPreset(["coder", "office"]);
    expect(ok.calls[0]).toEqual({ key: "onb:applyPreset", args: [["coder", "office"]] });
    const bad = fake(["onb"], { "onb:applyPreset": { ok: false, message: "ghi cấu hình thất bại" } });
    await expect(createOnbApi(bad.t).applyPreset(["coder"])).rejects.toThrow("ghi cấu hình thất bại");
    const none = fake(["onb"], { "onb:applyPreset": undefined });
    await expect(createOnbApi(none.t).applyPreset(["coder"])).resolves.toBeUndefined();
  });

  it("applyPreset GHI bản vá main trả về qua settings:set (lỗi cũ: bản vá bị bỏ, preset không bao giờ có hiệu lực)", async () => {
    const patch = { modules: { agents: true, calendar: true }, hiddenTabs: ["clip"], tabOrder: ["agents"] };
    const f = fake(["onb"], { "onb:applyPreset": { ok: true, ids: ["coder"], patch }, "settings:set": { restartNeeded: false } });
    await createOnbApi(f.t).applyPreset(["coder"]);
    expect(f.calls.map((c) => c.key)).toEqual(["onb:applyPreset", "settings:set"]);
    expect(f.calls[1]!.args).toEqual([patch]);
    // bản vá rỗng (đã đúng sẵn) thì không ghi gì
    const empty = fake(["onb"], { "onb:applyPreset": { ok: true, ids: ["coder"], patch: {} } });
    await createOnbApi(empty.t).applyPreset(["coder"]);
    expect(empty.calls.map((c) => c.key)).toEqual(["onb:applyPreset"]);
    // ghi lỗi → báo lỗi (giao diện ở lại bước, cho thử lại)
    const fail = fake(["onb"], { "onb:applyPreset": { ok: true, patch }, "settings:set": new Error("không ghi được") });
    await expect(createOnbApi(fail.t).applyPreset(["coder"])).rejects.toThrow("không ghi được");
  });

  it("thiếu namespace onb: lệnh Thử ngay báo OnbUnavailableError, không giả vờ thành công", async () => {
    const { t, calls } = fake([], {});
    const api = createOnbApi(t);
    for (const fn of [api.tryNotification, api.tryMeeting, api.tryMusic, api.presets]) await expect(fn()).rejects.toBeInstanceOf(OnbUnavailableError);
    await expect(api.applyPreset(["coder"])).rejects.toBeInstanceOf(OnbUnavailableError);
    expect(calls).toHaveLength(0);
  });

  it("lệnh thử: thành công khi không ném; ok:false → lỗi kèm thông điệp", async () => {
    const { t, calls } = fake(["onb"], { "onb:tryNotification": true, "onb:tryMeeting": { ok: true }, "onb:tryMusic": { ok: false, error: "no-media" }, "state:get": { arb: { hidden: [] } } });
    const api = createOnbApi(t, { settleMs: 0 });
    expect(await api.tryNotification()).toEqual({});
    expect(await api.tryMeeting()).toEqual({});
    await expect(api.tryMusic()).rejects.toThrow("no-media");
    // sau mỗi lần gửi thành công, đọc state:get để biết island có hiện mục thử không; gửi lỗi thì không đọc
    expect(calls.map((c) => c.key)).toEqual(["onb:tryNotification", "state:get", "onb:tryMeeting", "state:get", "onb:tryMusic"]);
  });

  it("checkNotifAccess: ưu tiên onb; chưa có onb thì dùng notif:access sẵn có", async () => {
    const a = fake(["onb", "notif"], { "onb:checkNotifAccess": { status: "Denied", blockedApps: ["Teams", "Zalo"] } });
    expect(await createOnbApi(a.t).checkNotifAccess()).toEqual({ level: "denied", blockedApps: ["Teams", "Zalo"] });
    const b = fake(["notif"], { "notif:access": { status: "Allowed", running: true, mirror: true, count: 0 } });
    expect(await createOnbApi(b.t).checkNotifAccess()).toEqual({ level: "allowed", blockedApps: [] });
    expect(b.calls[0]?.key).toBe("notif:access");
    const c = fake([], {});
    await expect(createOnbApi(c.t).checkNotifAccess()).rejects.toBeInstanceOf(OnbUnavailableError);
  });

  it("chuẩn hóa quyền thông báo cho nhiều dạng trả về", () => {
    expect(normalizeNotifAccess({ status: "Allowed" }).level).toBe("allowed");
    expect(normalizeNotifAccess({ status: "Denied" }).level).toBe("denied");
    expect(normalizeNotifAccess({ status: "unsupported" }).level).toBe("unsupported");
    expect(normalizeNotifAccess({ status: "Unspecified" }).level).toBe("unknown");
    expect(normalizeNotifAccess({ ok: true }).level).toBe("allowed");
    expect(normalizeNotifAccess({ ok: false }).level).toBe("denied");
    expect(normalizeNotifAccess({ allowed: true }).level).toBe("allowed");
    expect(normalizeNotifAccess(null).level).toBe("unknown");
    expect(normalizeNotifAccess({ status: "Allowed", blocked: ["A", 5, "B"] }).blockedApps).toEqual(["A", "B"]);
  });

  it("hook Claude Code: gọi hooks:install(false); lỗi từ main thành ngoại lệ", async () => {
    const ok = fake([], { "hooks:install": { ok: true, message: "Đã cài hook." } });
    expect(await createOnbApi(ok.t).installClaudeHook()).toEqual({ ok: true, message: "Đã cài hook." });
    expect(ok.calls[0]).toEqual({ key: "hooks:install", args: [false] });
    const bad = fake([], { "hooks:install": { ok: false, message: "settings.json hỏng" } });
    await expect(createOnbApi(bad.t).installClaudeHook()).rejects.toThrow("settings.json hỏng");
  });

  it("Codex: trạng thái, cài hook (cờ thiếu Node), thử kết nối", async () => {
    const view = normalizeCodex({ dirExists: true, cliVersion: "0.9.1", hooks: { state: "on" }, node: true });
    expect(view).toEqual({ found: true, installed: true, partial: false, version: "0.9.1", nodeMissing: false });
    expect(normalizeCodex({ dirExists: false, cliVersion: null, hooks: { state: "missing" } }).found).toBe(false);
    expect(normalizeCodex({ dirExists: true, hooks: { state: "partial" }, node: false })).toMatchObject({ partial: true, nodeMissing: true, installed: false });
    expect(normalizeCodex(undefined).found).toBe(false);

    const f = fake(["codex"], {
      "codex:hooks-install": (p: unknown) => (p === false ? { ok: true, changed: true, backup: null, nodeMissing: true } : new Error("x")),
      "codex:test": { ok: false, steps: [{ id: "codex", ok: true }, { id: "deliver", ok: false }] },
    });
    const api = createOnbApi(f.t);
    expect(await api.installCodexHook()).toEqual({ ok: true, message: "nodeMissing" });
    expect(await api.testCodex()).toEqual({ ok: false, failed: ["deliver"] });
    const bad = fake(["codex"], { "codex:hooks-install": { ok: false, error: "no-codex", message: "Không thấy Codex" } });
    await expect(createOnbApi(bad.t).installCodexHook()).rejects.toThrow("Không thấy Codex");
  });

  it("setSettings gọi settings:set với đúng bản vá", async () => {
    const f = fake([], { "settings:set": { restartNeeded: false } });
    await createOnbApi(f.t).setSettings({ onboarded: true });
    expect(f.calls[0]).toEqual({ key: "settings:set", args: [{ onboarded: true }] });
  });

  it("assertOk bỏ qua kết quả không phải {ok:false}", () => {
    expect(() => assertOk(undefined, "x")).not.toThrow();
    expect(() => assertOk(true, "x")).not.toThrow();
    expect(() => assertOk({ ok: false }, "dự phòng")).toThrow("dự phòng");
  });

  it("windowTransport đọc window.island.<ns>.invoke và báo thiếu namespace", async () => {
    const seen: unknown[][] = [];
    const w = { island: { onb: { invoke: (...a: unknown[]) => { seen.push(a); return Promise.resolve("ok"); } }, invoke: (...a: unknown[]) => Promise.resolve(a) } };
    const t = windowTransport(w);
    expect(t.has("onb")).toBe(true);
    expect(t.has("nope")).toBe(false);
    expect(await t.call("onb", "presets", 1)).toBe("ok");
    expect(seen).toEqual([["presets", 1]]);
    expect(await t.raw("settings:set", { a: 1 })).toEqual(["settings:set", { a: 1 }]);
    await expect(t.call("nope", "x")).rejects.toBeInstanceOf(OnbUnavailableError);
    await expect(windowTransport({}).raw("x")).rejects.toBeInstanceOf(OnbUnavailableError);
  });
});

describe("Thử ngay: island có thật sự hiện mục thử? (hồ sơ Họp/Game/Vắng mặt có thể ẩn)", () => {
  const raw = (st: unknown): Pick<OnbTransport, "raw"> => ({ raw: async () => { if (st instanceof Error) throw st; return st; } });
  it("không bị ẩn → {} (đã hiện)", async () => {
    expect(await checkTryVisible(raw({ arb: { hidden: [] } }), "try:music", 0)).toEqual({});
    expect(await checkTryVisible(raw({ arb: { hidden: [{ key: "try:meeting", shown: false }] } }), "try:music", 0)).toEqual({});
    expect(await checkTryVisible(raw({ arb: { hidden: [{ key: "try:music", shown: true }] } }), "try:music", 0)).toEqual({});
  });
  it("bị hồ sơ ẩn → hiện tên hồ sơ (không nói 'đã gửi' khi chẳng thấy gì)", async () => {
    const st = { arb: { hidden: [{ key: "try:notification", shown: false }] }, data: { profile: { primary: { name: "Vắng mặt" } } } };
    expect(await checkTryVisible(raw(st), "try:notification", 0)).toEqual({ hiddenBy: "Vắng mặt" });
    expect(await checkTryVisible(raw({ arb: { hidden: [{ key: "try:notification", shown: false }] } }), "try:notification", 0)).toEqual({ hiddenBy: "?" });
  });
  it("không đọc được trạng thái → coi như hiện (không báo oan)", async () => {
    expect(await checkTryVisible(raw(new Error("x")), "try:music", 0)).toEqual({});
    expect(await checkTryVisible(raw(undefined), "try:music", 0)).toEqual({});
  });
  it("tryNotification/tryMeeting/tryMusic trả kết quả đó", async () => {
    const t = fake(["onb"], { "onb:tryMusic": { ok: true }, "state:get": { arb: { hidden: [{ key: "try:music", shown: false }] }, data: { profile: { primary: { name: "Game" } } } } });
    expect(await createOnbApi(t.t, { settleMs: 0 }).tryMusic()).toEqual({ hiddenBy: "Game" });
  });
});
