import { describe, expect, it } from "vitest";
import { dockNavInit, dockNavKey, dockNavSync, tabIndexOf, type DockItem } from "../../src/renderer/input/dock-nav";

const items: DockItem[] = [{ id: "home" }, { id: "agents" }, { id: "media", disabled: true }, { id: "inbox" }, { id: "settings" }];

describe("dockNav (roving tabindex)", () => {
  it("khởi tạo: nút của màn hình hiện tại, nếu không dùng được thì nút đầu tiên dùng được", () => {
    expect(dockNavInit(items, "inbox").active).toBe("inbox");
    expect(dockNavInit(items, "media").active).toBe("home");
    expect(dockNavInit(items, "zzz").active).toBe("home");
    expect(dockNavInit([], "x").active).toBeNull();
    expect(dockNavInit([{ id: "a", disabled: true }]).active).toBeNull();
  });
  it("đúng một nút có tabindex=0", () => {
    const s = dockNavInit(items, "agents");
    expect(items.map((i) => tabIndexOf(s, i.id))).toEqual([-1, 0, -1, -1, -1]);
  });
  it("mũi tên phải/trái bỏ qua nút bị tắt và quay vòng", () => {
    let s = dockNavInit(items, "agents");
    let r = dockNavKey(s, items, "ArrowRight");
    expect(r).toMatchObject({ handled: true, focus: "inbox", state: { active: "inbox" } });
    s = r.state;
    r = dockNavKey(s, items, "ArrowLeft");
    expect(r.focus).toBe("agents");
    r = dockNavKey(dockNavInit(items, "settings"), items, "ArrowRight");
    expect(r.focus).toBe("home");
    r = dockNavKey(dockNavInit(items, "home"), items, "ArrowLeft");
    expect(r.focus).toBe("settings");
  });
  it("không quay vòng khi wrap=false", () => {
    expect(dockNavKey(dockNavInit(items, "settings"), items, "ArrowRight", {}, { wrap: false }).focus).toBe("settings");
    expect(dockNavKey(dockNavInit(items, "home"), items, "ArrowLeft", {}, { wrap: false }).focus).toBe("home");
  });
  it("RTL đảo hướng; dock dọc dùng lên/xuống và bỏ qua trái/phải", () => {
    expect(dockNavKey(dockNavInit(items, "agents"), items, "ArrowRight", {}, { rtl: true }).focus).toBe("home");
    expect(dockNavKey(dockNavInit(items, "agents"), items, "ArrowDown", {}, { vertical: true }).focus).toBe("inbox");
    expect(dockNavKey(dockNavInit(items, "agents"), items, "ArrowRight", {}, { vertical: true }).handled).toBe(false);
    expect(dockNavKey(dockNavInit(items, "agents"), items, "ArrowDown").handled).toBe(false);
  });
  it("Home/End nhảy tới nút dùng được đầu/cuối", () => {
    expect(dockNavKey(dockNavInit(items, "inbox"), items, "Home").focus).toBe("home");
    expect(dockNavKey(dockNavInit(items, "inbox"), items, "End").focus).toBe("settings");
  });
  it("Enter và Space kích hoạt nút đang chọn; Esc báo rời dock", () => {
    const s = dockNavInit(items, "inbox");
    expect(dockNavKey(s, items, "Enter")).toMatchObject({ handled: true, activate: "inbox" });
    expect(dockNavKey(s, items, " ")).toMatchObject({ handled: true, activate: "inbox" });
    expect(dockNavKey(s, items, "Escape")).toMatchObject({ handled: true, escape: true });
  });
  it("phím có Ctrl/Alt/Meta và phím lạ không bị nuốt", () => {
    const s = dockNavInit(items, "inbox");
    expect(dockNavKey(s, items, "ArrowRight", { ctrl: true }).handled).toBe(false);
    expect(dockNavKey(s, items, "Home", { alt: true }).handled).toBe(false);
    expect(dockNavKey(s, items, "a").handled).toBe(false);
  });
  it("dock trống: chỉ Esc được xử lý, mọi thứ khác không ném lỗi", () => {
    const s = dockNavInit([], undefined);
    expect(dockNavKey(s, [], "ArrowRight").handled).toBe(false);
    expect(dockNavKey(s, [], "Enter").handled).toBe(false);
    expect(dockNavKey(s, [], "Escape").escape).toBe(true);
  });
  it("đồng bộ khi danh sách đổi: giữ nút nếu còn, không thì về nút của màn hình", () => {
    const s = dockNavInit(items, "inbox");
    expect(dockNavSync(s, items, "home")).toBe(s);
    const fewer = items.filter((i) => i.id !== "inbox");
    expect(dockNavSync(s, fewer, "agents").active).toBe("agents");
    expect(dockNavSync(s, [], undefined).active).toBeNull();
  });
});
