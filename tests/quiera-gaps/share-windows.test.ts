import { describe, expect, it } from "vitest";
import { parseShareLine, shareablePaths, shareTitle } from "../../src/main/share-windows";

describe("bảng Share của Windows", () => {
  it("tiêu đề: tên tệp hoặc số tệp", () => {
    expect(shareTitle(["C:\\a\\báo cáo.pdf"], true)).toBe("báo cáo.pdf");
    expect(shareTitle(["C:\\a", "C:\\b"], false)).toBe("2 files");
  });
  it("chỉ giữ đường dẫn tuyệt đối, tồn tại, không trùng, không xuống dòng; tối đa 50", () => {
    const exists = (p: string) => !p.includes("gone");
    expect(shareablePaths(["C:\\x.txt", "C:\\x.txt", "rel.txt", "C:\\gone.txt", "C:\\a\nb.txt", "C:\\y"], exists)).toEqual(["C:\\x.txt", "C:\\y"]);
    expect(shareablePaths(Array.from({ length: 80 }, (_, i) => `C:\\f${i}`), () => true)).toHaveLength(50);
  });
  it("đọc dòng trạng thái của script; bỏ dòng lạ", () => {
    expect(parseShareLine("AI-SHARE shown\r")).toEqual({ kind: "shown" });
    expect(parseShareLine("AI-SHARE target Nearby sharing")).toEqual({ kind: "target", detail: "Nearby sharing" });
    expect(parseShareLine("AI-SHARE error unreadable a.txt")).toEqual({ kind: "error", detail: "unreadable a.txt" });
    expect(parseShareLine("WARNING: something")).toBeNull();
    expect(parseShareLine("AI-SHARE bogus")).toBeNull();
  });
});
