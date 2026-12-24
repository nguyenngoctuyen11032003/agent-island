// AG-02 / MOT-5: nút quyền không nhận cú bấm ngay sau khi yêu cầu mới tới hoặc khi thẻ vừa đổi chỗ.
import { beforeEach, describe, expect, it } from "vitest";
import { ARM_NEW_MS, ARM_SHIFT_MS, armWait, lockPerms, noticeSettled, noticeSubject, notePerms, permArmed, resetArm } from "../../src/renderer/permq/arm";

const T = 1_000_000;
beforeEach(resetArm);

describe("khóa nút quyền", () => {
  it("yêu cầu mới: chờ ARM_NEW_MS rồi mới nhận bấm", () => {
    notePerms([], [{ id: 1 }], T);
    expect(permArmed(1, T)).toBe(false);
    expect(armWait(1, T + 100)).toBe(ARM_NEW_MS - 100);
    expect(permArmed(1, T + ARM_NEW_MS)).toBe(true);
  });
  it("bản chụp sau không làm yêu cầu cũ bị khóa lại", () => {
    notePerms([], [{ id: 1 }], T);
    notePerms([{ id: 1 }], [{ id: 1 }, { id: 2 }], T + 5000);
    expect(permArmed(1, T + 5000)).toBe(true);
    expect(permArmed(2, T + 5000)).toBe(false);
  });
  it("một yêu cầu biến mất (trả lời ở nơi khác): thẻ còn lại trượt vào chỗ con trỏ nên bị khóa", () => {
    notePerms([], [{ id: 1 }, { id: 2 }], T);
    notePerms([{ id: 1 }, { id: 2 }], [{ id: 2 }], T + 5000);
    expect(permArmed(2, T + 5000)).toBe(false);
    expect(permArmed(2, T + 5000 + ARM_SHIFT_MS)).toBe(true);
  });
  it("vừa quyết định xong: khóa mọi thẻ, khóa sau không rút ngắn khóa trước", () => {
    notePerms([], [{ id: 1 }], T);
    lockPerms(T + 5000);
    lockPerms(T + 4000);
    expect(armWait(1, T + 5000)).toBe(ARM_SHIFT_MS);
  });
});

describe("thẻ thông báo đổi phiên", () => {
  it("lần đầu bấm được ngay; đổi phiên thì bỏ qua cú bấm trong ARM_SHIFT_MS", () => {
    noticeSubject("a", T);
    expect(noticeSettled(T)).toBe(true);
    noticeSubject("a", T + 10);
    expect(noticeSettled(T + 10)).toBe(true);
    noticeSubject("b", T + 1000);
    expect(noticeSettled(T + 1000)).toBe(false);
    expect(noticeSettled(T + 1000 + ARM_SHIFT_MS)).toBe(true);
  });
});
