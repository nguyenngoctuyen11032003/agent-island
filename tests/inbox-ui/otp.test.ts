// Giao diện mã xác thực (M10, sec-redact): dựng HTML tĩnh, kiểm tên có thể truy cập, ẩn mã khi chia sẻ màn hình, tiêu đề hàng.
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { InboxOtpView, InboxView } from "../../src/core/inbox-ipc";
import dict from "../../src/renderer/i18n/inbox";
import { ti } from "../../src/renderer/inbox/i18n";
import { ItemRow, ROW_HEIGHT } from "../../src/renderer/inbox/ItemRow";
import { displayTitle, flattenGroups, groupByConversation, otpMinutesLeft } from "../../src/renderer/inbox/model";
import { OtpList } from "../../src/renderer/inbox/OtpStrip";

const NOW = 1_000_000;
const otp = (p: Partial<InboxOtpView> = {}): InboxOtpView => ({ id: "o1", issuer: "Vietcombank", code: "482913", masked: false, receivedAt: NOW, expiresAt: NOW + 3 * 60_000, ...p });
const html = (items: InboxOtpView[], lang: "vi" | "en" = "vi", feedback?: Record<string, "ok" | "fail">) =>
  renderToStaticMarkup(h(OtpList, { items, now: NOW, t: (k, v) => ti(lang, k, v), feedback }));
const view = (p: Partial<InboxView>): InboxView => ({
  id: "a", kind: "message", logicalSource: "zalo", sourceLabel: "Zalo", vip: false, title: "", preview: "", sensitive: true,
  receivedAt: NOW, priority: 2, state: "new", silenced: false, reliability: "best-effort", actions: ["open"], ...p,
});

describe("OtpList", () => {
  it("không có mã → không vẽ gì", () => {
    expect(html([])).toBe("");
  });
  it("hiện 'Mã xác thực từ <Nơi gửi>', mã, thời gian tự xóa và nút Sao chép có aria-label", () => {
    const out = html([otp()]);
    expect(out).toContain("Mã xác thực từ Vietcombank");
    expect(out).toContain("482913");
    expect(out).toContain("Mã tự xóa sau 3 phút");
    expect(out).toContain('aria-label="Sao chép mã xác thực từ Vietcombank"');
    expect(out).toContain(">Sao chép<");
  });
  it("không biết nơi gửi → 'Mã xác thực' (không bịa)", () => {
    const out = html([otp({ issuer: undefined })]);
    expect(out).toContain("Mã xác thực");
    expect(out).not.toContain("từ undefined");
    expect(out).toContain('aria-label="Sao chép mã xác thực"');
  });
  it("khu vực đọc là region có tên và aria-live=polite", () => {
    const out = html([otp()]);
    expect(out).toMatch(/role="region"[^>]*aria-label="Mã xác thực đang chờ"/);
    expect(out).toContain('aria-live="polite"');
  });
  it("đang chia sẻ màn hình (masked) → KHÔNG có chữ số của mã, hiện ••••, nút Sao chép vô hiệu, có ghi chú", () => {
    const out = html([otp({ masked: true, code: null })]);
    expect(out).not.toContain("482913");
    expect(out).toContain("••••");
    expect(out).toContain("Mã đã bị ẩn khi chia sẻ màn hình");
    expect(out).toContain("Mã đã ẩn");
    expect(out).toMatch(/<button[^>]*disabled/);
  });
  it("masked=true dù main lỡ gửi code → vẫn không vẽ mã (phòng thủ nhiều lớp)", () => {
    expect(html([otp({ masked: true, code: "482913" })])).not.toContain("482913");
  });
  it("còn dưới 1 phút → câu 'chưa đầy 1 phút'", () => {
    expect(html([otp({ expiresAt: NOW + 20_000 })])).toContain("chưa đầy 1 phút");
  });
  it("phản hồi sau khi bấm: 'Đã sao chép' / 'Không sao chép được'", () => {
    expect(html([otp()], "vi", { o1: "ok" })).toContain("Đã sao chép");
    expect(html([otp()], "vi", { o1: "fail" })).toContain("Không sao chép được");
  });
  it("tiếng Anh", () => {
    const out = html([otp()], "en");
    expect(out).toContain("Verification code from Vietcombank");
    expect(out).toContain("Code deletes itself in 3 min");
    expect(out).toContain('aria-label="Copy verification code from Vietcombank"');
  });
  it("nhiều mã: mỗi mã một dòng, nút có nhãn riêng", () => {
    const out = html([otp(), otp({ id: "o2", issuer: "Google", code: "112233" })]);
    expect(out.match(/<li /g)).toHaveLength(2);
    expect(out).toContain("Sao chép mã xác thực từ Google");
  });
});

describe("hàng danh sách tin mã xác thực", () => {
  const t = (n: string | undefined) => (n ? ti("vi", "otpFrom", { n }) : ti("vi", "otp"));
  const from = (l: string) => ti("vi", "fromSource", { source: l });
  it("displayTitle: tin có otp → 'Mã xác thực từ …'; không có otp → 'Tin từ <nguồn>' như cũ", () => {
    expect(displayTitle(view({ otp: { issuer: "MoMo", expiresAt: NOW + 1 } }), from, t)).toBe("Mã xác thực từ MoMo");
    expect(displayTitle(view({ otp: { expiresAt: NOW + 1 } }), from, t)).toBe("Mã xác thực");
    expect(displayTitle(view({}), from, t)).toBe(from("Zalo"));
  });
  it("ItemRow hiện tiêu đề mã xác thực và không lộ chữ số nào", () => {
    const x = view({ otp: { issuer: "MoMo", expiresAt: NOW + 60_000 } });
    const out = renderToStaticMarkup(h(ItemRow, {
      row: flattenGroups(groupByConversation([x]), new Set())[0]!, index: 0, setSize: 1, selected: false, expanded: false, now: NOW, style: { height: ROW_HEIGHT },
      t: (k, v) => ti("vi", k, v), onPick: () => {},
    }));
    expect(out).toContain("Mã xác thực từ MoMo");
    expect(out.replace(/dateTime="[^"]*"/, "")).not.toMatch(/\d{4,}/);
  });
  it("otpMinutesLeft: làm tròn lên, tối thiểu 1, 0 khi đã hết hạn", () => {
    expect(otpMinutesLeft(NOW + 1, NOW)).toBe(1);
    expect(otpMinutesLeft(NOW + 60_001, NOW)).toBe(2);
    expect(otpMinutesLeft(NOW, NOW)).toBe(0);
    expect(otpMinutesLeft(NOW - 5, NOW)).toBe(0);
  });
});

describe("i18n mã xác thực", () => {
  const KEYS = ["otp", "otpFrom", "otpRegion", "otpCopy", "otpCopyLabel", "otpCopyLabelFrom", "otpCopied", "otpCopyFailed", "otpMasked", "otpMaskedCode", "otpExpires", "otpExpiresSoon"] as const;
  it("đủ khóa ở cả vi và en, đúng biến {n}/{m}", () => {
    for (const lang of ["vi", "en"] as const) for (const k of KEYS) expect((dict[lang] as Record<string, string>)[k], `${lang}.${k}`).toBeTruthy();
    for (const lang of ["vi", "en"] as const) {
      expect(dict[lang].otpFrom).toContain("{n}");
      expect(dict[lang].otpCopyLabelFrom).toContain("{n}");
      expect(dict[lang].otpExpires).toContain("{m}");
    }
  });
});

describe("hợp đồng mã nguồn UI mã xác thực", () => {
  const src = (f: string) => readFileSync(join(__dirname, "..", "..", "src", "renderer", f), "utf8");
  it("useOtp chỉ chạy bộ hẹn giờ khi đang có mã (không mã → không timer)", () => {
    const s = src("inbox/useOtp.ts");
    expect(s).toMatch(/if \(!items\.length\) return undefined;[\s\S]*(setInterval|setVisibleInterval)/);
  });
  it("không ghi mã ra storage/console", () => {
    for (const f of ["inbox/useOtp.ts", "inbox/OtpStrip.tsx", "inbox/client.ts"]) {
      expect(src(f), f).not.toMatch(/localStorage|sessionStorage|console\./);
    }
  });
  it("InboxTab gắn OtpStrip", () => {
    expect(src("InboxTab.tsx")).toContain("<OtpStrip");
  });
});
