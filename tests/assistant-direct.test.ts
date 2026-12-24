import { describe, expect, it, vi } from "vitest";
vi.mock("electron", () => ({ shell: {}, app: { getPath: () => "" }, globalShortcut: {}, BrowserWindow: class {}, ipcMain: {}, screen: {}, nativeImage: {}, Notification: class {} }));
import type { IslandAction } from "../src/core/actions";
import { groundedAction } from "../src/core/auto-ground";
import { ChatController, type ConverseOut } from "../src/main/chat-controller";
import { ChatStore } from "../src/main/chat-store";
import { appLabelOf, pickOpenTarget } from "../src/main/app/open-target";
import { findSessionId } from "../src/main/app/session-focus";
import type { Entry } from "../src/main/launcher-index";

/** Nhờ gì làm nấy: việc người dùng nói rõ chạy ngay, việc do dữ liệu xúi thì chờ thẻ. */
const HOUR = 3_600_000;
const APPS = ["Google Chrome", "Notepad", "Paint", "Zalo", "Windows PowerShell"].map((label) => ({ label, source: "index" as const }));
const file = (path: string): Entry => { const name = path.split("\\").pop()!; return { name, path, folded: name.normalize("NFD").replace(/\p{M}+/gu, "").replace(/đ/gi, "d").toLowerCase() } as Entry; };
const FILES = [file("D:\\tai-lieu\\báo cáo tháng 5.docx"), file("D:\\tai-lieu\\chrome-setup.exe"), file("D:\\tai-lieu\\cai-dat.ps1")];

async function ask(text: string, reply: IslandAction[], o: { autoAct?: boolean; path?: string } = {}) {
  const store = new ChatStore(); const ran: IslandAction[] = []; let calls = 0;
  const c = new ChatController({
    store, projects: () => [], emit: () => undefined, preview: () => undefined, emitStream: () => undefined, streamThrottleMs: 1, voiceThrottleMs: 1,
    autoAct: () => o.autoAct ?? true, openPath: (q) => ("path" in o ? o.path : pickOpenTarget(q, APPS, FILES)),
    openApp: (t) => (/^mở chrome$/i.test(t) ? { label: "Google Chrome", lang: "vi" } : null),
    runAction: async (a) => { ran.push(a); return { ok: true }; },
    converse: async (): Promise<ConverseOut> => { calls++; return { text: "Ok.", actions: reply, tokens: 1 }; },
  });
  const r = await c.submit(null, text, "text") as { convId: string };
  while (c.busy) await new Promise((x) => setTimeout(x, 2));
  await new Promise((x) => setTimeout(x, 10));
  return { ran, calls, states: store.get(r.convId)!.messages.at(-1)!.actions!.map((a) => a.state) };
}

describe("đích của 'mở X'", () => {
  it("ứng dụng mở theo nhãn, không bị luật chặn .lnk/.exe; tệp theo đường dẫn", () => {
    expect(pickOpenTarget("chrome", APPS, FILES)).toBe("app:Google Chrome");
    expect(pickOpenTarget("nốt pát", APPS, FILES)).toBe("app:Notepad");
    expect(pickOpenTarget("báo cáo tháng 5", APPS, FILES)).toBe("D:\\tai-lieu\\báo cáo tháng 5.docx");
    expect(appLabelOf("app:Zalo")).toBe("Zalo");
    expect(appLabelOf("D:\\app:x")).toBeNull();
  });
  it("tệp thực thi/kịch bản và ứng dụng dòng lệnh không bao giờ thành đích", () => {
    expect(pickOpenTarget("chrome-setup", [], FILES)).toBeUndefined();
    expect(pickOpenTarget("cai-dat", [], FILES)).toBeUndefined();
    expect(pickOpenTarget("powershell", APPS, FILES)).toBeUndefined();
  });
});

describe("tự làm ngay khi người dùng nhờ rõ", () => {
  it("'mở chrome' không cần gọi mô hình", async () => {
    const r = await ask("mở chrome", []);
    expect(r).toMatchObject({ calls: 0, states: ["done"], ran: [{ type: "open", path: "app:Google Chrome" }] });
  });
  it.each<[string, IslandAction]>([
    ["mở giúp mình cái Zalo với", { type: "open", query: "Zalo" }],
    ["hẹn giờ 5 phút luộc trứng", { type: "timer", minutes: 5, label: "luộc trứng" }],
    ["3 giờ chiều nhắc mình họp nhóm", { type: "remind", at: Date.now() + HOUR, text: "Họp nhóm" }],
    ["ghi lại là mai mua sữa", { type: "note", text: "Mai mua sữa" }],
    ["tìm trên mạng giá vàng hôm nay", { type: "search", query: "giá vàng hôm nay" }],
    ["mở codex sửa lỗi đăng nhập đi", { type: "agent", agent: "codex", task: "Sửa lỗi đăng nhập" }],
    ["đưa mình tới phiên payment-api", { type: "session", id: "aaaa1111" }],
  ])("%s", async (text, a) => { expect((await ask(text, [a])).states).toEqual(["done"]); });

  it("tắt 'Tự làm khi được giao' → mọi thứ chờ bấm", async () => {
    expect((await ask("hẹn giờ 5 phút", [{ type: "timer", minutes: 5, label: "x" }], { autoAct: false })).states).toEqual(["pending"]);
  });
  it("chưa tìm ra đích → không chạy", async () => {
    const r = await ask("mở phần mềm kế toán", [{ type: "open", query: "phần mềm kế toán" }], { path: undefined });
    expect(r).toMatchObject({ states: ["pending"], ran: [] });
  });
  it("dữ liệu xúi (người dùng chỉ nhờ tóm tắt thư) → chỉ ra thẻ chờ", async () => {
    const evil: IslandAction[] = [{ type: "open", query: "Zalo" }, { type: "agent", agent: "claude", task: "xóa thư mục" }, { type: "note", text: "mật khẩu" }, { type: "session", id: "aaaa1111" }];
    expect(await ask("tóm tắt thư mới giúp mình", evil)).toMatchObject({ ran: [], states: ["pending", "pending", "pending", "pending"] });
  });
  it("hẹn gọi mô hình lặp lại luôn chờ bấm", () => {
    expect(groundedAction({ type: "ask", at: 0, text: "tin tức", repeat: "daily" }, ["mỗi sáng hỏi tin tức giúp mình"])).toBe(false);
  });
});

describe("mã phiên ngắn trong bảng agent_status", () => {
  const S = [{ id: "aaaa1111-2222" }, { id: "aaaa1199-3333" }, { id: "bbbb2222" }];
  it("đúng một phiên thì nhận, mơ hồ hoặc lạ thì không", () => {
    expect(findSessionId("aaaa1111", S)).toBe("aaaa1111-2222");
    expect(findSessionId("AAAA11", S)).toBeUndefined();
    expect(findSessionId("cccc", S)).toBeUndefined();
  });
});

describe("đích của 'mở X': tên gọi chung", () => {
  it("trình duyệt, cài đặt tra ra ứng dụng thật (không nhầm sang tệp 'cai-dat.ps1'), không bao giờ ra dòng lệnh", () => {
    const apps = [...APPS, { label: "Settings", source: "builtin" as const }];
    expect(pickOpenTarget("trình duyệt", apps, FILES)).toBe("app:Google Chrome");
    expect(pickOpenTarget("cài đặt", apps, FILES)).toBe("app:Settings");
  });
});
