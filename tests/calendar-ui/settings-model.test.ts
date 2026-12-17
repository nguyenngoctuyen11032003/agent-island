import { describe, expect, it } from "vitest";
import {
  accountTone, addOffset, checkConnect, checkWorkHours, DAY_ORDER, DEFAULT_M3, fmtHHMM, mergeM3, normalizeOffsets, parseHHMM, removeOffset, scopeKeys, toggleDay,
} from "../../src/renderer/calendar/settings-model";

describe("mốc nhắc", () => {
  it("normalizeOffsets: nguyên, 0..1440, bỏ trùng, giảm dần, tối đa 8, loại giá trị rác", () => {
    expect(normalizeOffsets([2, 10, 0, 10, -5, 1.6, Number.NaN, "7" as unknown as number, 5000])).toEqual([10, 2, 2, 0].filter((v, i, a) => a.indexOf(v) === i));
    expect(normalizeOffsets([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]).length).toBe(8);
    expect(normalizeOffsets([])).toEqual([]);
  });
  it("addOffset/removeOffset giữ thứ tự giảm dần và không thêm trùng", () => {
    expect(addOffset([10, 2, 0], 5)).toEqual([10, 5, 2, 0]);
    expect(addOffset([10, 2, 0], 2)).toEqual([10, 2, 0]);
    expect(removeOffset([10, 5, 2, 0], 5)).toEqual([10, 2, 0]);
  });
});

describe("mergeM3", () => {
  it("thiếu hết thì ra mặc định (mốc 10/2/0, chỉ đọc, giờ làm 9–18 T2–T6, chưa có client ID)", () => {
    const m = mergeM3(undefined);
    expect(m).toEqual(DEFAULT_M3);
    expect(m.reminders.offsets).toEqual([10, 2, 0]);
    expect(m.workHours).toEqual({ days: [1, 2, 3, 4, 5], startMin: 540, endMin: 1080 });
    expect(m.googleClientId).toBe("");
    expect(m.msClientId).toBe("");
  });
  it("nhận từng trường hợp lệ, kẹp giá trị sai về mặc định", () => {
    const m = mergeM3({ reminders: { offsets: [15, 5], escalate: false, travelMin: 9999, respectAlarms: "x" }, workHours: { days: [0, 6, 6, 9], startMin: 600, endMin: 500 }, googleClientId: "id.apps.googleusercontent.com", prepareCard: false });
    expect(m.reminders.offsets).toEqual([15, 5]);
    expect(m.reminders.escalate).toBe(false);
    expect(m.reminders.respectAlarms).toBe(true);
    expect(m.reminders.travelMin).toBe(240);
    expect(m.workHours).toEqual(DEFAULT_M3.workHours);   // giờ kết thúc ≤ bắt đầu: bỏ cả khối
    expect(m.googleClientId).toBe("id.apps.googleusercontent.com");
    expect(m.prepareCard).toBe(false);
  });
});

describe("giờ làm việc", () => {
  it("parseHHMM / fmtHHMM", () => {
    expect(parseHHMM("09:30")).toBe(570);
    expect(parseHHMM("00:00")).toBe(0);
    expect(parseHHMM("24:00")).toBeNull();
    expect(parseHHMM("9h")).toBeNull();
    expect(fmtHHMM(570)).toBe("09:30");
    expect(fmtHHMM(1080)).toBe("18:00");
  });
  it("checkWorkHours báo thiếu ngày hoặc giờ kết thúc không sau giờ bắt đầu", () => {
    expect(checkWorkHours({ days: [1], startMin: 540, endMin: 1080 })).toBeNull();
    expect(checkWorkHours({ days: [], startMin: 540, endMin: 1080 })).toBe("wh_days");
    expect(checkWorkHours({ days: [1], startMin: 600, endMin: 600 })).toBe("wh_order");
  });
  it("tuần bắt đầu từ thứ Hai; toggleDay bật/tắt và giữ thứ tự", () => {
    expect(DAY_ORDER).toEqual([1, 2, 3, 4, 5, 6, 0]);
    expect(toggleDay([1, 2, 3], 6)).toEqual([1, 2, 3, 6]);
    expect(toggleDay([1, 2, 3, 6, 0], 2)).toEqual([1, 3, 6, 0]);
  });
});

describe("tài khoản", () => {
  it("accountTone: nhãn trạng thái và mức nghiêm trọng cho cả năm trạng thái", () => {
    expect(accountTone("ok")).toEqual({ tone: "ok", key: "acc_ok" });
    expect(accountTone("syncing")).toEqual({ tone: "muted", key: "acc_syncing" });
    expect(accountTone("needs-auth")).toEqual({ tone: "err", key: "acc_needs_auth" });
    expect(accountTone("error")).toEqual({ tone: "err", key: "acc_error" });
    expect(accountTone("offline-cache")).toEqual({ tone: "warn", key: "acc_offline_cache" });
  });
  it("scopeKeys: mặc định chỉ đọc; ghi và việc cần làm có nhãn riêng", () => {
    expect(scopeKeys(["read"])).toEqual(["scope_read"]);
    expect(scopeKeys(["read", "write"])).toEqual(["scope_read", "scope_write"]);
    expect(scopeKeys(["read", "tasks"])).toEqual(["scope_read", "scope_tasks"]);
    expect(scopeKeys([])).toEqual(["scope_read"]);
  });
  it("checkConnect: Google cần Client ID + secret của chính người dùng; Microsoft cần Client ID; CalDAV cần https + tài khoản + mật khẩu ứng dụng", () => {
    expect(checkConnect("google", { clientId: "", clientSecret: "s" })).toBe("c_clientId");
    expect(checkConnect("google", { clientId: "a b", clientSecret: "s" })).toBe("c_clientId");
    expect(checkConnect("google", { clientId: "id", clientSecret: "" })).toBe("c_clientSecret");
    expect(checkConnect("google", { clientId: "id", clientSecret: "s" })).toBeNull();
    expect(checkConnect("graph", { clientId: "" })).toBe("c_clientId");
    expect(checkConnect("graph", { clientId: "guid" })).toBeNull();
    expect(checkConnect("caldav", { serverUrl: "http://dav.example.com", username: "u", password: "p" })).toBe("c_url");
    expect(checkConnect("caldav", { serverUrl: "https://dav.example.com", username: "", password: "p" })).toBe("c_user");
    expect(checkConnect("caldav", { serverUrl: "https://dav.example.com", username: "u", password: "" })).toBe("c_password");
    expect(checkConnect("caldav", { serverUrl: "https://dav.example.com", username: "u", password: "p" })).toBeNull();
  });
});
