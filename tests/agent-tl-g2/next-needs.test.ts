import { describe, expect, it } from "vitest";
import { pickNextNeeds, type NeedsItem } from "../../src/core/next-needs";

const n = (sessionId: string, need: NeedsItem["need"], since: number, status: NeedsItem["status"] = "needs"): NeedsItem => ({ sessionId, status, need, since });

describe("G2-3 phím tắt toàn cục: nhảy tới phiên Cần bạn kế tiếp", () => {
  const items = [n("reply1", "reply", 10), n("perm2", "permission", 30), n("err1", "error", 20), n("perm1", "permission", 5), n("run", undefined, 1, "running"), n("done", undefined, 2, "done")];
  it("thứ tự ưu tiên: chặn (cũ nhất trước) → lỗi → hỏi-tiếp; bỏ phiên không Cần bạn", () => {
    const seq: string[] = [];
    let cur: string | undefined;
    for (let i = 0; i < 4; i++) { cur = pickNextNeeds(items, { cursor: cur }) ?? undefined; seq.push(cur!); }
    expect(seq).toEqual(["perm1", "perm2", "err1", "reply1"]);
  });
  it("mỗi lần bấm đi tới phiên kế, hết danh sách thì quay vòng về đầu", () => {
    expect(pickNextNeeds(items, { cursor: "reply1" })).toBe("perm1");
  });
  it("chưa có con trỏ → phiên khẩn nhất; con trỏ đã hết cần bạn (phiên không còn trong danh sách) → bắt đầu lại từ đầu", () => {
    expect(pickNextNeeds(items, {})).toBe("perm1");
    expect(pickNextNeeds(items, { cursor: "khong-con" })).toBe("perm1");
  });
  it("không có phiên Cần bạn → null", () => {
    expect(pickNextNeeds([n("r", undefined, 1, "running")], {})).toBeNull();
    expect(pickNextNeeds([], {})).toBeNull();
  });
  it("chỉ một phiên Cần bạn: bấm lại vẫn trả chính nó", () => {
    expect(pickNextNeeds([n("a", "permission", 1)], { cursor: "a" })).toBe("a");
  });
  it("phiên đã hẹn nhắc lại xếp SAU (nhưng vẫn tới được vì người dùng chủ động bấm)", () => {
    const list = [n("a", "permission", 1), n("b", "permission", 2)];
    expect(pickNextNeeds(list, { skip: new Set(["a"]) })).toBe("b");
    expect(pickNextNeeds(list, { cursor: "b", skip: new Set(["a"]) })).toBe("a");
    expect(pickNextNeeds([n("a", "permission", 1)], { skip: new Set(["a"]) })).toBe("a");
  });
  it("cùng mức thì phiên chờ lâu hơn (since nhỏ hơn) trước, ổn định theo id", () => {
    const list = [n("b", "question", 5), n("a", "question", 5), n("c", "plan", 1)];
    expect(pickNextNeeds(list, {})).toBe("c");
    expect(pickNextNeeds(list, { cursor: "c" })).toBe("a");
    expect(pickNextNeeds(list, { cursor: "a" })).toBe("b");
  });
});
