import { afterEach, describe, expect, it } from "vitest";
import { createInboxService, type QuietContext } from "../../src/main/inbox/service";
import { InboxStore } from "../../src/main/inbox/store";
import { createAgentSource } from "../../src/main/inbox/sources/agent";
import { createWindowsToastSource, type ToastHooks } from "../../src/main/inbox/sources/windows-toast";
import { DEFAULT_INBOX_SETTINGS } from "../../src/core/inbox-ipc";

type Hooks = Parameters<ToastHooks["attach"]>[0];
const stores: InboxStore[] = [];
afterEach(() => { for (const s of stores.splice(0)) s.close(); });

async function setup() {
  let t = 1_700_000_000_000;
  const store = await InboxStore.open({ persist: false, now: () => t });
  stores.push(store);
  let hooks: Hooks | undefined;
  const th: ToastHooks = { platform: "win32", attach: (h) => { hooks = h; return () => { hooks = undefined; }; }, resync: () => true, showTestToast: async () => true };
  const settings = { ...DEFAULT_INBOX_SETTINGS };
  const ctx: QuietContext = { dnd: false, dndOwners: [], locked: false, screenShare: false, fullscreen: false };
  const svc = createInboxService({
    store, sources: [createWindowsToastSource(th, () => true), createAgentSource()], now: () => t, rand: () => 0.5, log: () => {},
    settings: () => settings, saveSettings: (p) => Object.assign(settings, p), context: () => ctx, onChanged: () => {}, remind: () => {}, openLink: () => true, openFix: () => {},
  });
  await svc.start();
  hooks!.access("Allowed");
  return { svc, hooks: () => hooks!, advance: (ms: number) => { t += ms; } };
}
const toast = (i: number, title: string, body: string) => ({ winId: i, app: "Zalo", aumid: "Zalo.App", title, body, at: 1_700_000_000_000 + i * 1000 });

describe("rv4: tắt tiếng cuộc trò chuyện phải áp dụng cho tin MỚI của cuộc đó", () => {
  it("mark(mute-conversation) → tin sau cùng cuộc trò chuyện là silent (lý do muted-conversation); cuộc khác không bị ảnh hưởng; bỏ tắt tiếng thì trở lại", async () => {
    const x = await setup();
    x.hooks().add(toast(1, "Nhóm A", "tin một"));
    const first = x.svc.list({ filter: "all", limit: 10 }).items[0]!;
    expect(x.svc.mark(first.id, "mute-conversation")).toBe(true);

    x.advance(5_000);
    x.hooks().add(toast(2, "Nhóm A", "tin hai gấp lắm"));
    x.hooks().add(toast(3, "Nhóm B", "tin của nhóm khác"));
    const all = [...x.svc.list({ filter: "all", limit: 10 }).items, ...x.svc.list({ filter: "silenced", limit: 10 }).items];
    const a2 = all.find((i) => i.preview === "tin hai gấp lắm")!;
    const b = all.find((i) => i.preview === "tin của nhóm khác")!;
    expect(x.svc.explain(a2.id)!.verdict).toBe("silent");
    expect(x.svc.explain(a2.id)!.reasons.map((r) => r.code)).toContain("muted-conversation");
    expect(x.svc.explain(b.id)!.verdict).not.toBe("silent");

    expect(x.svc.mark(first.id, "unmute-conversation")).toBe(true);
    x.advance(5_000);
    x.hooks().add(toast(4, "Nhóm A", "tin ba"));
    const a3 = [...x.svc.list({ filter: "all", limit: 10 }).items].find((i) => i.preview === "tin ba")!;
    expect(x.svc.explain(a3.id)!.verdict).not.toBe("silent");
  });
});
