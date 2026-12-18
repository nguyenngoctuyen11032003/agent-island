import { describe, expect, it } from "vitest";
import { DATA_SOURCE_IDS, NS_NOT_A_SOURCE, describeSources } from "../../src/core/priv-sources";
import type { ConnSettingsSnapshot } from "../../src/core/priv-connections";
import { DEFAULTS } from "../../src/main/settings";
import { FRAGMENTS, loadFeatures } from "../../src/main/settings-fragments";

const base = (): ConnSettingsSnapshot & { features: Record<string, Record<string, unknown>> } => ({
  modules: { ...DEFAULTS.modules }, assistantProvider: DEFAULTS.assistantProvider, approveFromIsland: DEFAULTS.approveFromIsland,
  features: structuredClone(loadFeatures(undefined)) as Record<string, Record<string, unknown>>,
});
/** Mảnh cài đặt (ns) → nguồn dữ liệu nhận nó. Mảnh mới có dataNotice mà không thêm vào đây hoặc NS_NOT_A_SOURCE thì test đỏ. */
const NS_TO_SOURCE: Record<string, string> = {
  notifications: "notif", inbox: "inbox", calendar: "calendar", clip: "clip", tasks: "tasks", notes: "notes", focus: "focus", shelf: "shelf",
  media: "lyrics", agents: "agents", assistant: "assistant", pairing: "phone", la: "la", lnc: "launcher", profiles: "profiles", work: "work", priv: "otp", smart: "smart", cu: "cu",
};
const get = (list: ReturnType<typeof describeSources>, id: string) => list.find((s) => s.id === id)!;

describe("describeSources", () => {
  it("mọi mảnh cài đặt có dataNotice đều được một nguồn nhận hoặc bị loại có lý do (mảnh mới không bị bỏ sót)", () => {
    const withNotice = FRAGMENTS.filter((f) => (f as { dataNotice?: unknown }).dataNotice).map((f) => f.ns);
    expect(withNotice.length).toBeGreaterThan(10);
    const missing = withNotice.filter((ns) => !(ns in NS_TO_SOURCE) && !(ns in NS_NOT_A_SOURCE));
    expect(missing, `mảnh chưa được trang Riêng tư nhắc tới: ${missing.join(", ")}`).toEqual([]);
    for (const src of Object.values(NS_TO_SOURCE)) expect(DATA_SOURCE_IDS as readonly string[]).toContain(src);
    for (const ns of Object.keys(NS_NOT_A_SOURCE)) expect(Object.keys(NS_TO_SOURCE)).not.toContain(ns);
    for (const why of Object.values(NS_NOT_A_SOURCE)) expect(why.length).toBeGreaterThan(5);
  });
  it("mỗi nguồn đúng một lần, theo thứ tự, trang cài đặt hợp lệ", () => {
    const list = describeSources(base());
    expect(list.map((s) => s.id)).toEqual([...DATA_SOURCE_IDS]);
    const pages = new Set(["updates", "calendar", "tools", "peeks", "assistant", "live", "agents", "advanced", "voice", "general", "notify", "inbox", "profiles", "privacy", "smart", "cu"]);
    for (const s of list) expect(pages.has(s.settingsPage), s.id).toBe(true);
  });
  it("mặc định: nguồn nào bật sẵn, nguồn nào tắt sẵn đúng thực tế", () => {
    const list = describeSources(base());
    for (const id of ["notif", "calendar", "clip", "lyrics", "phone", "la"]) expect(get(list, id).enabled, id).toBe(false);
    for (const id of ["inbox", "tasks", "notes", "focus", "shelf", "agents", "assistant", "launcher", "profiles", "otp"]) expect(get(list, id).enabled, id).toBe(true);
    // cờ defaultOn khớp trạng thái mặc định thật của bản cài mới
    for (const s of list) expect(s.defaultOn, s.id).toBe(s.enabled);
  });
  it("thời hạn lưu lấy từ cài đặt, không hard-code", () => {
    const s = base();
    (s.features.inbox as Record<string, unknown>).persist = true;
    (s.features.inbox as Record<string, unknown>).retentionDaysMessages = 3;
    (s.features.clip as Record<string, unknown>).ttlMinutes = 10;
    (s.features.priv as Record<string, unknown>).otpTtlMin = 9;
    (s.features.shelf as Record<string, unknown>).mode = "copy";
    (s.features.shelf as Record<string, unknown>).autoCleanMinutes = 60;
    const list = describeSources(s);
    expect(get(list, "inbox")).toMatchObject({ variant: "disk", keep: { kind: "days", n: 3 } });
    expect(get(list, "clip").keep).toMatchObject({ kind: "minutes", n: 10 });
    expect(get(list, "otp").keep).toMatchObject({ kind: "minutes", n: 9 });
    expect(get(list, "shelf")).toMatchObject({ variant: "copy", keep: { kind: "minutes", n: 60 } });
  });
  it("hộp thư mặc định chỉ lưu trong bộ nhớ; tắt nhật ký quyết định → không giữ", () => {
    const s = base();
    expect(get(describeSources(s), "inbox")).toMatchObject({ variant: "ram", keep: { kind: "session" } });
    (s.features.agents as Record<string, unknown>).decisionLog = { enabled: false };
    expect(get(describeSources(s), "agents")).toMatchObject({ variant: "nolog", keep: { kind: "session" } });
  });
  it("đầu vào rác không làm vỡ", () => {
    for (const bad of [undefined, null, {}, { modules: 5, features: "x" }]) expect(() => describeSources(bad as never)).not.toThrow();
    expect(describeSources({} as never)).toHaveLength(DATA_SOURCE_IDS.length);
  });
});
