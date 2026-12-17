import { describe, expect, it, vi } from "vitest";
import { createKeyRegistry, GLOBAL_SCOPE, isEditableTarget, type KeyBinding } from "../../src/renderer/input/key-registry";

const b = (id: string, key: string, extra: Partial<KeyBinding> = {}): KeyBinding => ({ id, key, label: id, run: () => undefined, ...extra });
const ev = (key: string, extra: Record<string, unknown> = {}) => ({ key, ...extra });

describe("đăng ký phím theo màn hình", () => {
  it("nhận phím hợp lệ và khớp không phân biệt hoa/thường", () => {
    const r = createKeyRegistry();
    const run = vi.fn();
    const res = r.register("media", "o1", [b("mute", "m", { run })]);
    expect(res.conflicts).toEqual([]);
    const hit = r.match([GLOBAL_SCOPE, "media"], ev("M"));
    expect(hit?.id).toBe("mute");
    hit?.run();
    expect(run).toHaveBeenCalledOnce();
  });
  it("phát hiện trùng trong cùng một scope và báo hành động đang giữ phím", () => {
    const r = createKeyRegistry();
    const res = r.register("inbox", "o1", [b("read", "r"), b("reply", "R")]);
    expect(res.accepted.map((x) => x.id)).toEqual(["read"]);
    expect(res.conflicts).toEqual([{ scope: "inbox", id: "reply", key: "R", reason: "duplicate", heldBy: { scope: "inbox", id: "read" } }]);
  });
  it("phát hiện trùng với scope global (dock), nhưng hai màn hình khác nhau được dùng cùng phím", () => {
    const r = createKeyRegistry();
    r.register(GLOBAL_SCOPE, "dock", [b("search", "s")]);
    expect(r.register("media", "o1", [b("shuffle", "s")]).conflicts[0]?.reason).toBe("duplicate");
    expect(r.register("media", "o1", [b("next", "n")]).conflicts).toEqual([]);
    expect(r.register("inbox", "o2", [b("next", "n")]).conflicts).toEqual([]);
  });
  it("từ chối phím dành riêng và phím không hợp lệ", () => {
    const r = createKeyRegistry();
    const res = r.register("x", "o", [b("a", "Enter"), b("b", "Escape"), b("c", " "), b("d", "ab"), b("e", ""), b("f", "ArrowLeft")]);
    expect(res.accepted).toEqual([]);
    expect(res.conflicts.map((c) => c.reason)).toEqual(["reserved", "reserved", "reserved", "invalid", "invalid", "reserved"]);
  });
  it("đăng ký lại cùng chủ sở hữu thì thay thế, không tự trùng với chính mình", () => {
    const r = createKeyRegistry();
    r.register("media", "o1", [b("mute", "m")]);
    expect(r.register("media", "o1", [b("mute", "m"), b("next", "n")]).conflicts).toEqual([]);
    expect(r.hints(["media"]).map((h) => h.key)).toEqual(["M", "N"]);
  });
  it("hai chủ sở hữu trong một scope cũng không được trùng phím", () => {
    const r = createKeyRegistry();
    r.register("media", "o1", [b("mute", "m")]);
    expect(r.register("media", "o2", [b("music", "m")]).conflicts).toHaveLength(1);
  });
  it("hủy đăng ký giải phóng phím", () => {
    const r = createKeyRegistry();
    r.register("media", "o1", [b("mute", "m")]);
    r.unregister("media", "o1");
    expect(r.match(["media"], ev("m"))).toBeNull();
    expect(r.register("media", "o2", [b("music", "m")]).conflicts).toEqual([]);
  });
  it("không khớp khi có Ctrl/Alt/Meta, đang gõ chữ, đang gõ IME, hoặc giữ phím lặp", () => {
    const r = createKeyRegistry();
    r.register("media", "o1", [b("mute", "m")]);
    for (const x of [{ ctrlKey: true }, { altKey: true }, { metaKey: true }, { isComposing: true }, { repeat: true }]) expect(r.match(["media"], ev("m", x))).toBeNull();
    expect(r.match(["media"], ev("m"), true)).toBeNull();
    expect(r.match(["media"], ev("m", { shiftKey: true }))).not.toBeNull();
  });
  it("hành động bị tắt không khớp, không hiện gợi ý và không giữ phím", () => {
    const r = createKeyRegistry();
    r.register("media", "o1", [b("mute", "m", { disabled: true })]);
    expect(r.match(["media"], ev("m"))).toBeNull();
    expect(r.hints(["media"])).toEqual([]);
    expect(r.register("media", "o2", [b("music", "m")]).conflicts).toEqual([]);
  });
  it("check báo trước lý do", () => {
    const r = createKeyRegistry();
    r.register("media", "o1", [b("mute", "m")]);
    expect(r.check(["media"], "m")).toBe("duplicate");
    expect(r.check(["media"], "Enter")).toBe("reserved");
    expect(r.check(["media"], "x")).toBeNull();
  });
  it("hints liệt kê theo thứ tự scope, phím viết hoa", () => {
    const r = createKeyRegistry();
    r.register(GLOBAL_SCOPE, "dock", [b("search", "/")]);
    r.register("media", "o1", [b("mute", "m")]);
    expect(r.hints([GLOBAL_SCOPE, "media"])).toEqual([
      { scope: GLOBAL_SCOPE, id: "search", key: "/", label: "search" },
      { scope: "media", id: "mute", key: "M", label: "mute" },
    ]);
  });
});

describe("phần tử đang nhập", () => {
  it("ô nhập, vùng soạn thảo, slider là nơi phím chữ phải để yên", () => {
    expect(isEditableTarget({ tagName: "INPUT" })).toBe(true);
    expect(isEditableTarget({ tagName: "textarea" })).toBe(true);
    expect(isEditableTarget({ tagName: "DIV", isContentEditable: true })).toBe(true);
    expect(isEditableTarget({ tagName: "DIV", getAttribute: (n) => (n === "role" ? "textbox" : null) })).toBe(true);
    expect(isEditableTarget({ tagName: "BUTTON" })).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });
});
