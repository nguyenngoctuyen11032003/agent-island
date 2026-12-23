import { describe, expect, it } from "vitest";
import { covers, isJob } from "../src/core/job-wish";

describe("job-wish: chỉ việc nằm trong lời người dùng mới được coi là đã nhờ", () => {
  it("isJob chỉ nhận work và computer", () => {
    expect([isJob({ type: "work", task: "a" }), isJob({ type: "computer", task: "a" })]).toEqual([true, true]);
    expect(isJob({ type: "note", text: "a" })).toBe(false);
  });
  it("covers cần lời người dùng phủ việc được giao; câu rỗng thì không", () => {
    expect(covers("dọn thư mục Downloads", "Sắp xếp các tệp trong thư mục Downloads")).toBe(true);
    expect(covers("", "Sắp xếp các tệp")).toBe(false);
  });
});
