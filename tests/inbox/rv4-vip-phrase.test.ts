import { afterEach, describe, expect, it } from "vitest";
import { createInboxService, type QuietContext } from "../../src/main/inbox/service";
import { InboxStore } from "../../src/main/inbox/store";
import { createAgentSource } from "../../src/main/inbox/sources/agent";
import { createWindowsToastSource, type ToastHooks } from "../../src/main/inbox/sources/windows-toast";
import { DEFAULT_INBOX_SETTINGS, type InboxSettings } from "../../src/core/inbox-ipc";

type Hooks = Parameters<ToastHooks["attach"]>[0];
const stores: InboxStore[] = [];
afterEach(() => { for (const s of stores.splice(0)) s.close(); });

async function setup(vipNames: string[]) {
  const t = 1_700_000_000_000;
  const store = await InboxStore.open({ persist: false, now: () => t });
  stores.push(store);
  let hooks: Hooks | undefined;
  const th: ToastHooks = { platform: "win32", attach: (h) => { hooks = h; return () => { hooks = undefined; }; }, resync: () => true, showTestToast: async () => true };
  const settings: InboxSettings = { ...DEFAULT_INBOX_SETTINGS, vipNames };
  const ctx: QuietContext = { dnd: false, dndOwners: [], locked: false, screenShare: false, fullscreen: false };
  const svc = createInboxService({
    store, sources: [createWindowsToastSource(th, () => true), createAgentSource()], now: () => t, rand: () => 0.5, log: () => {},
    settings: () => settings, saveSettings: (p) => Object.assign(settings, p), context: () => ctx, onChanged: () => {}, remind: () => {}, openLink: () => true, openFix: () => {},
  });
  await svc.start();
  hooks!.access("Allowed");
  return { svc, hooks: () => hooks! };
}
const toast = (i: number, title: string) => ({ winId: i, app: "Zalo", aumid: "Zalo.App", title, body: "tin " + i, at: 1_700_000_000_000 + i });

describe("rv4: người gửi ưu tiên khớp theo cụm từ trọn vẹn (không khớp nửa chữ)", () => {
  it("VIP \"An\" KHÔNG làm người gửi \"Joanna\" thành ưu tiên, nhưng vẫn khớp \"Nguyễn Văn An\"", async () => {
    const x = await setup(["An"]);
    x.hooks().add(toast(1, "Joanna"));
    x.hooks().add(toast(2, "Nguyễn Văn An"));
    const items = x.svc.list({ filter: "all", limit: 10 }).items;
    expect(items.find((i) => i.senderName === "Joanna" || i.title === "Joanna")?.vip).toBe(false);
    expect(items.find((i) => i.senderName === "Nguyễn Văn An" || i.title === "Nguyễn Văn An")?.vip).toBe(true);
  });
  it("VIP một ký tự (\"B\") bị bỏ qua như vipMatch, không biến mọi người gửi có chữ b thành ưu tiên", async () => {
    const x = await setup(["B"]);
    x.hooks().add(toast(1, "Bình"));
    expect(x.svc.list({ filter: "all", limit: 10 }).items[0]!.vip).toBe(false);
  });
});
