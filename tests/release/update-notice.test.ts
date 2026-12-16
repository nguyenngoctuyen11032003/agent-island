import { describe, expect, it } from "vitest";
import { formatBytes, noticeModel } from "../../src/renderer/UpdateNotice";

const cur = "0.1.0";

describe("noticeModel", () => {
  it("idle: chỉ có nút Kiểm tra ngay", () => {
    expect(noticeModel({ state: "idle", current: cur })).toMatchObject({ tone: "neutral", title: "updates.idle", actions: [{ id: "check", primary: true }] });
  });
  it("checking: không có nút, đang bận", () => {
    expect(noticeModel({ state: "checking", current: cur })).toMatchObject({ busy: true, actions: [] });
  });
  it("available: Tải về (chính) + Để sau, không có nút cài", () => {
    const m = noticeModel({ state: "available", current: cur, checkedAt: 0, version: "0.2.0", size: 10, signature: "not-configured" });
    expect(m.actions.map((a) => a.id)).toEqual(["download", "later"]);
    expect(m.version).toBe("0.2.0");
  });
  it("downloading: tiến độ 0..1", () => {
    expect(noticeModel({ state: "downloading", current: cur, version: "0.2.0", received: 25, total: 100 }).progress).toBe(0.25);
    expect(noticeModel({ state: "downloading", current: cur, version: "0.2.0", received: 5, total: 0 }).progress).toBe(0);
  });
  it("ready: Cài đặt chỉ xuất hiện ở trạng thái đã kiểm tra", () => {
    expect(noticeModel({ state: "ready", current: cur, version: "0.2.0", signature: "valid" }).actions.map((a) => a.id)).toEqual(["install", "later"]);
  });
  it("up-to-date bị từ chối hạ cấp → thông điệp riêng", () => {
    expect(noticeModel({ state: "up-to-date", current: cur, checkedAt: 0, refused: "downgrade" }).title).toBe("updates.refusedDowngrade");
  });
  it("lỗi hash → thông điệp hash, có Thử lại tải nếu được", () => {
    const m = noticeModel({ state: "error", current: cur, code: "hash-mismatch", message: "x", canRetryDownload: true });
    expect(m).toMatchObject({ tone: "error", body: "updates.errHash" });
    expect(m.actions.map((a) => a.id)).toEqual(["retry", "check"]);
  });
  it("no-release (feed 404) → trung tính, không phải khung lỗi", () => {
    const m = noticeModel({ state: "no-release", current: cur, checkedAt: 0 });
    expect(m).toMatchObject({ tone: "neutral", title: "updates.noRelease", body: "updates.noReleaseBody" });
    expect(m.actions.map((a) => a.id)).toEqual(["check"]);
  });
  it("lỗi mạng khi kiểm tra → chỉ Kiểm tra lại", () => {
    expect(noticeModel({ state: "error", current: cur, code: "network", message: "x" }).actions.map((a) => a.id)).toEqual(["check"]);
  });
});

describe("formatBytes", () => {
  it("đổi đơn vị", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(95 * 1024 * 1024)).toBe("95.0 MB");
    expect(formatBytes(3 * 1024 * 1024 * 1024)).toBe("3.00 GB");
    expect(formatBytes(Number.NaN)).toBe("0 B");
  });
});
