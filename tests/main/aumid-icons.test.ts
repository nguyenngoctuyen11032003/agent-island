import { describe, expect, it, vi } from "vitest";
import { createAumidIcons, ICON_BATCH, ICON_MAX_BYTES, ICON_NEGATIVE_TTL_MS } from "../../src/main/aumid-icons";
import { iconKeyOf } from "../../src/core/app-identity";

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("anh")]).toString("base64");
const line = (aumid: string, name = "Tên", png = PNG) => JSON.stringify({ aumid, name, png });

function setup(answer: (ids: string[]) => string | Promise<string> = (ids) => ids.map((i) => line(i)).join("\n")) {
  let t = 1000;
  const run = vi.fn(async (ids: string[]) => answer(ids));
  const icons = createAumidIcons({ run, now: () => t, platform: "win32" });
  return { icons, run, later: (ms: number) => { t += ms; } };
}

describe("aumid-icons", () => {
  it("register chỉ ghi nhớ (không chạy gì); get trả data URL + tên, lần sau lấy từ bộ nhớ", async () => {
    const x = setup();
    const k = x.icons.register("longpk.unikey.win8")!;
    expect(k).toBe(iconKeyOf("longpk.unikey.win8"));
    await new Promise((r) => setTimeout(r, 50));
    expect(x.run).not.toHaveBeenCalled();
    expect(await x.icons.get(k)).toEqual({ url: `data:image/png;base64,${PNG}`, name: "Tên" });
    await x.icons.get(k);
    expect(x.run).toHaveBeenCalledTimes(1);
    expect(x.run).toHaveBeenCalledWith(["longpk.unikey.win8"]);
  });

  it("khóa lạ trả {} và không chạy; AUMID không an toàn không bao giờ tới PowerShell", async () => {
    const x = setup();
    expect(await x.icons.get("0123456789abcdef")).toEqual({});
    for (const bad of ["https://evil", "a\" & calc", "..\\..\\cmd.exe", "a b", ""]) expect(x.icons.register(bad)).toBeUndefined();
    await new Promise((r) => setTimeout(r, 50));
    expect(x.run).not.toHaveBeenCalled();
  });

  it("gộp nhiều yêu cầu cùng lúc: mỗi id hỏi đúng một lần, mỗi lô tối đa ICON_BATCH", async () => {
    const x = setup();
    const keys = Array.from({ length: ICON_BATCH + 5 }, (_, i) => x.icons.register(`App.${i}`)!);
    const all = await Promise.all([...keys, ...keys].map((k) => x.icons.get(k)));
    expect(all.every((a) => !!a.url)).toBe(true);
    expect(x.run).toHaveBeenCalledTimes(2);
    expect(x.run.mock.calls[0]![0]).toHaveLength(ICON_BATCH);
    expect(x.run.mock.calls[1]![0]).toHaveLength(5);
  });

  it("không tra được: nhớ kết quả rỗng 10 phút rồi mới thử lại", async () => {
    const x = setup((ids) => ids.map((i) => line(i, "", "")).join("\n"));
    const k = x.icons.register("No.Such")!;
    expect(await x.icons.get(k)).toEqual({});
    x.later(ICON_NEGATIVE_TTL_MS - 1);
    await x.icons.get(k);
    expect(x.run).toHaveBeenCalledTimes(1);
    x.later(2);
    await x.icons.get(k);
    expect(x.run).toHaveBeenCalledTimes(2);
  });

  it("PowerShell lỗi: không ném ra ngoài, cũng nhớ rỗng để khỏi chạy liên tục", async () => {
    const x = setup(() => { throw new Error("hỏng"); });
    const k = x.icons.register("A.B")!;
    expect(await x.icons.get(k)).toEqual({});
    await x.icons.get(k);
    expect(x.run).toHaveBeenCalledTimes(1);
  });

  it("bỏ qua ảnh quá lớn, không phải PNG, rác và id không hỏi tới; tên được lọc ký tự điều khiển", async () => {
    const big = Buffer.concat([Buffer.from(PNG, "base64"), Buffer.alloc(ICON_MAX_BYTES)]).toString("base64");
    const x = setup(() => ["rác", "{}", line("Big.App", "To", big), line("Text.App", "Chữ\u0007", Buffer.from("khong phai png").toString("base64")), line("Other.App")].join("\r\n"));
    const a = x.icons.register("Big.App")!, b = x.icons.register("Text.App")!, o = iconKeyOf("Other.App");
    expect(await x.icons.get(a)).toEqual({ name: "To" });
    expect(await x.icons.get(b)).toEqual({ name: "Chữ" });
    expect(await x.icons.get(o)).toEqual({});
  });

  it("tên trên toast được ưu tiên và có ngay; tên từ shell đến sau thì báo MỘT lần cho cả lô", async () => {
    const x = setup();
    const heard = vi.fn();
    x.icons.onNames(heard);
    const u = x.icons.register("longpk.unikey.win8", "UniKeyNT")!;
    expect(x.icons.nameOf(u)).toBe("UniKeyNT");
    const a = x.icons.register("A.One")!, b = x.icons.register("B.Two")!;
    expect(x.icons.nameOf(a)).toBeUndefined();
    x.icons.warm(a); x.icons.warm(b);
    await x.icons.get(a);
    expect(x.icons.nameOf(a)).toBe("Tên");
    expect(heard).toHaveBeenCalledTimes(1);
    expect((await x.icons.get(u)).name).toBe("UniKeyNT");
    x.icons.register("longpk.unikey.win8");           // đăng ký lại không kèm tên: không mất tên cũ
    expect(x.icons.nameOf(u)).toBe("UniKeyNT");
    expect(heard).toHaveBeenCalledTimes(1);           // UniKey đã có tên từ trước: không báo thêm
  });

  it("không phải Windows: không chạy PowerShell", async () => {
    const run = vi.fn(async () => "");
    const icons = createAumidIcons({ run, platform: "darwin" });
    expect(await icons.get(icons.register("A.B")!)).toEqual({});
    expect(run).not.toHaveBeenCalled();
  });
});

describe("aumid-icons: mục '!App' ẩn của Edge và trang web", () => {
  const HIDDEN = "Microsoft.MicrosoftEdge.Stable_8wekyb3d8bbwe!App";

  it("'!App' của Edge tra icon bằng MSEdge; ảnh trang trắng tiến trình đọc tra sẵn bị bỏ", async () => {
    const x = setup();
    x.icons.prime(HIDDEN, { name: "Microsoft Edge", png: PNG });
    const k = x.icons.register(HIDDEN)!;
    expect(k).toBe(iconKeyOf("MSEdge"));
    await x.icons.get(k);
    expect(x.run).toHaveBeenCalledWith(["MSEdge"]);
  });

  it("trang web: ô hình tự vẽ, hoặc icon Edge đã lưu (khóa khác để giao diện tải lại); không chạy PowerShell", async () => {
    const x = setup();
    const tile = x.icons.site("chat.zalo.me");
    expect((await x.icons.get(tile)).url).toMatch(/^data:image\/svg\+xml;base64,/);
    expect((await x.icons.get(tile)).name).toBe("Zalo");
    const png = x.icons.site("chat.zalo.me", `data:image/png;base64,${PNG}`);
    expect(png).not.toBe(tile);
    expect((await x.icons.get(png)).url).toBe(`data:image/png;base64,${PNG}`);
    // Lần sau không đưa ảnh (vd vẽ lại danh sách hộp thư): vẫn dùng ảnh đã biết.
    expect(x.icons.site("chat.zalo.me")).toBe(png);
    expect(x.run).not.toHaveBeenCalled();
  });
});

describe("aumid-icons: icon trang đến muộn", () => {
  it("ảnh thật mới của một trang báo người nghe (hộp thư vẽ lại); vẽ lại không kèm ảnh thì không", () => {
    const x = setup();
    const heard = vi.fn();
    x.icons.onNames(heard);
    x.icons.site("chat.zalo.me");
    expect(heard).not.toHaveBeenCalled();
    x.icons.site("chat.zalo.me", `data:image/png;base64,${PNG}`);
    expect(heard).toHaveBeenCalledTimes(1);
    x.icons.site("chat.zalo.me", `data:image/png;base64,${PNG}`);
    x.icons.site("chat.zalo.me");
    expect(heard).toHaveBeenCalledTimes(1);
  });
});

describe("aumid-icons: Facebook / Messenger vẽ logo riêng", () => {
  it("icon Edge lưu (16-32px, mờ khi phóng) không đè logo vectơ; khóa giữ nguyên, không báo vẽ lại", async () => {
    const x = setup();
    const heard = vi.fn();
    x.icons.onNames(heard);
    for (const host of ["www.facebook.com", "www.messenger.com"]) {
      const key = x.icons.site(host);
      expect(x.icons.site(host, `data:image/png;base64,${PNG}`)).toBe(key);
      expect((await x.icons.get(key)).url).toMatch(/^data:image\/svg\+xml;base64,/);
    }
    expect(heard).not.toHaveBeenCalled();
  });
});

describe("aumid-icons: nhận sẵn từ tiến trình đọc thông báo", () => {
  it("prime trước register/get: có ảnh ngay, không chạy PowerShell; tên trên toast vẫn được ưu tiên", async () => {
    const x = setup();
    x.icons.prime("App.One", { name: "Tên shell", png: PNG });
    const k = x.icons.register("App.One", "Tên toast")!;
    x.icons.warm(k);
    expect(await x.icons.get(k)).toEqual({ url: `data:image/png;base64,${PNG}`, name: "Tên toast" });
    await new Promise((r) => setTimeout(r, 50));
    expect(x.run).not.toHaveBeenCalled();
  });

  it("ảnh rỗng cũng nhớ (vẽ biểu tượng ngay); AUMID không an toàn hoặc ảnh giả bị bỏ; rỗng không đè ảnh đã có", async () => {
    const x = setup();
    x.icons.prime("..\\x", { png: PNG });
    x.icons.prime("No.Icon", { png: "" });
    expect(await x.icons.get(x.icons.register("No.Icon")!)).toEqual({});
    expect(x.run).not.toHaveBeenCalled();
    x.icons.prime("App.Two", { png: PNG });
    x.icons.prime("App.Two", { png: "khong phai png" });
    expect((await x.icons.get(x.icons.register("App.Two")!)).url).toContain(PNG);
  });

  it("đang chờ lô PowerShell mà kết quả sẵn tới: trả lời ngay, lô rỗng không đè ảnh", async () => {
    let finish!: (s: string) => void;
    const x = setup(() => new Promise<string>((res) => { finish = res; }));
    const k = x.icons.register("Slow.App")!;
    const first = x.icons.get(k);
    await new Promise((r) => setTimeout(r, 50));
    expect(x.run).toHaveBeenCalledTimes(1);
    x.icons.prime("Slow.App", { png: PNG });
    expect((await first).url).toContain(PNG);
    finish("");
    await new Promise((r) => setTimeout(r, 0));
    expect((await x.icons.get(k)).url).toContain(PNG);
  });
});
