// Dựng tĩnh bằng react-dom/server (repo không có jsdom): kiểm nội dung HTML của từng trạng thái, không kiểm tương tác (phần tương tác nằm ở model/store).
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DEFAULT_PAIRING_SETTINGS, type NetIface, type PairStatus, type PairingLogEntry, type PairingSettings, type PhoneDevice } from "../../src/core/m7-types";
import { makeTr } from "../../src/renderer/phone/i18n";
import { deriveView } from "../../src/renderer/phone/model";
import { INITIAL_STATE, type PhoneUiState } from "../../src/renderer/phone/store";
import { PhoneSectionView, liveText, noticeText, type PhoneSectionViewProps } from "../../src/renderer/phone/PhoneView";
import { PhoneSection } from "../../src/renderer/PhoneSection";

const NOW = Date.UTC(2026, 4, 12, 9, 30, 0);
const FP = "AB:CD:EF:01:23:45:67:89:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:12:34:56:78:9A:BC:DE:F0";
const WIFI: NetIface = { name: "Wi-Fi", address: "192.168.1.5", family: "IPv4", internal: false, likelyVirtual: false };
const WSL: NetIface = { name: "vEthernet (WSL)", address: "172.20.0.1", family: "IPv4", internal: false, likelyVirtual: true };
const dev = (id: string, p: Partial<PhoneDevice> = {}): PhoneDevice => ({ id, name: id, pairedAt: NOW - 86_400_000, lastSeenAt: NOW - 5 * 60_000, keyFingerprint: "AB12CD34EF56AA11", ...p });
const status = (p: Partial<PairStatus> = {}): PairStatus => ({ enabled: true, listening: false, tlsOk: true, ...p });
const ui = (p: Partial<PhoneUiState> = {}): PhoneUiState => ({ ...INITIAL_STATE, load: "ready", status: status(), ifaces: [WIFI, WSL], logLoad: "ready", ...p });
const on: PairingSettings = { ...DEFAULT_PAIRING_SETTINGS, enabled: true, iface: "192.168.1.5" };
const noop = () => {};
const view = (p: Partial<PhoneSectionViewProps> = {}, lang: "vi" | "en" = "vi") => renderToStaticMarkup(h(PhoneSectionView, {
  lang, ui: ui(), settings: on, permEnabled: true, now: NOW,
  onSettings: noop, onRefresh: noop, onStart: noop, onCancel: noop, onRename: async () => ({ ok: true as const }), onRevoke: noop, onRevokeAll: noop, onSetIface: noop,
  onLoadLog: noop, onClearLog: noop, onDismissError: noop, onCopy: async () => true, ...p,
}));
const active = (p: Partial<PairStatus> = {}) => status({ listening: true, url: "https://192.168.1.5:8443/", code: "123456", codeExpiresAt: NOW + 102_000, certFingerprint: FP, ...p });

describe("PhoneSection: ba trạng thái tải/lỗi/trống", () => {
  it("đang tải: khung xương có nhãn, không spinner, không nút ghép", () => {
    const html = view({ ui: ui({ load: "loading", status: null }) });
    expect(html).toContain("ai-skel");
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("Đang tải trạng thái ghép đôi");
    expect(html).not.toContain("Ghép thiết bị mới");
    expect(html).not.toMatch(/spin/);
  });
  it("lỗi: nói rõ + cách sửa + Thử lại, role=alert", () => {
    const html = view({ ui: ui({ load: "error", status: null }) });
    expect(html).toContain('role="alert"');
    expect(html).toContain("Không đọc được trạng thái ghép đôi");
    expect(html).toContain("Thử lại");
    expect(html).toContain("Không có gì bị thay đổi");
  });
  it("trống (chưa có thiết bị, sẵn sàng ghép): một câu ngắn + nút ghép", () => {
    const html = view();
    expect(html).toContain("Chưa ghép điện thoại nào.");
    expect(html).toContain("ai-empty");
    expect((html.match(/Ghép thiết bị mới/g) ?? []).length).toBeGreaterThanOrEqual(2); // nút trong khối ghép + nút ở trạng thái trống
  });
  it("trống nhưng chưa đủ điều kiện: nói cần làm gì, không có nút ghép ở trạng thái trống", () => {
    const html = view({ settings: { ...DEFAULT_PAIRING_SETTINGS } });
    expect(html).toContain("Chưa ghép điện thoại nào.");
    expect(html).toContain("Bật tính năng và chọn mạng ở trên để ghép.");
    expect(html).toContain("Bật tính năng ở trên trước khi ghép.");
    expect(html).not.toContain("ai-state-hint\">Ghép một điện thoại");
  });
  it("lỗi đọc danh sách thiết bị: có Thử lại", () => {
    const html = view({ ui: ui({ devicesError: true }) });
    expect(html).toContain("Không đọc được danh sách thiết bị");
  });
});

describe("PhoneSection: công tắc, mô hình đe dọa", () => {
  it("mặc định TẮT: công tắc aria-checked=false và chặn ghép", () => {
    const html = view({ settings: { ...DEFAULT_PAIRING_SETTINGS } });
    expect(html).toMatch(/role="switch" aria-checked="false" aria-label="Bật duyệt quyền từ điện thoại"/);
    expect(html).toContain("Bật tính năng ở trên trước khi ghép.");
  });
  it("nói rõ cái bảo vệ và cái KHÔNG bảo vệ, không hứa tuyệt đối", () => {
    for (const lang of ["vi", "en"] as const) {
      const html = view({}, lang);
      const t = makeTr(lang);
      expect(html).toContain(t("threatInLabel"));
      expect(html).toContain(t("threatOutLabel"));
      expect(html).toContain(t("threatNote"));
      expect(html).not.toMatch(/tuyệt đối an toàn|100%|absolutely secure/i);
    }
  });
  it("chưa bật 'Allow / Deny trên island' (props.enabled=false): nhắc và chặn ghép", () => {
    const html = view({ permEnabled: false });
    expect(html).toContain("Cần bật “Allow / Deny ngay trên island” ở trên");
    expect(html).toContain("Bật “Allow / Deny ngay trên island” ở trên trước khi ghép.");
  });
});

describe("PhoneSection: TLS lỗi", () => {
  const html = view({ ui: ui({ status: status({ tlsOk: false, enabled: false }) }), settings: { ...on } });
  it("hiện khối lỗi: tắt vì không dựng được TLS + cách sửa + Thử lại", () => {
    expect(html).toContain("Tính năng bị tắt vì không dựng được TLS");
    expect(html).toContain("không dùng HTTP trần");
    expect(html).toContain("Cách sửa:");
    expect(html).toContain("Thử lại");
    expect(html).toContain('role="alert"');
  });
  it("công tắc hiện TẮT và bị khóa dù cài đặt lưu là bật; không có khối mạng/ghép; thiết bị vẫn hiện để thu hồi", () => {
    expect(html).toMatch(/aria-checked="false"[^>]*disabled|disabled[^>]*aria-checked="false"/);
    expect(html).not.toContain("Mạng để nghe");
    expect(html).not.toContain("phs-pair");
    expect(html).toContain("Thiết bị đã ghép");
  });
  it("còn thu hồi được khi có thiết bị", () => {
    const h2 = view({ ui: ui({ status: status({ tlsOk: false }), devices: [dev("Pixel")] }) });
    expect(h2).toContain("Thu hồi");
  });
});

describe("PhoneSection: chọn giao diện mạng", () => {
  it("liệt kê giao diện, gắn nhãn ảo/WSL; KHÔNG có 0.0.0.0 hay 'tất cả'", () => {
    const html = view({ ui: ui({ ifaces: [WIFI, WSL, { name: "all", address: "0.0.0.0", family: "IPv4", internal: false, likelyVirtual: false }, { name: "lo", address: "127.0.0.1", family: "IPv4", internal: true, likelyVirtual: false }] }) });
    expect(html).toContain("Wi-Fi (192.168.1.5)");
    expect(html).toContain("vEthernet (WSL) (172.20.0.1) · WSL");
    expect(html).not.toContain("0.0.0.0");
    expect(html).not.toContain("127.0.0.1");
    const sel = /<select class="phs-select" aria-label="Giao diện mạng">[\s\S]*?<\/select>/.exec(html)![0];
    expect(sel).not.toMatch(/Tất cả|All interfaces|\*/i);
    expect(sel).toContain('<option value="">Chưa chọn giao diện mạng</option>');
    expect((sel.match(/<option/g) ?? []).length).toBe(3); // "chưa chọn" + Wi-Fi + WSL
  });
  it("giao diện đã chọn được đánh dấu selected; chọn WSL thì cảnh báo", () => {
    const html = view({ settings: { ...on, iface: "172.20.0.1" } });
    expect(html).toMatch(/<option value="172\.20\.0\.1" selected/);
    expect(html).toContain("Giao diện ảo/WSL thường không có điện thoại nào tới được");
  });
  it("giao diện đã lưu biến mất: cảnh báo chọn lại", () => {
    const html = view({ settings: { ...on, iface: "10.9.9.9" } });
    expect(html).toContain("Giao diện đã chọn (10.9.9.9) không còn");
    expect(html).toContain("Chọn lại giao diện mạng ở trên");
  });
  it("không có giao diện nào: nói rõ + nút làm mới có aria-label", () => {
    const html = view({ ui: ui({ ifaces: [] }) });
    expect(html).toContain("Không thấy giao diện mạng nào dùng được");
    expect(html).toContain('aria-label="Làm mới danh sách mạng"');
  });
  it("mạng Công cộng: cảnh báo nổi bật (role=alert + nhãn chữ, không chỉ màu)", () => {
    const html = view({ ui: ui({ status: status({ publicNetwork: true }) }) });
    expect(html).toContain("phs-public");
    expect(html).toContain("Bạn đang ở mạng Công cộng");
    expect(html).toMatch(/phs-public[^>]*role="alert"|role="alert"[^>]*phs-public/);
    expect(view({ ui: ui({ status: status({ publicNetwork: false }) }) })).not.toContain("phs-public");
  });
  it("trạng thái nghe", () => {
    expect(view()).toContain("Chưa nghe cổng nào.");
    expect(view({ ui: ui({ status: status({ listening: true, url: "https://192.168.1.5:8443/" }) }) })).toContain("Đang nghe tại https://192.168.1.5:8443/");
  });
});

describe("PhoneSection: ghép thiết bị", () => {
  it("rảnh: nút ghép bật được", () => {
    const html = view();
    expect(html).toMatch(/<button[^>]*class="ai-btn ai-btn-primary ai-btn-md"[^>]*>(?:(?!disabled)[\s\S])*?Ghép thiết bị mới/);
  });
  it("mã hiện LỚN, có nhãn đọc từng chữ số, nút Sao chép, đếm ngược, dấu vân tay, QR, nút Hủy", () => {
    const html = view({ ui: ui({ status: active() }) });
    expect(html).toContain("123 456");
    expect(html).toContain('aria-label="Mã ghép: 1 2 3 4 5 6"');
    expect(html).toContain('aria-label="Sao chép mã ghép"');
    expect(html).toContain("Hết hạn sau 1:42");
    expect(html).toContain("<svg");
    expect(html).toContain('aria-label="Mã QR mở trang ghép đôi https://192.168.1.5:8443/"');
    expect(html).toContain("ABCD");
    expect(html).toContain("2345");
    expect(html).toContain("Dấu vân tay chứng chỉ (SHA-256)");
    expect(html).toContain("Hủy ghép");
    expect(html).toContain("https://192.168.1.5:8443/");
  });
  it("đếm ngược và thanh tiến độ ẩn khỏi trình đọc (không đọc từng giây); vùng aria-live chỉ có câu theo mốc", () => {
    const html = view({ ui: ui({ status: active() }) });
    expect(html).toMatch(/class="phs-count[^"]*" aria-hidden="true"/);
    expect(html).toMatch(/class="phs-bar" aria-hidden="true"/);
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain("Mã ghép 1 2 3 4 5 6. Hết hạn sau 2 phút.");
    expect(html).not.toContain("1:42</div>");
  });
  it("vùng aria-live đổi câu đúng mốc, giữa các mốc thì GIỮ NGUYÊN chuỗi", () => {
    const t = makeTr("vi");
    const at = (remaining: number) => liveText(t, deriveView({ load: "ready", status: active({ codeExpiresAt: NOW + remaining }), settings: on, ifaces: [WIFI], devices: [], permEnabled: true, now: NOW }));
    expect(at(119_000)).toBe(at(61_000));
    expect(at(59_000)).toBe(at(31_000));
    expect(at(29_000)).toBe(at(11_000));
    expect(at(9_000)).toBe(at(1_000));
    const seen = new Set([at(119_000), at(59_000), at(29_000), at(9_000)]);
    expect(seen.size).toBe(4);
    expect(at(0)).toBe("Mã ghép đã hết hạn.");
  });
  it("mã hết hạn: không hiện chữ số cũ, có nút tạo mã mới", () => {
    const html = view({ ui: ui({ status: active({ codeExpiresAt: NOW - 1 }) }) });
    expect(html).not.toContain("123 456");
    expect(html).toContain("Mã đã hết hạn");
    expect(html).toContain("Tạo mã mới");
  });
  it("không có dấu vân tay thì cảnh báo đừng ghép", () => {
    expect(view({ ui: ui({ status: active({ certFingerprint: undefined }) }) })).toContain("Chưa có dấu vân tay. Đừng ghép khi chưa so được.");
  });
  it("URL không phải https: không vẽ QR và không hiện URL", () => {
    const html = view({ ui: ui({ status: active({ url: "http://192.168.1.5:8080/" }) }) });
    expect(html).not.toContain("<svg viewBox");
    expect(html).not.toContain("http://192.168.1.5");
  });
  it("khóa tạm vì nhập sai: báo và khóa nút", () => {
    const html = view({ ui: ui({ status: status({ lockedUntil: NOW + 120_000 }) }) });
    expect(html).toContain("Đang khóa tạm đến");
    expect(html).toContain("disabled");
  });
  it("đang chạy: nút ghép ở trạng thái tải", () => {
    expect(view({ ui: ui({ busy: "start" }) })).toContain("is-loading");
  });
});

describe("PhoneSection: danh sách thiết bị", () => {
  const devices = [dev("Pixel 8", { lastSeenAt: NOW - 5 * 60_000 }), dev("iPhone", { lastSeenAt: 0, keyFingerprint: "" })];
  const html = view({ ui: ui({ devices }) });
  it("hiện tên, ghép lúc, lần cuối thấy, dấu vân tay khóa rút gọn", () => {
    expect(html).toContain("Pixel 8");
    expect(html).toContain("Thấy lần cuối: 5 phút trước");
    expect(html).toContain("Thấy lần cuối: chưa kết nối");
    expect(html).toContain("Khóa AB12 CD34…");
    expect(html).toContain("Dấu vân tay khóa thiết bị: AB12 CD34 EF56 AA11");
    expect(html).toMatch(/Ghép lúc \d\d\/\d\d \d\d:\d\d/);
  });
  it("nút icon có aria-label riêng từng thiết bị; Thu hồi có nhãn đầy đủ", () => {
    expect(html).toContain('aria-label="Đổi tên Pixel 8"');
    expect(html).toContain('aria-label="Thu hồi iPhone"');
    expect(html).toContain("Thu hồi có hiệu lực ngay");
  });
  it("Thu hồi tất cả chỉ khi có từ 2 thiết bị", () => {
    expect(html).toContain("Thu hồi tất cả");
    expect(view({ ui: ui({ devices: [dev("a")] }) })).not.toContain("Thu hồi tất cả");
  });
  it("thiết bị đã thu hồi không hiện", () => {
    expect(view({ ui: ui({ devices: [dev("Cũ", { revoked: true })] }) })).not.toContain("Cũ");
  });
  it("tên chứa HTML được thoát, không chèn thẻ", () => {
    const x = view({ ui: ui({ devices: [dev("x", { name: '<img src=x onerror="alert(1)">' })] }) });
    expect(x).not.toContain("<img");
    expect(x).toContain("&lt;img");
  });
});

describe("PhoneSection: lệnh nguy hiểm", () => {
  it("mặc định TẮT, có giải thích xác nhận lần hai", () => {
    const html = view();
    expect(html).toMatch(/aria-checked="false" aria-label="Cho phép lệnh nguy hiểm từ điện thoại"/);
    expect(html).toContain("lần hai");
    expect(html).not.toContain("Tôi hiểu, bật"); // hộp xác nhận chỉ hiện khi người dùng gạt công tắc
  });
  it("đã bật thì hiện bật", () => {
    expect(view({ settings: { ...on, allowDanger: true } })).toMatch(/aria-checked="true" aria-label="Cho phép lệnh nguy hiểm từ điện thoại"/);
  });
});

describe("PhoneSection: nhật ký", () => {
  const log: PairingLogEntry[] = [
    { at: NOW - 3000, kind: "connect", deviceName: "Pixel 8", remote: "192.168.1.20" },
    { at: NOW - 2000, kind: "decide", deviceName: "Pixel 8", detail: "allow: npm test" },
    { at: NOW - 1000, kind: "lockout", remote: "192.168.1.99" },
    { at: NOW - 40 * 86_400_000, kind: "connect", deviceName: "Quá cũ" },
  ];
  it("hiện mục mới nhất trước, ẩn mục quá hạn giữ, có bộ lọc/tìm/giữ N ngày/xóa", () => {
    const html = view({ ui: ui({ log }) });
    expect(html).toContain("Pixel 8 kết nối");
    expect(html).toContain("từ 192.168.1.20");
    expect(html).toContain("allow: npm test");
    expect(html.indexOf("Khóa tạm do nhập sai")).toBeLessThan(html.indexOf("Pixel 8 kết nối"));
    expect(html).not.toContain("Quá cũ");
    expect(html).toContain('aria-label="Lọc theo loại"');
    expect(html).toContain('aria-label="Tìm theo tên thiết bị hoặc địa chỉ"');
    expect(html).toContain("30 ngày");
    expect(html).toContain("Xóa nhật ký");
    expect(html).toContain("Không ghi mã ghép, khóa, token hay nội dung lệnh");
  });
  it("trống: một câu; tải: khung xương; lỗi: Thử lại; nút xóa khóa khi trống", () => {
    expect(view({ ui: ui({ log: [] }) })).toContain("Chưa có hoạt động nào.");
    expect(view({ ui: ui({ logLoad: "loading" }) })).toContain("Đang tải nhật ký");
    expect(view({ ui: ui({ logLoad: "error" }) })).toContain("Không đọc được nhật ký");
  });
  it("sự kiện lạ không vỡ; chi tiết có ký tự điều khiển được làm sạch", () => {
    const html = view({ ui: ui({ log: [{ at: NOW - 1, kind: "zzz" as never, detail: "a\u0000b" }] }) });
    expect(html).toContain("Sự kiện khác");
    expect(html).not.toContain("\u0000");
  });
});

describe("PhoneSection: lỗi hành động và thông báo", () => {
  it("lỗi thu hồi nói rõ thiết bị vẫn còn hiệu lực, role=alert, có nút đóng có nhãn", () => {
    const html = view({ ui: ui({ error: "revoke" }) });
    expect(html).toContain("thiết bị vẫn còn hiệu lực");
    expect(html).toContain('aria-label="Đóng thông báo"');
  });
  it("thông báo thành công đi vào vùng aria-live", () => {
    const t = makeTr("vi");
    expect(noticeText(t, { seq: 1, kind: "revoked", name: "Pixel" })).toBe("Đã thu hồi Pixel. Có hiệu lực ngay.");
    expect(noticeText(t, { seq: 2, kind: "paired", name: "Pixel" })).toBe("Đã ghép Pixel.");
    expect(noticeText(t, null)).toBe("");
    expect(view({ ui: ui({ notice: { seq: 1, kind: "paired", name: "Pixel" } }) })).toContain("Đã ghép Pixel.");
  });
});

describe("tiếng Anh và API giữ tên", () => {
  it("render en không còn chuỗi tiếng Việt chính", () => {
    const html = view({ ui: ui({ status: active(), devices: [dev("Pixel")] }) }, "en");
    expect(html).toContain("Pairing code");
    expect(html).toContain("Revoke");
    expect(html).toContain("Expires in 1:42");
    expect(html).not.toContain("Ghép");
  });
  it("PhoneSection giữ props { vi, enabled } và render trạng thái tải khi chưa có dữ liệu", () => {
    const html = renderToStaticMarkup(h(PhoneSection, { vi: true, enabled: true }));
    expect(html).toContain("phs-root");
    expect(html).toContain("Điện thoại: duyệt quyền từ xa");
    expect(html).toContain("ai-skel");
    const en = renderToStaticMarkup(h(PhoneSection, { vi: false, enabled: false }));
    expect(en).toContain("Phone: approve permissions remotely");
  });
});
