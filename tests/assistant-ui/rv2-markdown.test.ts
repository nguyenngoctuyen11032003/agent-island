import { describe, expect, it } from "vitest";
import { parseMarkdown } from "../../src/core/markdown";

const headText = (src: string) => {
  const b = parseMarkdown(src)[0] as { t: string; c: Array<{ t: string; v?: string }> };
  return { t: b.t, text: b.c.map((x) => x.v ?? "").join("") };
};

describe("rv2: markdown — tiêu đề kết thúc bằng '#' không bị cắt mất ký tự", () => {
  it("'## Học C#' giữ nguyên chữ C#", () => {
    expect(headText("## Học C#")).toEqual({ t: "h", text: "Học C#" });
    expect(headText("# F#")).toEqual({ t: "h", text: "F#" });
  });
  it("dấu đóng kiểu ATX (cách một khoảng trắng) vẫn bị bỏ", () => {
    expect(headText("# Tiêu đề ##")).toEqual({ t: "h", text: "Tiêu đề" });
    expect(headText("## Học C# ##")).toEqual({ t: "h", text: "Học C#" });
  });
});
