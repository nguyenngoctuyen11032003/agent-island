// Hộp thư với thông báo của trang web: tên trang, icon trang, vẫn là "Trình duyệt" cho tắt tiếng; toast không AUMID giữ tên app.
import { afterEach, describe, expect, it } from "vitest";
import { createInboxService, type QuietContext, type ServiceDeps } from "../../src/main/inbox/service";
import { InboxStore } from "../../src/main/inbox/store";
import { createWindowsToastSource, toastToRaw, type ToastAdd, type ToastHooks } from "../../src/main/inbox/sources/windows-toast";
import { DEFAULT_INBOX_SETTINGS, type InboxView } from "../../src/core/inbox-ipc";
import { iconKeyOf, showsAppName } from "../../src/core/app-identity";
import { logicalSourceOf } from "../../src/core/inbox-normalize";

type Hooks = Parameters<ToastHooks["attach"]>[0];
const stores: InboxStore[] = [];
afterEach(() => { for (const s of stores.splice(0)) s.close(); });

const NAMES: Record<string, string> = { Browser: "Cốc Cốc", MSEdge: "Microsoft Edge", "308046B0AF4A39CB": "Firefox" };

async function setup(more: Partial<ServiceDeps> = {}, quiet: Partial<QuietContext> = {}) {
  const t = 1_700_000_000_000;
  const store = await InboxStore.open({ persist: false, now: more.now ?? (() => t) });
  stores.push(store);
  let hooks: Hooks | undefined;
  const th: ToastHooks = { platform: "win32", attach: (h) => { hooks = h; return () => {}; }, resync: () => true, showTestToast: async () => true };
  const ctx: QuietContext = { dnd: false, dndOwners: [], locked: false, screenShare: false, fullscreen: false, ...quiet };
  const opened: unknown[] = [];
  const deps: ServiceDeps = {
    store, sources: [createWindowsToastSource(th, () => true)], now: () => t, log: () => {},
    settings: () => DEFAULT_INBOX_SETTINGS, saveSettings: () => DEFAULT_INBOX_SETTINGS,
    context: () => ctx, onChanged: () => {}, remind: () => {}, openLink: (l) => { opened.push(l); return true; }, openFix: () => {},
    appIdentity: (a) => ({ iconKey: iconKeyOf(a), ...(NAMES[a] ? { name: NAMES[a] } : {}) }),
    siteIcon: (host) => iconKeyOf(`web:${host}`),
    ...more,
  };
  const svc = createInboxService(deps);
  await svc.start();
  let n = 0;
  const add = (o: Partial<ToastAdd>) => { n++; hooks!.add({ winId: n, app: "Cốc Cốc", aumid: "Browser", title: `Người ${n}`, body: `tin ${n}`, at: t + n, ...o }); };
  const list = () => svc.list({ filter: "all", limit: 50 }).items;
  const by = (title: string) => list().find((i) => i.title === title)!;
  return { svc, store, add, list, by, opened };
}

describe("thông báo của trang web trong hộp thư", () => {
  it("tên và icon của trang; vẫn thuộc 'Trình duyệt'; mở đúng trình duyệt", async () => {
    const x = await setup();
    x.add({ aumid: "MSEdge", app: "www.facebook.com", site: "www.facebook.com" });
    const v = x.by("Người 1");
    expect(v).toMatchObject({ sourceLabel: "Facebook", iconKey: iconKeyOf("web:www.facebook.com"), logicalSource: "browser", muteScope: "Trình duyệt" });
    expect(JSON.stringify(x.list())).not.toContain("|web=");
    x.svc.open(v.id);
    expect(x.opened).toEqual([{ kind: "aumid", aumid: "MSEdge" }]);
  });

  it("trang lạ: nhãn là miền, không viết hoa thành 'Www.'", async () => {
    const x = await setup();
    x.add({ site: "www.vnexpress.net" });
    expect(x.by("Người 1").sourceLabel).toBe("vnexpress.net");
  });

  it("tắt 'Trình duyệt' áp cho trang, Cốc Cốc, Edge gói và Firefox", async () => {
    const x = await setup();
    x.add({});
    x.svc.mark(x.by("Người 1").id, "never-show-kind");
    x.add({ site: "chat.zalo.me" });
    x.add({ aumid: "308046B0AF4A39CB", app: "Firefox" });
    x.add({ aumid: "Microsoft.MicrosoftEdge.Stable_8wekyb3d8bbwe!App", app: "Microsoft Edge" });
    expect(x.store.query({ filter: "silenced", limit: 10 }).items.map((i) => i.logicalSource)).toEqual(["browser", "browser", "browser"]);
  });

  it("Cốc Cốc và Firefox giữ tên riêng, nói rõ phạm vi tắt là trình duyệt", async () => {
    const x = await setup();
    x.add({});
    x.add({ aumid: "308046B0AF4A39CB", app: "Firefox" });
    x.add({ aumid: "MSEdge", app: "Microsoft Edge" });
    expect(["Người 1", "Người 2", "Người 3"].map((t) => [x.by(t).sourceLabel, x.by(t).muteScope])).toEqual([["Cốc Cốc", "Trình duyệt"], ["Firefox", "Trình duyệt"], ["Trình duyệt", undefined]]);
  });

  it("cùng người gửi, cùng chữ ở hai trang: hai cuộc trò chuyện; cùng trang thấy lại (bổ sung trang muộn): không nhân đôi", async () => {
    const x = await setup();
    x.add({ title: "Lan", site: "www.facebook.com" });
    x.add({ title: "Lan", site: "chat.zalo.me" });
    expect(new Set(x.list().map((i) => i.conversationId)).size).toBe(2);
    const y = await setup();
    y.add({ winId: 5, title: "Lan", body: "chào", at: 1_700_000_000_000 });
    y.add({ winId: 5, title: "Lan", body: "chào", at: 1_700_000_000_000, site: "www.facebook.com", replay: true });
    expect(y.list()).toHaveLength(1);
    expect(y.list()[0]!.sourceLabel).toBe("Facebook");
  });
});

describe("trang lạ trên các bề mặt tự hiện (thẻ nhắc, viên thuốc) khi riêng tư hoặc chia sẻ màn hình", () => {
  const BANK = "private-bank.example";
  async function run(privacy: boolean, screenShare: boolean) {
    const keys: Array<string | undefined> = [];
    const reminds: InboxView[] = [];
    let at = 1_700_000_000_000;
    let shared = false;
    const x = await setup({
      now: () => at, privacy: () => privacy,
      context: () => ({ dnd: false, dndOwners: [], locked: false, screenShare: shared, fullscreen: false }),
      settings: () => ({ ...DEFAULT_INBOX_SETTINGS, vipNames: ["Người 1", "Người 2"] }),
      onChanged: (_c, _p, k) => { keys.push(k); }, remind: (v) => { reminds.push(v); },
    });
    shared = screenShare;
    x.add({ aumid: "MSEdge", app: BANK, site: BANK });
    const unknown = keys.at(-1);
    x.add({ aumid: "MSEdge", app: "www.facebook.com", site: "www.facebook.com" });
    const known = keys.at(-1);
    at += 3_600_000;
    return { ...x, unknown, known, keys, reminds };
  }

  it("riêng tư: viên thuốc dùng icon trình duyệt; trang trong bảng và danh sách hộp thư giữ nguyên", async () => {
    const x = await run(true, false);
    expect(x.unknown).toBe(iconKeyOf("MSEdge"));
    expect(x.known).toBe(iconKeyOf("web:www.facebook.com"));
    expect(x.by("Người 1").sourceLabel).toBe(BANK); // giao diện hộp thư tự làm mờ miền
  });
  it("đang chia sẻ màn hình: như riêng tư", async () => {
    expect((await run(false, true)).unknown).toBe(iconKeyOf("MSEdge"));
  });
  it("bình thường: icon của trang", async () => {
    expect((await run(false, false)).unknown).toBe(iconKeyOf(`web:${BANK}`));
  });
  it("bật riêng tư sau khi tin đã đến: nhịp kế tiếp đổi icon viên thuốc", async () => {
    let on = false;
    const keys: Array<string | undefined> = [];
    const x = await setup({ privacy: () => on, onChanged: (_c, _p, k) => { keys.push(k); } });
    x.add({ aumid: "MSEdge", app: BANK, site: BANK });
    on = true;
    x.svc.tick();
    expect(keys.at(-1)).toBe(iconKeyOf("MSEdge"));
  });
  it("thẻ nhắc khi riêng tư: nhãn là trình duyệt, không phải miền", async () => {
    const x = await run(true, false);
    x.svc.tick();
    expect(x.reminds.length).toBeGreaterThan(0);
    expect(JSON.stringify(x.reminds)).not.toContain(BANK);
    expect(JSON.stringify(x.reminds)).not.toContain(iconKeyOf(`web:${BANK}`));
  });
});

describe("tắt tiếng lưu từ bản trước (nguồn khi đó khác)", () => {
  const silenced = (x: Awaited<ReturnType<typeof setup>>) => x.store.query({ filter: "silenced", limit: 20 }).items.map((i) => i.title).sort();
  const FIREFOX = "308046B0AF4A39CB";

  it("'app:Cốc Cốc' chỉ áp cho Cốc Cốc, không lan sang trình duyệt khác", async () => {
    const x = await setup();
    x.store.setMute("logical_source", "app:Cốc Cốc", "mute", null, "user");
    x.add({});
    x.add({ aumid: "MSEdge", app: "Microsoft Edge" });
    x.add({ aumid: FIREFOX, app: "Firefox" });
    expect(silenced(x)).toEqual(["Người 1"]);
  });
  it("'app:Firefox' chỉ áp cho Firefox", async () => {
    const x = await setup();
    x.store.setMute("logical_source", "app:firefox", "mute", null, "user");
    x.add({});
    x.add({ aumid: FIREFOX, app: "Firefox" });
    expect(silenced(x)).toEqual(["Người 2"]);
  });
  it("'windows-toast' (nguồn chung 'Windows' cũ) vẫn áp cho toast không AUMID, không áp cho toast có AUMID", async () => {
    const x = await setup();
    x.store.setMute("logical_source", "windows-toast", "mute", null, "user");
    x.add({ aumid: undefined, app: "Ứng dụng lạ" });
    x.add({ aumid: "MSEdge", app: "Microsoft Edge" });
    expect(silenced(x)).toEqual(["Người 1"]);
  });
});

describe("toastToRaw", () => {
  const base: ToastAdd = { winId: 7, app: "Cốc Cốc", aumid: "Browser", title: "Lan", body: "hẹn", at: 5 };
  it("id ngoài giữ AUMID tiến trình đọc đã thấy, để lần bổ sung trang không thành tin mới", () => {
    expect(toastToRaw({ ...base, aumid: "MSEdge", idAumid: "" }, true).externalId).toBe("|7|5");
    expect(toastToRaw({ ...base, site: "www.facebook.com" }, true).externalId).toBe("Browser|7|5");
  });
  it("không có AUMID dùng được: giữ tên app làm nguồn, không gộp hết vào 'Windows'", () => {
    const r = toastToRaw({ ...base, aumid: undefined, app: "www.facebook.com" }, false);
    expect(r.logicalSource).toBe("app:www.facebook.com");
    expect(toastToRaw({ ...base, aumid: undefined, app: "" }, false).logicalSource).toBeUndefined();
  });
  it("phân loại trình duyệt", () => {
    const of = (a: string) => logicalSourceOf({ sourceId: "windows-toast", channel: "windows-toast", routeHint: a });
    for (const a of ["Browser", "Browser.UserData.Profile1", "Microsoft.MicrosoftEdge.Stable_8wekyb3d8bbwe!App", "308046B0AF4A39CB", "E7CF176E110C211B"]) expect(of(a)).toBe("browser");
    expect(of("BrowserStack.App")).toBe("app:browserstack.app");
    expect(toastToRaw({ ...base, aumid: "6F193CCC56814779", app: "Firefox" }, true).logicalSource).toBe("browser");
    expect(showsAppName("browser", "Browser")).toBe(true);
    expect(showsAppName("browser", "308046B0AF4A39CB")).toBe(true);
    expect(showsAppName("browser", "MSEdge")).toBe(false);
  });
});
