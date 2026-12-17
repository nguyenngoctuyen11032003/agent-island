import { describe, expect, it } from "vitest";
import { DEFAULT_LAUNCHER_SETTINGS } from "../../src/core/m8-types";
import { addFolder, checkFolder, hotkeyConflict, MAX_FOLDERS, removeFolder, setSource } from "../../src/renderer/launcher/settings-model";

describe("thư mục cho phép quét", () => {
  it("nhận đường dẫn tuyệt đối (ổ đĩa, UNC), bỏ nháy và dấu gạch cuối", () => {
    expect(checkFolder("D:\\Dự án")).toEqual({ ok: true, path: "D:\\Dự án" });
    expect(checkFolder('  "C:\\Users\\Tuyen\\Documents\\"  ')).toEqual({ ok: true, path: "C:\\Users\\Tuyen\\Documents" });
    expect(checkFolder("E:/Work/Code")).toEqual({ ok: true, path: "E:/Work/Code" });
    expect(checkFolder("\\\\nas\\share\\docs")).toEqual({ ok: true, path: "\\\\nas\\share\\docs" });
  });
  it("từ chối đường dẫn tương đối, '..', ký tự cấm, rỗng, quá dài và CẢ Ổ ĐĨA (phải dùng công tắc quét ổ đĩa)", () => {
    for (const bad of ["", "   ", "Documents", "..\\x", "C:\\a\\..\\b", "C:\\a|b", "C:\\a?b", "C:\\", "D:/", "C:", "\\\\nas", "x".repeat(500), "C:\\a\u0001"]) expect(checkFolder(bad), bad).toEqual({ ok: false, reason: "invalid" });
  });
  it("thêm: không trùng (không phân biệt hoa/thường và kiểu gạch), tối đa 32", () => {
    const a = addFolder([], "D:\\Dự án");
    expect(a).toMatchObject({ ok: true, folders: ["D:\\Dự án"] });
    expect(addFolder(["D:\\Dự án"], "d:/dự án/")).toEqual({ ok: false, reason: "dup" });
    const many = Array.from({ length: MAX_FOLDERS }, (_, i) => `D:\\f${i}`);
    expect(addFolder(many, "D:\\mới")).toEqual({ ok: false, reason: "max" });
    expect(addFolder([], "abc")).toEqual({ ok: false, reason: "invalid" });
  });
  it("bỏ thư mục", () => { expect(removeFolder(["a", "b"], "a")).toEqual(["b"]); });
});

describe("công tắc nguồn và phím tắt", () => {
  it("setSource chỉ đổi một nguồn, không sửa đối tượng cũ", () => {
    const n = setSource(DEFAULT_LAUNCHER_SETTINGS, "web", false);
    expect(n.sources.web).toBe(false);
    expect(n.sources.apps).toBe(true);
    expect(DEFAULT_LAUNCHER_SETTINGS.sources.web).toBe(true);
  });
  it("kết quả kiểm phím tắt: false / {ok:false} / {available:false} / {conflict:true} là xung đột", () => {
    for (const x of [false, { ok: false }, { available: false }, { conflict: true }]) expect(hotkeyConflict(x)).toBe(true);
    for (const x of [true, { ok: true }, { available: true }, undefined, null, {}]) expect(hotkeyConflict(x)).toBe(false);
  });
});
