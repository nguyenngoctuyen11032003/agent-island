// Thông báo của trang web đi qua tiến trình đọc (giả) tới island và điểm nghe hộp thư: trang nào, icon nào, tên nào.
import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { iconKeyOf } from "../../src/core/app-identity";
import type { SenderRow } from "../../src/core/web-sender";

/** Không chạy PowerShell và không đọc cơ sở dữ liệu thật: cả hai đều giả. */
const procs: Array<EventEmitter & { say(o: unknown): void }> = [];
vi.mock("../../src/main/modules/ps", () => ({
  writeScript: () => "x.ps1",
  runPs: async () => "",
  spawnPs: (_s: string, onLine: (l: string) => void) => {
    const p = Object.assign(new EventEmitter(), {
      exitCode: null, stdin: { destroyed: false, write: () => true }, kill: () => {},
      say: (o: unknown) => onLine(JSON.stringify(o)),
    });
    procs.push(p);
    return p;
  },
}));
const spawned: unknown[][] = [];
vi.mock("node:child_process", async (orig) => ({
  ...(await orig<typeof import("node:child_process")>()),
  spawn: (cmd: string, args: string[]) => { spawned.push([cmd, args]); return { on: () => {}, unref: () => {} }; },
}));
const rows = new Map<number, SenderRow>();
let cachedIcon: string | undefined;
const reads: number[] = [];
vi.mock("../../src/main/win-sender-db", () => ({
  winSenderDb: { read: (id: number) => { reads.push(id); return rows.get(id); }, icon: () => cachedIcon },
}));

import { mainModule, bindHost, notifList, notifOpen, notifTap, parseWinLine, WEB_RETRY_MS, WIN_PROBE, type WinAdd } from "../../src/main/modules/notifications";
import { appIcons } from "../../src/main/aumid-icons";
import { toastToRaw } from "../../src/main/inbox/sources/windows-toast";
import type { ModuleContext, ModuleHost } from "../../src/main/modules/host";
import { setFocusBridge } from "../../src/main/focus/suppress";
import { loadSettings } from "../../src/main/settings";

const EDGE = "Microsoft.MicrosoftEdge.Stable_8wekyb3d8bbwe";
const PER_SITE = `${EDGE}!https://www.facebook.com/`;
/** Trang ngoài Facebook/Messenger (hai trang đó luôn vẽ logo riêng, không lấy icon Edge lưu). */
const ZALO_SITE = `${EDGE}!https://chat.zalo.me/`;
const PNG_URL = "data:image/png;base64,iVBORw0KGgoAAAAN";

afterEach(() => { mainModule?.stop(); notifTap.add = undefined; procs.length = 0; rows.clear(); reads.length = 0; spawned.length = 0; cachedIcon = undefined; setFocusBridge(null); vi.useRealTimers(); });

function setup(over: { mutedApps?: string[]; showBody?: boolean } = {}, o: { privacyMode?: boolean } = {}) {
  const dnd = { owners: [] as string[], change: () => {} };
  bindHost({ dndRequested: () => dnd.owners.length > 0, dndOwners: () => dnd.owners, onDndChange: (f: () => void) => { dnd.change = f; return () => {}; }, fail: () => {}, onChange: () => {} } as unknown as ModuleHost);
  const base = loadSettings();
  const settings = { ...base, dndUntil: 0, language: "vi" as const, privacyMode: !!o.privacyMode, features: { ...base.features, notifications: { ...(base.features as Record<string, object>).notifications, mirrorWindows: true, ...over } } };
  const latest: Array<{ iconKey?: string; source?: string; text: string; sub?: string }> = [];
  const removed: string[] = [];
  const ctx = { settings: () => settings, emit: (a: { key: string; summary: { iconKey?: string; source?: string; text: string } }) => { if (a.key === "latest") latest.push(a.summary); }, remove: (k: string) => { removed.push(k); }, setData: () => {}, log: () => {}, chime: () => {} } as unknown as ModuleContext;
  const tapped: WinAdd[] = [];
  notifTap.add = (a) => tapped.push(a);
  void mainModule!.start(ctx);
  const toast = (o: Record<string, unknown>) => procs[0]!.say({ add: { id: 1, app: "Cốc Cốc", aumid: "Browser", title: "Người bịa", body: "nội dung bịa", at: 1000, ...o } });
  return { latest, tapped, toast, removed, dnd };
}

describe("parseWinLine: ID theo trang và dòng cuối", () => {
  it("ID theo trang của Edge: giữ host, AUMID là MSEdge (không bị bỏ mất)", () => {
    const m = parseWinLine(JSON.stringify({ add: { id: 1, app: "www.facebook.com", aumid: PER_SITE, title: "t", body: "b", at: 5 } }), 10);
    expect(m).toMatchObject({ add: { aumid: "MSEdge", site: "www.facebook.com" } });
  });
  it("mục '!App' của Edge đổi sang MSEdge (icon và mở app); dòng cuối được giữ riêng", () => {
    const m = parseWinLine(JSON.stringify({ add: { id: 1, app: "Microsoft Edge", aumid: `${EDGE}!App`, title: "t", body: "b\nchat.zalo.me", tail: "chat.zalo.me", at: 5 } }), 10);
    expect(m).toMatchObject({ add: { aumid: "MSEdge", body: "b\nchat.zalo.me", tail: "chat.zalo.me" } });
  });
  it("script đọc chuyển cả dòng attribution: AUMID đọc riêng với tên hiển thị, dòng cuối đi kèm khi có ít nhất 3 dòng chữ", () => {
    expect(WIN_PROBE).toContain("try { $aumid=[string]$n.AppInfo.AppUserModelId } catch {}");
    expect(WIN_PROBE).toContain("try { $app=[string]$n.AppInfo.DisplayInfo.DisplayName } catch {}");
    expect(WIN_PROBE).toContain("if($tx.Count -ge 3){ $tail=$tx[$tx.Count-1] }");
    expect(WIN_PROBE).toContain("tail=$tail");
  });
});

describe("island và điểm nghe hộp thư", () => {
  it("Cốc Cốc + attribution: thẻ và hộp thư biết trang; icon là ô hình của trang", async () => {
    rows.set(1, { sender: "Browser", arrivalMs: 1000, attribution: "www.facebook.com" });
    const x = setup();
    x.toast({});
    expect(x.tapped[0]).toMatchObject({ aumid: "Browser", site: "www.facebook.com" });
    expect(x.latest[0]).toMatchObject({ source: "Facebook" });
    const info = await appIcons.get(x.latest[0]!.iconKey!);
    expect(info.url).toMatch(/^data:image\/svg\+xml;base64,/);
    expect(info.name).toBe("Facebook");
    expect(x.latest[0]!.iconKey).not.toBe(iconKeyOf("Browser"));
    expect(notifList()[0]).toMatchObject({ app: "Facebook", iconKey: x.latest[0]!.iconKey });
    expect(JSON.stringify(notifList())).not.toContain("Browser");
    // Tên trang không được ghi đè thành tên của trình duyệt.
    expect(appIcons.nameOf(iconKeyOf("Browser"))).not.toBe("Facebook");
  });

  it("Edge theo trang: dùng icon Edge đã lưu khi có; không ghi 'www.facebook.com' thành tên của Edge", async () => {
    rows.set(1, { sender: ZALO_SITE, arrivalMs: 1000, iconUri: "ms-appdata:///local/ToastCollectionIcons/a.png" });
    cachedIcon = PNG_URL;
    const x = setup();
    x.toast({ app: "chat.zalo.me", aumid: ZALO_SITE });
    expect((await appIcons.get(x.latest[0]!.iconKey!)).url).toBe(PNG_URL);
    expect(x.tapped[0]).toMatchObject({ aumid: "MSEdge", site: "chat.zalo.me" });
    expect(appIcons.nameOf(iconKeyOf("MSEdge"))).not.toBe("chat.zalo.me");
    // Mở app đi qua MSEdge, không phải ID theo trang (máy không phải Windows: không chạy gì).
    const win = process.platform === "win32";
    expect(notifOpen(notifList()[0]!.id)).toBe(win);
    expect(spawned).toEqual(win ? [["explorer.exe", ["shell:AppsFolder\\MSEdge"]]] : []);
  });

  it("không AUMID: tra bản ghi để lấy lại; app thường không bị đổi và không bị tra", () => {
    rows.set(1, { sender: PER_SITE, arrivalMs: 1000 });
    const x = setup();
    x.toast({ app: "", aumid: "" });
    expect(x.tapped[0]).toMatchObject({ aumid: "MSEdge", site: "www.facebook.com", idAumid: "" });
    reads.length = 0;
    x.toast({ id: 2, app: "Zalo", aumid: "com.vng.zalo" });
    expect(reads).toEqual([]);
    expect(x.tapped[1]).not.toHaveProperty("site");
  });

  it("tắt tiếng theo tên trang trên island", () => {
    rows.set(1, { sender: "Browser", arrivalMs: 1000, attribution: "www.facebook.com" });
    const x = setup({ mutedApps: ["facebook"] });
    x.toast({});
    expect(x.latest).toHaveLength(0);
    expect(x.tapped).toHaveLength(1);
  });

  it("bản ghi chưa kịp ghi: nhận tin ngay, thử lại đúng một lần rồi bổ sung trang", async () => {
    vi.useFakeTimers();
    const x = setup();
    x.toast({});
    expect(x.tapped).toHaveLength(1);
    expect(x.tapped[0]).not.toHaveProperty("site");
    expect(x.latest).toHaveLength(1);
    rows.set(1, { sender: "Browser", arrivalMs: 1000, attribution: "www.facebook.com" });
    await vi.advanceTimersByTimeAsync(WEB_RETRY_MS);
    expect(x.tapped[1]).toMatchObject({ site: "www.facebook.com", replay: true });
    expect(notifList()).toHaveLength(1);
    expect(notifList()[0]).toMatchObject({ app: "Facebook" });
    await vi.advanceTimersByTimeAsync(WEB_RETRY_MS * 5);
    expect(reads).toEqual([1, 1]);
  });
});

describe("nội dung đang ẩn: miền của trang ngoài bảng không được lộ", () => {
  const BANK = "private-bank.example";
  const bankRow: SenderRow = { sender: `${EDGE}!https://${BANK}/`, arrivalMs: 1000 };
  const bankToast = { app: BANK, aumid: `${EDGE}!https://${BANK}/` };

  it.each([
    ["chế độ riêng tư", {}, { privacyMode: true }],
    ["tắt 'Hiện nội dung'", { showBody: false }, {}],
  ])("%s: thẻ và tab Thông báo hiện trình duyệt, không hiện miền (kể cả khi Windows đặt tên app là miền)", (_n, over, o) => {
    rows.set(1, bankRow);
    const x = setup(over, o);
    x.toast(bankToast);
    expect(x.latest[0]).toMatchObject({ text: "Trình duyệt", iconKey: iconKeyOf("MSEdge") });
    expect(notifList()[0]).toMatchObject({ app: "Trình duyệt", iconKey: iconKeyOf("MSEdge") });
    expect(JSON.stringify([x.latest, notifList()])).not.toContain("private-bank");
    // Hộp thư vẫn biết trang.
    expect(x.tapped[0]).toMatchObject({ site: BANK });
  });

  it("Cốc Cốc: hiện đúng tên trình duyệt; tin không có tiêu đề cũng không lấy miền làm tiêu đề", () => {
    rows.set(1, { sender: "Browser", arrivalMs: 1000, attribution: BANK });
    const x = setup({}, { privacyMode: true });
    x.toast({ title: "" });
    expect(x.latest[0]).toMatchObject({ text: "Cốc Cốc", iconKey: iconKeyOf("Browser") });
    expect(notifList()[0]).toMatchObject({ app: "Cốc Cốc", title: "Cốc Cốc" });
    expect(JSON.stringify([x.latest, notifList()])).not.toContain("private-bank");
  });

  it("đang gọi (module giữ DND): tóm tắt tin lỡ cũng không nêu miền", () => {
    rows.set(1, bankRow);
    const x = setup();
    x.dnd.owners = ["calls"];
    x.toast(bankToast);
    x.dnd.owners = [];
    x.dnd.change();
    expect(x.latest).toHaveLength(1);
    expect(x.latest[0]!.sub).toBe("Trình duyệt");
  });

  it("trang trong bảng giữ tên như một app; không ẩn gì thì vẫn hiện miền của trang lạ", () => {
    rows.set(1, { sender: PER_SITE, arrivalMs: 1000 });
    const x = setup({}, { privacyMode: true });
    x.toast({ app: "www.facebook.com", aumid: PER_SITE });
    expect(x.latest[0]).toMatchObject({ text: "Facebook" });
    expect(notifList()[0]).toMatchObject({ app: "Facebook" });
    mainModule!.stop();
    procs.length = 0;
    rows.set(1, bankRow);
    const y = setup();
    y.toast(bankToast);
    expect(y.latest[0]).toMatchObject({ source: BANK });
    expect(notifList()[0]).toMatchObject({ app: BANK });
  });
});

describe("biết trang muộn (thử lại)", () => {
  const BANK = "private-bank.example";
  const row: SenderRow = { sender: "Browser", arrivalMs: 1000, attribution: BANK };

  it("trang đã tắt tiếng: gỡ mục và thẻ vừa bung, hộp thư vẫn nhận trang", async () => {
    vi.useFakeTimers();
    const x = setup({ mutedApps: [BANK] });
    x.toast({});
    expect(notifList()).toHaveLength(1);
    x.removed.length = 0;
    rows.set(1, row);
    await vi.advanceTimersByTimeAsync(WEB_RETRY_MS);
    expect(notifList()).toHaveLength(0);
    expect(x.removed).toContain("latest");
    expect(x.tapped[1]).toMatchObject({ site: BANK, replay: true });
  });

  it("trang bị chặn lúc tập trung cũng vậy", async () => {
    vi.useFakeTimers();
    setFocusBridge({ suppress: (a) => (Array.isArray(a) ? a : [a]).includes(BANK), state: () => ({ phase: "idle", task: "", startedAt: 0, endsAt: 0, blockedApps: [] }) });
    const x = setup();
    x.toast({});
    rows.set(1, row);
    await vi.advanceTimersByTimeAsync(WEB_RETRY_MS);
    expect(notifList()).toHaveLength(0);
  });

  it("thẻ đang hiện là của tin khác: không gỡ thẻ đó", async () => {
    vi.useFakeTimers();
    const x = setup({ mutedApps: [BANK] });
    x.toast({});
    x.toast({ id: 2, app: "Zalo", aumid: "com.vng.zalo" });
    x.removed.length = 0;
    rows.set(1, row);
    await vi.advanceTimersByTimeAsync(WEB_RETRY_MS);
    expect(notifList()).toHaveLength(1);
    expect(x.removed).not.toContain("latest");
  });

  it("đã biết trang từ ID, bản ghi đến muộn chỉ thêm icon Edge lưu: mục đổi sang ảnh thật", async () => {
    vi.useFakeTimers();
    const x = setup();
    x.toast({ app: "chat.zalo.me", aumid: ZALO_SITE });
    const tile = notifList()[0]!.iconKey!;
    rows.set(1, { sender: ZALO_SITE, arrivalMs: 1000, iconUri: "ms-appdata:///local/ToastCollectionIcons/a.png" });
    cachedIcon = `${PNG_URL}muon`;
    await vi.advanceTimersByTimeAsync(WEB_RETRY_MS);
    const key = notifList()[0]!.iconKey!;
    expect(key).not.toBe(tile);
    expect((await appIcons.get(key)).url).toBe(`${PNG_URL}muon`);
    expect(x.tapped).toHaveLength(1); // trang và AUMID không đổi: hộp thư không cần nhận lại
  });
});

describe("mục '!App' của Edge sau khi cập nhật: id ngoài như bản cũ (không nhân đôi trong hộp thư đã lưu)", () => {
  const APP = `${EDGE}!App`;
  const parsed = (aumid: string) => (parseWinLine(JSON.stringify({ add: { id: 65, app: "Microsoft Edge", aumid, title: "t", body: "b", at: 5 } }), 10) as { add: WinAdd }).add;

  it("'!App' giữ AUMID tiến trình đọc báo; ID theo trang (bản cũ bỏ đi) là rỗng; AUMID thường không thêm gì", () => {
    expect(parsed(APP)).toMatchObject({ aumid: "MSEdge", idAumid: APP });
    expect(parsed(PER_SITE)).toMatchObject({ aumid: "MSEdge", idAumid: "" });
    expect(parsed("Browser")).not.toHaveProperty("idAumid");
    expect(toastToRaw(parsed(APP), true).externalId).toBe(`${APP}|65|5`);
    expect(toastToRaw(parsed(PER_SITE), true).externalId).toBe("|65|5");
  });

  it("tra bản ghi theo trang không đè id đã giữ", () => {
    rows.set(1, { sender: PER_SITE, arrivalMs: 1000 });
    const x = setup();
    x.toast({ app: "Microsoft Edge", aumid: APP });
    expect(x.tapped[0]).toMatchObject({ aumid: "MSEdge", site: "www.facebook.com", idAumid: APP });
  });
});
