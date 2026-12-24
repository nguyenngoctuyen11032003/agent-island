// Hộp thư: iconKey + tên app đúng chữ hoa (chỉ để HIỂN THỊ; logicalSource, gộp trùng, tắt tiếng không đổi).
import { afterEach, describe, expect, it } from "vitest";
import { createInboxService, type QuietContext, type ServiceDeps } from "../../src/main/inbox/service";
import { InboxStore } from "../../src/main/inbox/store";
import { createAgentSource } from "../../src/main/inbox/sources/agent";
import { createWindowsToastSource, type ToastAdd, type ToastHooks } from "../../src/main/inbox/sources/windows-toast";
import { DEFAULT_INBOX_SETTINGS } from "../../src/core/inbox-ipc";
import { iconKeyOf } from "../../src/core/app-identity";

type Hooks = Parameters<ToastHooks["attach"]>[0];
const stores: InboxStore[] = [];
afterEach(() => { for (const s of stores.splice(0)) s.close(); });

const PWA = "Chrome._crx_pommaclcbflboakcipcmmndhcj";
const NAMES: Record<string, string> = { "longpk.unikey.win8": "UniKeyNT", [PWA]: "Google Chat", Chrome: "Google Chrome", "com.vng.zalo": "Zalo PC" };

async function setup(withIdentity = true) {
  const t = 1_700_000_000_000;
  let clock = t;
  const store = await InboxStore.open({ persist: false, now: () => clock });
  stores.push(store);
  let hooks: Hooks | undefined;
  const th: ToastHooks = { platform: "win32", attach: (h) => { hooks = h; return () => {}; }, resync: () => true, showTestToast: async () => true };
  const agent = createAgentSource();
  const ctx: QuietContext = { dnd: false, dndOwners: [], locked: false, screenShare: false, fullscreen: false };
  const counts: number[] = [];
  const deps: ServiceDeps = {
    store, sources: [createWindowsToastSource(th, () => true), agent], now: () => clock, log: () => {},
    settings: () => DEFAULT_INBOX_SETTINGS, saveSettings: () => DEFAULT_INBOX_SETTINGS,
    context: () => ctx, onChanged: (c) => counts.push(c.total), remind: () => {}, openLink: () => true, openFix: () => {},
    ...(withIdentity ? { appIdentity: (a: string) => ({ iconKey: iconKeyOf(a), ...(NAMES[a] ? { name: NAMES[a] } : {}) }) } : {}),
  };
  const svc = createInboxService(deps);
  await svc.start();
  let n = 0;
  const add = (app: string, aumid: string, o: Partial<ToastAdd> = {}) => { n++; hooks!.add({ winId: n, app, aumid, title: `Người ${n}`, body: `tin ${n}`, at: t + n, ...o }); };
  const list = () => svc.list({ filter: "all", limit: 50 }).items;
  const by = (title: string) => list().find((i) => i.title === title)!;
  return { svc, store, ctx, counts, add, list, by, agent, minute: () => { clock += 60_000; } };
}

describe("InboxView: icon và tên app", () => {
  it("tin toast có iconKey (không lộ AUMID); tin agent và toast không AppInfo thì không", async () => {
    const x = await setup();
    x.add("UniKeyNT", "longpk.unikey.win8");
    x.add("", "");
    x.agent.push({ type: "done", sessionId: "s1", project: "p", at: 1_700_000_000_000 });
    expect(x.by("Người 1").iconKey).toBe(iconKeyOf("longpk.unikey.win8"));
    expect(x.by("Người 2")).not.toHaveProperty("iconKey");
    expect(x.list().filter((i) => i.iconKey)).toHaveLength(1);
    expect(JSON.stringify(x.list())).not.toMatch(/longpk\.unikey\.win8"/);
  });

  it("app lạ và PWA dùng tên thật; trình duyệt thường và nguồn đã biết giữ nhãn cũ; logicalSource không đổi", async () => {
    const x = await setup();
    x.add("UniKeyNT", "longpk.unikey.win8");
    x.add("Google Chat", PWA);
    x.add("Google Chrome", "Chrome");
    x.add("Zalo PC", "com.vng.zalo");
    const got = ["Người 1", "Người 2", "Người 3", "Người 4"].map((t) => [x.by(t).sourceLabel, x.by(t).logicalSource]);
    expect(got).toEqual([["UniKeyNT", "app:unikeynt"], ["Google Chat", "browser"], ["Trình duyệt", "browser"], ["Zalo", "zalo"]]);
    // PWA đổi tên hiển thị nhưng "không hiện loại này" vẫn áp cho cả trình duyệt: giao diện phải nói rõ phạm vi đó.
    expect(["Người 1", "Người 2", "Người 3", "Người 4"].map((t) => x.by(t).muteScope)).toEqual([undefined, "Trình duyệt", undefined, undefined]);
  });

  it("chưa tra được tên: giữ nhãn như trước", async () => {
    const x = await setup(false);
    x.add("UniKeyNT", "longpk.unikey.win8");
    x.add("Google Chat", PWA);
    expect(x.by("Người 1").sourceLabel).toBe("Unikeynt");
    expect(x.by("Người 2").sourceLabel).toBe("Trình duyệt");
    expect(x.by("Người 1")).not.toHaveProperty("iconKey");
  });

  it("tắt tiếng theo nguồn logic vẫn áp cho PWA như trước (đổi tên chỉ là hiển thị)", async () => {
    const x = await setup();
    x.add("Google Chrome", "Chrome");
    x.svc.mark(x.by("Người 1").id, "never-show-kind");
    x.add("Google Chat", PWA);
    expect(x.store.activeMutes(1_700_000_000_000).map((m) => m.target)).toEqual(["browser"]);
    expect(x.store.query({ filter: "silenced", limit: 10 }).items.some((i) => i.title === "Người 2")).toBe(true);
  });

  it("bản tóm tắt 'Bạn đã bỏ lỡ' cũng dùng tên đúng chữ hoa", async () => {
    const x = await setup();
    x.ctx.dnd = true;
    x.add("UniKeyNT", "longpk.unikey.win8", { title: "Lan" });
    x.minute(); x.svc.tick();
    x.ctx.dnd = false;
    x.minute(); x.svc.tick();
    expect(x.svc.digest()?.groups.map((g) => g.sourceLabel)).toEqual(["UniKeyNT"]);
  });

  it("refresh() báo giao diện hỏi lại (khi tên app vừa tra xong)", async () => {
    const x = await setup();
    const before = x.counts.length;
    x.svc.refresh();
    expect(x.counts.length).toBe(before + 1);
  });
});
