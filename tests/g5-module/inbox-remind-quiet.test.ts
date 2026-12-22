import { afterEach, describe, expect, it, vi } from "vitest";
import { createInboxService, type QuietContext, type ServiceDeps } from "../../src/main/inbox/service";
import { InboxStore } from "../../src/main/inbox/store";
import { createAgentSource } from "../../src/main/inbox/sources/agent";
import { DEFAULT_INBOX_SETTINGS } from "../../src/core/inbox-ipc";

// B2: lời nhắc lại của hộp thư không được "đốt" bộ đếm khi đang DND/hồ sơ yên lặng/khóa máy/chia sẻ màn hình/toàn màn hình.
const MIN = 60_000;
const stores: InboxStore[] = [];
afterEach(() => { for (const s of stores.splice(0)) s.close(); });

async function setup(ctx0: Partial<QuietContext> = {}) {
  let t = 1_700_000_000_000;
  const store = await InboxStore.open({ persist: false, now: () => t });
  stores.push(store);
  const agent = createAgentSource();
  const ctx: QuietContext = { dnd: false, dndOwners: [], locked: false, screenShare: false, fullscreen: false, ...ctx0 };
  const reminded = vi.fn();
  const deps: ServiceDeps = {
    store, sources: [agent], now: () => t, rand: () => 0.5, log: () => {},
    settings: () => DEFAULT_INBOX_SETTINGS, saveSettings: () => DEFAULT_INBOX_SETTINGS,
    context: () => ctx, onChanged: () => {}, remind: reminded, openLink: () => true, openFix: () => {},
  };
  const svc = createInboxService(deps);
  await svc.start();
  const advance = (min: number) => { for (let i = 0; i < min; i++) { t += MIN; svc.tick(); } };
  return { svc, agent, ctx, reminded, advance, now: () => t };
}

describe("B2: nhắc lại hộp thư không bị đốt khi yên lặng", () => {
  for (const [name, patch] of [["DND", { dnd: true }], ["hồ sơ yên lặng", { quietProfile: true }], ["khóa máy", { locked: true }], ["chia sẻ màn hình", { screenShare: true }], ["toàn màn hình", { fullscreen: true }]] as const) {
    it(`${name}: 2 giờ im lặng không tiêu hao lần nhắc; hết yên lặng thì nhắc đủ`, async () => {
      const x = await setup();
      x.agent.push({ type: "waiting", sessionId: "s1", project: "p", at: x.now() });
      await new Promise((r) => setTimeout(r, 20));
      Object.assign(x.ctx, patch);
      x.advance(120);
      expect(x.reminded).not.toHaveBeenCalled();
      Object.assign(x.ctx, { dnd: false, quietProfile: false, locked: false, screenShare: false, fullscreen: false });
      x.advance(1);
      expect(x.reminded).toHaveBeenCalledTimes(1); // vẫn còn nguyên lời nhắc: bắn ngay khi hết yên lặng
      x.advance(31); x.advance(31);
      expect(x.reminded.mock.calls.length).toBe(3); // đủ 3 lần như chính sách
    });
  }
  it("không yên lặng thì nhắc đúng mốc 15 phút như cũ", async () => {
    const x = await setup();
    x.agent.push({ type: "waiting", sessionId: "s1", project: "p", at: x.now() });
    await new Promise((r) => setTimeout(r, 20));
    x.advance(14); expect(x.reminded).not.toHaveBeenCalled();
    x.advance(2); expect(x.reminded).toHaveBeenCalledTimes(1);
  });
});
