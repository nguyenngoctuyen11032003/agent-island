// Đọc CHỈ ĐỌC wpndatabase.db của Windows (ở đây là bản giả trong thư mục tạm) và icon trang Edge đã lưu.
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createWinSenderDb } from "../../src/main/win-sender-db";
import { ICON_MAX_BYTES } from "../../src/main/aumid-icons";

const PFN = "Microsoft.MicrosoftEdge.Stable_8wekyb3d8bbwe";
const SENDER = `${PFN}!https://www.facebook.com/`;
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("anh")]);
const FILETIME = (ms: number) => (BigInt(ms) + 11644473600000n) * 10000n;

let root = "";
beforeEach(() => { root = mkdtempSync(join(tmpdir(), "ai-wpn-")); });
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

const dbPath = () => join(root, "Microsoft", "Windows", "Notifications", "wpndatabase.db");
function makeDb(o: { assets?: boolean } = {}) {
  mkdirSync(join(root, "Microsoft", "Windows", "Notifications"), { recursive: true });
  const db = new DatabaseSync(dbPath());
  db.exec("CREATE TABLE NotificationHandler (RecordId INTEGER PRIMARY KEY, PrimaryId TEXT NOT NULL); CREATE TABLE Notification (Id INTEGER NOT NULL UNIQUE, HandlerId INTEGER, Type TEXT, Payload BLOB, ArrivalTime INTEGER)");
  if (o.assets !== false) db.exec("CREATE TABLE HandlerAssets (HandlerId INTEGER, AssetKey TEXT, AssetValue TEXT)");
  db.prepare("INSERT INTO NotificationHandler VALUES (?, ?)").run(1, SENDER);
  db.prepare("INSERT INTO NotificationHandler VALUES (?, ?)").run(2, "Browser");
  const add = db.prepare("INSERT INTO Notification VALUES (?, ?, ?, ?, ?)");
  add.run(7, 1, "toast", Buffer.from('<toast launch="0|0|Default|0|https://www.facebook.com/|a&amp;b"><visual><binding template="ToastGeneric"><text>Người bịa</text><text>nội dung bịa</text></binding></visual></toast>'), FILETIME(1_700_000_000_000));
  add.run(8, 2, "toast", Buffer.from("<toast><visual><binding template='ToastGeneric'><text>Người bịa</text><text>nội dung bịa</text><text placement='attribution'>www.messenger.com</text></binding></visual></toast>"), FILETIME(1_700_000_000_000));
  if (o.assets !== false) db.prepare("INSERT INTO HandlerAssets VALUES (1, 'IconUri', ?)").run("ms-appdata:///local/ToastCollectionIcons/fb.png");
  db.close();
}
const icons = () => join(root, "Packages", PFN, "LocalState", "ToastCollectionIcons");
const reader = () => createWinSenderDb({ localAppData: () => root, platform: "win32" });

describe("đọc bản ghi theo Id", () => {
  it("trả sender ID, giờ đến, liên kết mở, attribution, IconUri; không trả chữ của tin", () => {
    makeDb();
    const a = reader().read(7), b = reader().read(8);
    expect(a).toEqual({ sender: SENDER, arrivalMs: 1_700_000_000_000, launch: "0|0|Default|0|https://www.facebook.com/|a&b", iconUri: "ms-appdata:///local/ToastCollectionIcons/fb.png" });
    expect(b).toEqual({ sender: "Browser", arrivalMs: 1_700_000_000_000, attribution: "www.messenger.com" });
    expect(JSON.stringify([a, b])).not.toContain("bịa");
    expect(reader().read(99)).toBeUndefined();
  });
  it("chỉ đọc: tệp cơ sở dữ liệu không đổi", () => {
    makeDb();
    const before = statSync(dbPath());
    reader().read(7);
    expect(statSync(dbPath()).mtimeMs).toBe(before.mtimeMs);
    expect(statSync(dbPath()).size).toBe(before.size);
  });
  it("không có tệp, tệp hỏng, khác cấu trúc, không phải Windows: undefined, không ném", () => {
    expect(reader().read(7)).toBeUndefined();
    mkdirSync(join(root, "Microsoft", "Windows", "Notifications"), { recursive: true });
    writeFileSync(dbPath(), "không phải sqlite");
    expect(reader().read(7)).toBeUndefined();
    rmSync(dbPath());
    const db = new DatabaseSync(dbPath()); db.exec("CREATE TABLE Khac (x)"); db.close();
    expect(reader().read(7)).toBeUndefined();
    rmSync(dbPath()); makeDb();
    expect(createWinSenderDb({ localAppData: () => root, platform: "linux" }).read(7)).toBeUndefined();
    expect(createWinSenderDb({ localAppData: () => undefined, platform: "win32" }).read(7)).toBeUndefined();
  });
  it("thiếu bảng HandlerAssets: vẫn có bản ghi, chỉ mất icon", () => {
    makeDb({ assets: false });
    expect(reader().read(7)).toMatchObject({ sender: SENDER });
    expect(reader().read(7)).not.toHaveProperty("iconUri");
  });
});

describe("icon trang Edge đã lưu", () => {
  const url = (uri: string, sender = SENDER) => reader().icon({ sender, uri });
  beforeEach(() => {
    mkdirSync(icons(), { recursive: true });
    writeFileSync(join(icons(), "fb.png"), PNG);
    writeFileSync(join(icons(), "to.png"), Buffer.concat([PNG, Buffer.alloc(ICON_MAX_BYTES)]));
    writeFileSync(join(icons(), "chu.png"), "không phải png");
    writeFileSync(join(icons(), "fb.txt"), PNG);
    writeFileSync(join(root, "ngoai.png"), PNG);
  });
  it("ms-appdata:///local/… → LocalState của gói → data URL PNG", () => {
    expect(url("ms-appdata:///local/ToastCollectionIcons/fb.png")).toBe(`data:image/png;base64,${PNG.toString("base64")}`);
  });
  it("traversal, ngoài thư mục gói, sai đuôi, quá lớn, không phải PNG, sender lạ: bỏ", () => {
    for (const bad of [
      "ms-appdata:///local/../../../ngoai.png", "ms-appdata:///local/ToastCollectionIcons/..\\..\\..\\..\\ngoai.png",
      "ms-appdata:///local/%2e%2e/%2e%2e/%2e%2e/ngoai.png", `ms-appdata:///local/${join(root, "ngoai.png")}`,
      "ms-appdata:///roaming/ToastCollectionIcons/fb.png", "file:///C:/x.png", "https://example.test/fb.png",
      "ms-appdata:///local/ToastCollectionIcons/fb.txt", "ms-appdata:///local/ToastCollectionIcons/to.png",
      "ms-appdata:///local/ToastCollectionIcons/chu.png", "ms-appdata:///local/ToastCollectionIcons/khong-co.png",
    ]) expect(url(bad)).toBeUndefined();
    for (const bad of ["..!x", "Browser", "..\\..!https://www.facebook.com/"]) expect(url("ms-appdata:///local/ToastCollectionIcons/fb.png", bad)).toBeUndefined();
  });
});
