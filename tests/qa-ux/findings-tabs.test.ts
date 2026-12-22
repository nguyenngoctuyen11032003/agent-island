import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { parseStart } from "../../src/main/focus/validate";
import { loadFeatures, mergeFeatures } from "../../src/main/settings-fragments";
import { keyAction as inboxKey } from "../../src/renderer/inbox/keys";
import { keyAction as ctlKey } from "../../src/renderer/controls/keys";
import { PermCard } from "../../src/renderer/Notice";
import { hasMoreBelow } from "../../src/renderer/permq/ScrollBox";
import { parseMinutes } from "../../src/renderer/focus/model";
import { submitThenClear } from "../../src/renderer/ent/study-model";

const css = readFileSync(join(__dirname, "../../src/renderer/island.css"), "utf8");
const clipOf = (f: ReturnType<typeof loadFeatures>) => f.clip as { enabled: boolean; userSet?: boolean };

describe("F01 thẻ quyền: đọc được hết lệnh", () => {
  it("CSS cho cuộn, không cắt", () => {
    expect(css).toMatch(/\.perm \.cmd \{[^}]*overflow: auto/);
  });
  it("khối lệnh focus được bằng bàn phím", () => {
    const perm = { id: "p", sessionId: "s", tool: "Bash", target: "x", detail: "a\nb\nc\nd\ne\nf\ng\nh", createdAt: 0 };
    expect(renderToStaticMarkup(h(PermCard, { perm: perm as never }))).toMatch(/<pre[^>]*tabindex="0"/);
  });
  it("biết khi còn nội dung bên dưới", () => {
    expect(hasMoreBelow({ scrollHeight: 300, clientHeight: 120, scrollTop: 0 })).toBe(true);
    expect(hasMoreBelow({ scrollHeight: 300, clientHeight: 120, scrollTop: 180 })).toBe(false);
  });
});

describe("F02 id việc từ xa", () => {
  it("nhận google:<list>|<task> dài hơn 64", () => {
    const taskId = `google:${"L".repeat(60)}|${"T".repeat(40)}`;
    expect(parseStart({ task: "a", taskId })?.taskId).toBe(taskId);
  });
  it("vẫn từ chối ký tự điều khiển và quá dài", () => {
    expect(parseStart({ taskId: "a\nb" })).toBeNull();
    expect(parseStart({ taskId: "a".repeat(301) })).toBeNull();
  });
});

describe("F03 lịch sử clipboard", () => {
  it("chưa từng đặt thì không có dấu", () => {
    expect(clipOf(loadFeatures(undefined)).userSet).toBeUndefined();
    expect(clipOf(loadFeatures({ clip: { enabled: false } })).userSet).toBeUndefined();
  });
  it("người dùng tắt thì được nhớ qua lần lưu/nạp", () => {
    const on = mergeFeatures(loadFeatures(undefined), { clip: { enabled: true } });
    const off = mergeFeatures(on, { clip: { enabled: false } });
    expect(clipOf(off)).toMatchObject({ enabled: false, userSet: true });
    expect(clipOf(loadFeatures(JSON.parse(JSON.stringify(off)))).userSet).toBe(true);
  });
});

describe("F16/F19 giữ phím", () => {
  const e = { ctrlKey: false, altKey: false, metaKey: false, inField: false, repeat: true };
  it("hộp thư bỏ qua lặp cho xử lý/hoãn, vẫn di chuyển", () => {
    expect(inboxKey({ ...e, key: "e" })).toBeNull();
    expect(inboxKey({ ...e, key: "h" })).toBeNull();
    expect(inboxKey({ ...e, key: "j" })).toBe("next");
  });
  it("điều khiển bỏ qua lặp cho công tắc, giữ âm lượng", () => {
    const c = { tag: "DIV", ctrl: false, alt: false, meta: false, editable: false, repeat: true };
    expect(ctlKey({ ...c, key: "m" })).toBeNull();
    expect(ctlKey({ ...c, key: "ArrowUp" })).toBe("vol-up");
  });
});

describe("F07 số phút", () => {
  it("chuỗi rỗng không bị ép thành 1", () => {
    expect(parseMinutes("")).toBeNull();
    expect(parseMinutes("45")).toBe(45);
    expect(parseMinutes("999")).toBe(600);
    expect(parseMinutes("0")).toBe(1);
  });
});

describe("F08 giữ chữ khi thêm thất bại", () => {
  it("chỉ xóa khi thành công", async () => {
    const clear = vi.fn();
    await submitThenClear(async () => false, clear);
    await submitThenClear(async () => { throw new Error("x"); }, clear);
    expect(clear).not.toHaveBeenCalled();
    await submitThenClear(async () => true, clear);
    expect(clear).toHaveBeenCalledOnce();
  });
});
