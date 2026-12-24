// Phiên đám mây của app Claude: "Mở cửa sổ" mở đúng hội thoại qua liên kết claude:// (đi qua bộ lọc lược đồ), không dò cửa sổ.
import { beforeEach, describe, expect, it, vi } from "vitest";

const UUID = "0f8fad5b-d9cb-469f-a165-70867728950e";
const st = { opened: [] as string[], fail: false, seen: [] as string[], probed: 0 };
vi.mock("electron", () => ({ app: {}, BrowserWindow: {}, ipcMain: {}, session: {}, shell: { openExternal: async (u: string) => { if (st.fail) throw new Error("x"); st.opened.push(u); } } }));
vi.mock("../../src/platform", () => ({ focusWindow: async () => { st.probed++; return { ok: true, message: "" }; } }));
vi.mock("../../src/main/integrate", () => ({ safeSend: () => true }));
vi.mock("../../src/main/profiles/foreground-shared", () => ({ foregroundWindowNow: () => undefined }));
vi.mock("../../src/main/app/context", () => ({ ctx: { settings: {} }, store: { get: (id: string) => ({ id }) } }));
vi.mock("../../src/main/app/notice-state", () => ({ markSessionSeen: (id: string) => { st.seen.push(id); } }));
vi.mock("../../src/main/app/snapshot", () => ({ agentBoard: () => ({ items: [] }), pushState: () => {}, views: () => [] }));

import { focusSession } from "../../src/main/app/session-focus";

describe("focusSession: phiên đám mây", () => {
  beforeEach(() => { st.opened = []; st.fail = false; st.seen = []; st.probed = 0; });
  it("hội thoại: mở đúng trang chat và đánh dấu đã xem", async () => {
    expect((await focusSession(`cloud-${UUID}`)).ok).toBe(true);
    expect(st.opened).toEqual([`claude://claude.ai/chat/${UUID}`]);
    expect(st.seen).toEqual([`cloud-${UUID}`]);
    expect(st.probed).toBe(0);
  });
  it("Cowork hoặc mã lạ: chỉ mở app, không chèn mã vào liên kết", async () => {
    await focusSession("cloud-cowork-cse_09Zz");
    expect(st.opened).toEqual(["claude://claude.ai/"]);
  });
  it("hệ điều hành không mở được: báo lỗi, chưa đánh dấu đã xem", async () => {
    st.fail = true;
    expect(await focusSession(`cloud-${UUID}`)).toMatchObject({ ok: false, reason: "error" });
    expect(st.seen).toEqual([]);
  });
});
