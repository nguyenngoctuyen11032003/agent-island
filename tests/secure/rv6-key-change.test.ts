// Khóa dữ liệu đổi (thư mục userData của Electron bị tạo lại → safeStorage sinh khóa mới): tệp mã hóa bằng khóa cũ thành `.unreadable-<ts>`.
// Người dùng không được hoảng vì "dữ liệu bị hỏng": thông báo phải nêu đúng nguyên nhân; phiên agent (dựng lại được) không cần báo; tệp cũ được dọn có giới hạn.
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { evaluate } from "../../src/core/health-diag";
import { recoveryMessage } from "../../src/core/safe-json";
import { noticeText, wireRecoveryNotice, type NoticeEvent } from "../../src/main/health/recovery-notice";
import { pruneUnreadable } from "../../src/main/secure/unreadable-cleanup";

const DAY = 86_400_000;
const lost = (label: string): NoticeEvent => ({ label, kind: "lost", problem: "undecryptable" });

describe("thông báo khi khóa dữ liệu đổi", () => {
  it("câu cho 'lost + undecryptable' nêu nguyên nhân (khóa mã hóa đổi), không nói 'hỏng'", () => {
    const vi = recoveryMessage(lost("chat"), true);
    expect(vi).toMatch(/khóa/i);
    expect(vi).not.toMatch(/bị hỏng/);
    expect(vi).toMatch(/giữ lại/);
    const en = recoveryMessage(lost("chat"), false);
    expect(en).toMatch(/key/i);
    expect(en).not.toMatch(/damaged/i);
  });
  it("noticeText: chỉ phiên agent + hội thoại do khóa đổi → không có chữ 'bị hỏng', có tên Cuộc trò chuyện", () => {
    const t = noticeText([lost("chat"), lost("sessions")], true);
    expect(t).not.toMatch(/bị hỏng/);
    expect(t).toMatch(/Cuộc trò chuyện/);
    expect(t).not.toMatch(/Phiên agent/); // phiên agent dựng lại được: không liệt kê
  });
  it("noticeText: lẫn sự cố hỏng thường → vẫn giữ câu cũ cho phần hỏng thường", () => {
    const t = noticeText([lost("chat"), { label: "tasks", kind: "lost", problem: "truncated" }], true);
    expect(t).toMatch(/Việc cần làm: tệp bị cắt cụt/);
    expect(t).toMatch(/khóa/i);
  });
  it("wireRecoveryNotice: chỉ mất phiên agent do khóa đổi → KHÔNG hiện thông báo nào", () => {
    const shown: unknown[] = [];
    let handler: (e: NoticeEvent) => void = () => undefined;
    const timers: Array<() => void> = [];
    const h = wireRecoveryNotice({ subscribe: (fn) => { handler = fn; return () => undefined; }, show: (n) => void shown.push(n), vi: () => true, setTimer: (fn) => { timers.push(fn); return 1; }, clearTimer: () => undefined, now: () => 0 });
    handler(lost("sessions"));
    timers.forEach((f) => f());
    h.flush();
    expect(shown).toEqual([]);
  });
  it("wireRecoveryNotice: mất phiên + hội thoại → MỘT thông báo, chỉ nói về hội thoại", () => {
    const shown: Array<{ body: string }> = [];
    let handler: (e: NoticeEvent) => void = () => undefined;
    const h = wireRecoveryNotice({ subscribe: (fn) => { handler = fn; return () => undefined; }, show: (n) => void shown.push(n), vi: () => true, setTimer: () => 1, clearTimer: () => undefined, now: () => 0 });
    handler(lost("sessions")); handler(lost("chat"));
    h.flush();
    expect(shown).toHaveLength(1);
    expect(shown[0]!.body).toMatch(/Cuộc trò chuyện/);
    expect(shown[0]!.body).not.toMatch(/bị hỏng|Phiên agent/);
  });
  it("trang Sức khỏe: phiên agent không giải mã được chỉ là cảnh báo nhẹ (warn), hội thoại vẫn 'bad'", () => {
    const base = { processes: [], totalWorkingSetMB: 10, modules: [], sources: [], fps: 60 };
    expect(evaluate({ ...base, recoveries: [{ at: 1, label: "sessions", kind: "lost", problem: "undecryptable" }] })[0]).toMatchObject({ id: "data-lost", level: "warn" });
    expect(evaluate({ ...base, recoveries: [{ at: 1, label: "chat", kind: "lost", problem: "undecryptable" }] })[0]).toMatchObject({ id: "data-lost", level: "bad" });
  });
});

describe("dọn tệp .unreadable-* cũ", () => {
  const mk = (): string => mkdtempSync(join(tmpdir(), "ai-rv6-"));
  const NOW = 2_000_000_000_000;
  const put = (dir: string, name: string, content = "x") => writeFileSync(join(dir, name), content);

  it("giữ 3 bản mới nhất mỗi họ tệp; xóa bản vừa quá 3 vừa quá 7 ngày; bản quá 3 nhưng còn mới thì giữ", () => {
    const dir = mk();
    try {
      const ages = [1, 2, 3, 10, 20, 30]; // ngày trước
      for (const a of ages) put(dir, `conversations.json.unreadable-${NOW - a * DAY}`);
      put(dir, `conversations.json.unreadable-${NOW - 3 * 3600_000}`); // rất mới, nhưng tính là bản mới nhất
      put(dir, `sessions.json.unreadable-${NOW - 40 * DAY}`); // họ khác, chỉ một bản: giữ
      put(dir, "conversations.json", "dữ liệu thật");
      put(dir, "vault.key", "{}");
      const r = pruneUnreadable(dir, { now: () => NOW });
      const left = readdirSync(dir).sort();
      // 7 bản conversations: mới nhất = 3 giờ, 1 ngày, 2 ngày → giữ; 3 ngày (<7d) giữ; 10/20/30 ngày xóa.
      expect(r.removed.length).toBe(3);
      expect(left).toContain(`conversations.json.unreadable-${NOW - 3 * DAY}`);
      expect(left).not.toContain(`conversations.json.unreadable-${NOW - 10 * DAY}`);
      expect(left).not.toContain(`conversations.json.unreadable-${NOW - 30 * DAY}`);
      expect(left).toContain(`sessions.json.unreadable-${NOW - 40 * DAY}`);
      expect(left).toContain("conversations.json");
      expect(left).toContain("vault.key");
      expect(readFileSync(join(dir, "conversations.json"), "utf8")).toBe("dữ liệu thật");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it("vault.key.unreadable-* và vault.key.bak.unreadable-* là hai họ riêng; luôn giữ bản mới nhất dù rất cũ", () => {
    const dir = mk();
    try {
      put(dir, `vault.key.unreadable-${NOW - 100 * DAY}`);
      put(dir, `vault.key.bak.unreadable-${NOW - 100 * DAY}`);
      expect(pruneUnreadable(dir, { now: () => NOW }).removed).toEqual([]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it("không đụng tệp khác, tệp tên gần giống, thư mục con; thư mục không tồn tại không ném", () => {
    const dir = mk();
    try {
      put(dir, "a.json.unreadable-abc"); put(dir, "a.json.corrupt"); put(dir, "unreadable-1");
      for (let i = 0; i < 6; i++) put(dir, `a.json.unreadable-${NOW - (30 + i) * DAY}`);
      const r = pruneUnreadable(dir, { now: () => NOW });
      expect(r.removed.length).toBe(3);
      expect(readdirSync(dir)).toEqual(expect.arrayContaining(["a.json.unreadable-abc", "a.json.corrupt", "unreadable-1"]));
      expect(() => pruneUnreadable(join(dir, "khong-co"), { now: () => NOW })).not.toThrow();
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it("mốc thời gian trong tên ở tương lai (đồng hồ lệch) được coi là mới: không xóa", () => {
    const dir = mk();
    try {
      for (let i = 0; i < 5; i++) put(dir, `a.json.unreadable-${NOW + (i + 1) * DAY}`);
      expect(pruneUnreadable(dir, { now: () => NOW }).removed).toEqual([]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it("khởi động (boot.ts) gọi dọn sau khi khóa sẵn sàng, chỉ khi ready", () => {
    const s = readFileSync(join(__dirname, "../../src/main/secure/boot.ts"), "utf8");
    expect(s).toMatch(/pruneUnreadable\(DATA_DIR/);
    expect(s).toMatch(/st === "ready"/);
  });
});
