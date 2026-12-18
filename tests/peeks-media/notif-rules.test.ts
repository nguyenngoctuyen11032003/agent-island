import { afterEach, describe, expect, it, vi } from "vitest";
import { arbitrate } from "../../src/core/arbiter";
import type { Activity } from "../../src/core/activity";
import { detectOtp, dndReason, fold, maskOtp, MissedTracker, missedText, pendingText, vipMatch } from "../../src/core/notif-rules";
import { NotificationCenter } from "../../src/main/modules/notifications";
import notifFragment from "../../src/main/settings-fragments/notifications";

describe("vipMatch", () => {
  const list = ["Teams", "Outlook", "Nguyễn Văn An"];
  it("khớp tên app (cả tên dài của Windows), không phân biệt hoa thường", () => {
    expect(vipMatch(list, { app: "Microsoft Teams", title: "Bình" })).toBe("Teams");
    expect(vipMatch(list, { app: "OUTLOOK", title: "Họp 3h" })).toBe("Outlook");
  });
  it("khớp người gửi ở tiêu đề, bỏ qua dấu", () => {
    expect(vipMatch(list, { app: "Zalo", title: "Nguyen Van An" })).toBe("Nguyễn Văn An");
    expect(vipMatch(list, { app: "Zalo", title: "nguyễn văn an (nhóm Dự án)" })).toBe("Nguyễn Văn An");
  });
  it("không khớp nửa chữ, không dò trong nội dung, bỏ mục quá ngắn", () => {
    expect(vipMatch(["Teams"], { app: "Steamship", title: "x" })).toBeUndefined();
    expect(vipMatch(["Nguyễn Văn An"], { app: "Zalo", title: "Nguyễn Văn Anh" })).toBeUndefined();
    expect(vipMatch(["a", " "], { app: "a", title: "a" })).toBeUndefined();
    expect(vipMatch([], { app: "Teams", title: "x" })).toBeUndefined();
  });
  it("tên có ký tự regex không làm hỏng", () => {
    expect(vipMatch(["C++ (team)"], { app: "Slack", title: "C++ (team): build xong" })).toBe("C++ (team)");
  });
  it("fold bỏ dấu và đ", () => expect(fold("  Đặng  Thị Ánh ")).toBe("dang thi anh"));
});

describe("detectOtp", () => {
  it("nhận mã OTP / mã xác thực tiếng Việt và tiếng Anh", () => {
    expect(detectOtp("Mã OTP của bạn là 482913")).toBe("482913");
    expect(detectOtp("Your verification code is 7391")).toBe("7391");
    expect(detectOtp("G-123456 là mã xác minh Google của bạn.")).toBe("123456");
    expect(detectOtp("123 456 là mã xác thực đăng nhập")).toBe("123456");
    expect(detectOtp("Mã: 4829")).toBe("4829");
    expect(detectOtp("Mã của bạn là 90817263")).toBe("90817263");
    expect(detectOtp("Use 556677 as your one-time passcode")).toBe("556677");
  });
  it("tin ngân hàng: bỏ qua số tiền và số tài khoản, lấy đúng mã", () => {
    expect(detectOtp("Mã OTP xác thực giao dịch chuyển khoản 5,000,000 VND tới STK 0123456789 là 482913")).toBe("482913");
    expect(detectOtp("Số tiền 250000 VND. Mã OTP: 771122")).toBe("771122");
  });
  it("số tiền không phải mã", () => {
    expect(detectOtp("Bạn đã chuyển 500000 VND cho Nguyễn Văn An")).toBeUndefined();
    expect(detectOtp("Số dư tài khoản: 1.250.000đ")).toBeUndefined();
    expect(detectOtp("Mã giao dịch: thanh toán 150000đ")).toBeUndefined();
    expect(detectOtp("Your code: $1500 refund")).toBeUndefined();
  });
  it("số điện thoại không phải mã", () => {
    expect(detectOtp("Gọi lại cho anh số 0912 345 678 nhé")).toBeUndefined();
    expect(detectOtp("SĐT 0912345678, mã xác nhận gửi sau")).toBeUndefined();
    expect(detectOtp("Hotline 19001234 hỗ trợ mã OTP")).toBeUndefined();
    expect(detectOtp("+84 9123 4567 verification")).toBeUndefined();
  });
  it("ngày giờ, đơn hàng, PR, số phòng không phải mã", () => {
    expect(detectOtp("Họp lúc 14:30 ngày 16/12/2026")).toBeUndefined();
    expect(detectOtp("Đơn hàng 12345678 đã giao thành công")).toBeUndefined();
    expect(detectOtp("Mã đơn hàng 123456 đang được giao")).toBeUndefined();
    expect(detectOtp("Code review: PR #1234 needs changes")).toBeUndefined();
    expect(detectOtp("Code review cho PR 1234 nhé")).toBeUndefined();
    expect(detectOtp("Mã xác nhận lịch họp phòng 2301")).toBeUndefined();
    expect(detectOtp("Anh gửi file 2026 rồi nhé")).toBeUndefined();
    expect(detectOtp("")).toBeUndefined();
  });
  it("che mã sau khi hết hạn (cả dạng có khoảng trắng)", () => {
    expect(maskOtp("Mã OTP của bạn là 482913", "482913")).toBe("Mã OTP của bạn là ••••••");
    expect(maskOtp("123 456 là mã", "123456")).toBe("•••••• là mã");
    expect(maskOtp("không đổi", "abc")).toBe("không đổi");
  });
});

describe("MissedTracker", () => {
  it("chỉ đếm trong đợt Không làm phiền, tóm tắt đúng một lần", () => {
    const m = new MissedTracker();
    expect(m.record("Teams")).toBe(false);
    expect(m.observe(true, "focus")).toBeUndefined();
    m.record("Teams"); m.record("Zalo"); m.record("Teams"); m.record("Outlook"); m.record("Slack");
    expect(m.pending()).toBe(5);
    expect(m.observe(true, "focus")).toBeUndefined();
    const s = m.observe(false);
    expect(s).toEqual({ count: 5, reason: "focus", sources: ["Teams", "Zalo", "Outlook"], more: 1 });
    expect(m.observe(false)).toBeUndefined();
    expect(m.pending()).toBe(0);
  });
  it("không có tin thì không tóm tắt; đợt mới đếm lại từ đầu", () => {
    const m = new MissedTracker();
    m.observe(true); expect(m.observe(false)).toBeUndefined();
    m.observe(true); m.record("A"); m.observe(false);
    m.observe(true); m.record("B");
    expect(m.observe(false)).toMatchObject({ count: 1, sources: ["B"] });
  });
  it("lý do nặng nhất trong đợt thắng (họp > tập trung > tự bật)", () => {
    const m = new MissedTracker();
    m.observe(true, "dnd"); m.observe(true, "meeting"); m.observe(true, "focus"); m.record("X");
    expect(m.observe(false)?.reason).toBe("meeting");
  });
  it("xóa hết trong lúc đang tắt tiếng: đếm lại 0, vẫn trong đợt", () => {
    const m = new MissedTracker();
    m.observe(true); m.record("A"); m.clearCount();
    expect(m.pending()).toBe(0); expect(m.active()).toBe(true);
    expect(m.observe(false)).toBeUndefined();
  });
  it("lý do theo module giữ DND và câu chữ vi/en", () => {
    expect(dndReason(["pomodoro"])).toBe("focus");
    expect(dndReason(["pomodoro", "calendar"])).toBe("meeting");
    expect(dndReason(["calls"])).toBe("meeting");
    expect(dndReason([])).toBe("dnd");
    expect(missedText({ count: 3, reason: "focus", sources: ["Teams", "Zalo"], more: 2 }, "vi")).toEqual({ text: "Bạn có 3 tin trong lúc tập trung", sub: "Teams, Zalo +2" });
    expect(missedText({ count: 1, reason: "meeting", sources: ["Outlook"], more: 0 }, "en").text).toBe("You got 1 message during your meeting");
    expect(pendingText(4, "vi")).toBe("4 tin chờ");
  });
});

describe("trọng tài: tin ưu tiên vượt Không làm phiền", () => {
  const act = (p: Partial<Activity>): Activity => ({ moduleId: "notifications", key: "latest", priority: 2, persistent: false, createdAt: 1000, expiresAt: 99_000, summary: { icon: "bell", text: "x" }, ...p });
  it("tin thường bị ẩn, tin breakThrough vẫn bung", () => {
    expect(arbitrate({ activities: [act({})], now: 1500, dnd: true }).primary).toBeUndefined();
    const r = arbitrate({ activities: [act({ breakThrough: true })], now: 1500, dnd: true });
    expect(r.primary?.key).toBe("latest");
    expect(r.mode).toBe("notice");
  });
  it("đếm \"N tin chờ\" (mức 1) hiện gọn bên cạnh hoạt động của module giữ DND", () => {
    const pomo: Activity = { moduleId: "pomodoro", key: "run", priority: 1, persistent: true, createdAt: 500, summary: { icon: "focus", text: "25:00" } };
    const r = arbitrate({ activities: [pomo, act({ key: "pending", priority: 1, persistent: true, breakThrough: true, createdAt: 1 })], now: 1500, dnd: true, dndOwners: ["pomodoro"] });
    expect([r.primary?.moduleId, r.secondary?.key]).toEqual(["pomodoro", "pending"]);
    expect(r.mode).toBe("compact");
  });
});

describe("NotificationCenter: mã OTP", () => {
  it("renderer chỉ thấy hasCode, không thấy mã; mã bị che khi quá hạn", () => {
    const c = new NotificationCenter();
    c.add({ source: "windows", app: "Bank", title: "OTP", body: "Mã OTP của bạn là 482913", at: 0, winId: 7, code: "482913", recvAt: 0 });
    const pub = c.list()[0]!;
    expect(pub.hasCode).toBe(true);
    expect(JSON.stringify(pub)).not.toContain("\"code\"");
    expect(c.expireCodes(5 * 60_000)).toBe(0);
    expect(c.expireCodes(11 * 60_000)).toBe(1);
    expect(c.list()[0]).toMatchObject({ body: "Mã OTP của bạn là ••••••" });
    expect(c.list()[0]!.hasCode).toBeUndefined();
  });
});

describe("cài đặt ưu tiên", () => {
  it("mặc định trống (người dùng tự chọn), lọc rác, bỏ trùng", () => {
    expect(notifFragment.defaults.vipList).toEqual([]);
    expect(notifFragment.defaults.vipBreakDnd).toBe(true);
    const v = notifFragment.validate({ vipList: [" Teams ", "Teams", 3, "", "a\u0007b"], vipBreakDnd: "x", missedSummary: false }, notifFragment.defaults);
    expect(v.vipList).toEqual(["Teams", "ab"]);
    expect(v.vipBreakDnd).toBe(true);
    expect(v.missedSummary).toBe(false);
  });
});

describe("module Thông báo: Không làm phiền, tin ưu tiên, tin lỡ, nhắc lại", () => {
  // Module thật với ctx giả (không chép thông báo Windows: không có tiến trình PowerShell).
  async function setup() {
    vi.useFakeTimers();
    const mod = await import("../../src/main/modules/notifications");
    const acts = new Map<string, { priority: number; breakThrough?: boolean; summary: { text: string; sub?: string }; data?: unknown }>();
    const st = { dndUntil: 0, owners: [] as string[], subs: new Set<() => void>(), fire() { for (const f of [...this.subs]) f(); } };
    const settings = { dndUntil: 0, language: "vi", privacyMode: false, features: { notifications: { ...notifFragment.defaults, vipList: ["Teams"] } } };
    mod.bindHost({ dndRequested: () => st.owners.length > 0, dndOwners: () => st.owners, onDndChange: (f: () => void) => { st.subs.add(f); return () => { st.subs.delete(f); }; }, fail: () => {}, onChange: () => {} } as never);
    const ctx = {
      settings: () => ({ ...settings, dndUntil: st.dndUntil }),
      emit: (a: { key: string } & Record<string, unknown>) => acts.set(a.key, a as never),
      remove: (k: string) => acts.delete(k),
      setData: () => {}, setDnd: () => {}, chime: () => {}, isExpanded: () => false, log: () => {},
    };
    mod.mainModule!.start(ctx as never);
    return { mod, acts, st };
  }
  afterEach(async () => { (await import("../../src/main/modules/notifications")).mainModule!.stop(); vi.useRealTimers(); });

  it("ngoài DND: tin thường bung như cũ", async () => {
    const { mod, acts } = await setup();
    mod.pushNotification({ app: "Zalo", title: "An", body: "chào" });
    expect(acts.get("latest")?.summary.text).toBe("An");
    expect(acts.has("pending")).toBe(false);
  });

  it("đang tập trung: tin thường chỉ đếm, tin ưu tiên vẫn bung (chỉ tên app), hết thì tóm tắt một lần", async () => {
    const { mod, acts, st } = await setup();
    st.owners = ["pomodoro"];
    mod.pushNotification({ app: "Zalo", title: "An", body: "chào" });
    expect(acts.has("latest")).toBe(false);
    expect(acts.get("pending")).toMatchObject({ priority: 1, breakThrough: true, summary: { text: "1 tin chờ" } });
    mod.pushNotification({ app: "Microsoft Teams", title: "Sếp", body: "gọi anh" });
    expect(acts.get("latest")).toMatchObject({ breakThrough: true, summary: { text: "Microsoft Teams", sub: "Tin ưu tiên" } });
    expect(acts.get("pending")?.summary.text).toBe("2 tin chờ");
    st.owners = [];
    st.fire(); // host báo nhả DND bằng sự kiện (A8-06), không cần chờ nhịp nền
    expect(acts.has("pending")).toBe(false);
    expect(acts.get("latest")?.summary).toMatchObject({ text: "Bạn có 2 tin trong lúc tập trung", sub: "Zalo, Microsoft Teams" });
    expect(acts.get("latest")?.data).toEqual({ id: "missed", source: "island" });
    acts.delete("latest");
    vi.advanceTimersByTime(4100);
    expect(acts.has("latest")).toBe(false);
  });

  it("chép mã chỉ ở main; nhắc lại sau 15 phút hiện lại với mã đã che", async () => {
    const { mod, acts } = await setup();
    const n = mod.pushNotification({ app: "Bank", title: "OTP", body: "Mã OTP của bạn là 482913" });
    expect(n && n.hasCode).toBe(true);
    if (!n) return;
    expect(acts.get("latest")?.data).toMatchObject({ hasCode: true });
    expect(mod.notifCode(n.id)).toBe("482913");
    expect(mod.notifSnooze(n.id)).toBe(true);
    expect(mod.notifList()).toHaveLength(0);
    vi.advanceTimersByTime(15 * 60_000 + 10);
    const again = mod.notifList();
    expect(again).toHaveLength(1);
    expect(again[0]).toMatchObject({ body: "Mã OTP của bạn là ••••••" });
    expect(again[0]!.hasCode).toBeUndefined();
    expect(mod.notifSnooze("i999")).toBe(false);
  });
});

describe("nhắc việc tự đặt vượt Không làm phiền", () => {
  it("mặc định vượt; tắt tùy chọn thì bị Không làm phiền chặn như cũ", async () => {
    const { dueActivity } = await import("../../src/main/modules/schedule");
    expect(notifFragment.defaults.remindersBreakDnd).toBe(true);
    const d = { id: 1, kind: "remind" as const, text: "Gọi khách hàng", firedAt: 1000, late: false };
    const on = { ...dueActivity(d, notifFragment.defaults.remindersBreakDnd), moduleId: "schedule" };
    const r = arbitrate({ activities: [on], now: 2000, dnd: true, dndOwners: ["pomodoro"] });
    expect(r.primary?.summary.text).toBe("Gọi khách hàng");
    const off = { ...dueActivity(d, false), moduleId: "schedule" };
    expect(arbitrate({ activities: [off], now: 2000, dnd: true }).primary).toBeUndefined();
    expect(notifFragment.validate({ remindersBreakDnd: false }, notifFragment.defaults).remindersBreakDnd).toBe(false);
  });
});
