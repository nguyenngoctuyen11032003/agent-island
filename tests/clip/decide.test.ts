import { describe, expect, it } from "vitest";
import { decideClip, isExcludedApp, isInputMethodApp, normalizeApp, type DecideInput } from "../../src/core/clip-decide";
import { looksLikeOtp, looksLikePassword, looksLikeSecret } from "../../src/core/clip-detect";
import { DEFAULT_CLIP_SETTINGS } from "../../src/core/m8-types";

const on = { ...DEFAULT_CLIP_SETTINGS, enabled: true };
const d = (text: string, over: Partial<DecideInput> = {}) => decideClip({ text, settings: on, ...over });
const reason = (text: string, over: Partial<DecideInput> = {}) => { const r = d(text, over); return r.store ? "store" : r.reason; };

// Dữ liệu GIẢ hoàn toàn (không phải mật khẩu/khóa thật).
const SHOULD_DROP_PASSWORD = [
  "xK9#mP2$vL", "P@ssw0rd!", "Tr0ub4dor&3", "Winter2024!", "Summer2024", "Welcome123", "Qw3rty!uiop", "aB3dE5gH7jK9mN2pQ4",
  "Zx9$Lm2@Pq", "kJ8/mP2+xQ9=", "Xk9m-Pv2q-Lr8t", "9fK#2mQ!zR7pLx", "Fz8&Gh3*Jk1^Mn5%", "wJ4tZ9vB2nX7cY1qR6sD3fG8hK5", "Pa$$w0rd2024", "Hunter2!Hunter2",
];
const SHOULD_KEEP_TOKEN = [
  "SKU-12345-AB", "ABC-1234-XYZ", "IMG_20240512_123456.jpg", "Report_Final-v2.docx", "my_variable_2", "snake_case_name", "getUserById", "getItem2",
  "iPhone15", "README.md", "package-lock.json", "how-to-install-node-18-on-windows-11", "v1.2.3-beta.1", "2024-05-12T10:30:00Z", "2024-05-12",
  "550e8400-e29b-41d4-a716-446655440000", "AA:BB:CC:DD:EE:FF", "fe80::1ff:fe23:4567:890a", "https://example.com/path?x=1&y=2", "http://localhost:3000/api/v1/users",
  "john.doe99@example.com", "C:\\Users\\Tuyen\\Documents\\Report 2024.docx".replace(/ /g, "_"), "C:\\Program\\Files\\App\\app.exe", "/usr/local/bin/node", "src/core/clip-decide.ts", "~/projects/agent-island",
  "www.example.com", "example.com:8080", "+84912345678", "0912345678", "(028)3822-1234", "0912.345.678", "1,234,567.89", "$1,299.00", "1080p", "3b5f2c1", "9fceb02d0ae598e95dc970b74767f19372d61af8",
  "Nguyễn", "Hello", "abcdefghij", "ABCDEFGHIJ", "@john_doe99", "#hashtag2024", "git@github.com:user/repo.git",
];
const SHOULD_DROP_OTP = [
  "123456", "1234", "12345678", "123 456", "123-456", "1234 5678", "G-123456", "G-482913", "code: 123456", "Code 123456", "OTP: 4821", "Your verification code is 482913",
  "Mã xác minh của bạn là 482913", "Mã OTP: 123456. Không chia sẻ mã này với bất kỳ ai", "mã xác thực: 12-34-56", "123456 is your verification code", "Your Grab code is 482 913",
  "Mã của bạn để đăng nhập: 482913. Không chia sẻ", "PIN: 4821", "Use 789012 as your security code", "  654321  ",
];
const SHOULD_KEEP_PLAIN = [
  "Xin chào, đây là một đoạn văn bản bình thường để thử nghiệm.", "The quick brown fox jumps over the lazy dog", "Họp lúc 10:30 ngày 12/05/2024 ở phòng 301",
  "const x = foo(bar, 42);\nreturn x + 1;", "function add(a, b) { return a + b; }", "SELECT * FROM users WHERE id = 5;", "git commit -m \"fix: sửa lỗi\"", "npm run build && npm test",
  "Số điện thoại: 0912 345 678", "Tổng cộng 1.250.000 đ cho 3 sản phẩm", "I wrote 4 lines of code in 2024", "Version 2024 of the product", "Call me at +84 912 345 678", "2 + 2 = 4",
  "ORDER-2024-0042 đã giao", "Ngày 12 tháng 5 năm 2024", "Mã sản phẩm SKU-12345-AB còn hàng", "12/05/2024 10:30", "https://github.com/user/repo/pull/123", "Hello, World!",
  "lorem ipsum dolor sit amet, consectetur adipiscing elit", "你好世界2024，今天天气很好", "# Tiêu đề\n\n- mục 1\n- mục 2\n",
];
const SHOULD_DROP_SECRET = [
  "-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEAfakefakefakefakefakefakefake\n-----END RSA PRIVATE KEY-----",
  "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAABG5vbmU=\n-----END OPENSSH PRIVATE KEY-----",
  "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJmYWtlIn0.c2lnbmF0dXJlZmFrZQ", "sk-abcdefghijklmnop1234567890", "ghp_abcdefghijklmnopqrstuvwxyz0123456789", "AKIAABCDEFGHIJKLMNOP",
  "API_KEY=abc123def456", "password: hunter2", "mật khẩu là matkhau123", "postgres://user:pass@localhost:5432/db", "Authorization: Bearer abcdefghijkl12345678",
  "xoxb-123456789012-abcdefghijkl", "A".repeat(10) + "b1".repeat(40), "curl -H 'Authorization: token abcdef123456' https://x.test",
];

describe("looksLikePassword", () => {
  it.each(SHOULD_DROP_PASSWORD)("bỏ: %s", (s) => expect(looksLikePassword(s)).toBe(true));
  it.each(SHOULD_KEEP_TOKEN)("giữ: %s", (s) => expect(looksLikePassword(s)).toBe(false));
  it.each(SHOULD_KEEP_PLAIN)("giữ văn bản: %s", (s) => expect(looksLikePassword(s)).toBe(false));
  it("biên độ dài 8–64", () => {
    expect(looksLikePassword("aB3$eF6")).toBe(false); // 7
    expect(looksLikePassword("aB3$eF6h")).toBe(true); // 8
    expect(looksLikePassword("aB3$".repeat(16) + "x")).toBe(false); // 65
  });
});

describe("looksLikeOtp", () => {
  it.each(SHOULD_DROP_OTP)("bỏ: %s", (s) => expect(looksLikeOtp(s)).toBe(true));
  it.each([...SHOULD_KEEP_PLAIN, "123", "123456789", "1234567890", "12345678901", "SKU-12345-AB", "0912345678", "12/05/2024", "3.14159", "1,234", "AB-123456", "SKU-12345"])("giữ: %s", (s) => expect(looksLikeOtp(s)).toBe(false));
});

describe("looksLikeSecret", () => {
  it.each(SHOULD_DROP_SECRET)("bỏ: %.40s", (s) => expect(looksLikeSecret(s)).toBe(true));
  it.each(SHOULD_KEEP_PLAIN)("giữ: %.40s", (s) => expect(looksLikeSecret(s)).toBe(false));
});

describe("decideClip: thứ tự và cài đặt", () => {
  it("tắt → disabled", () => expect(reason("hello world", { settings: { ...on, enabled: false } })).toBe("disabled"));
  it("văn bản thường được lưu", () => { for (const s of SHOULD_KEEP_PLAIN) expect(reason(s), s).toBe("store"); });
  it("token có cấu trúc được lưu", () => { for (const s of SHOULD_KEEP_TOKEN) expect(reason(s), s).toBe("store"); });
  it("định dạng riêng tư thắng mọi thứ khác (kể cả văn bản đẹp)", () => {
    expect(reason("văn bản bình thường", { formats: ["ExcludeClipboardContentFromMonitorProcessing", "text/plain"] })).toBe("private-format");
    expect(reason("văn bản bình thường", { formats: ["Clipboard Viewer Ignore"] })).toBe("private-format");
    expect(reason("xin chào", { formats: { has: (f) => f === "ExcludeClipboardContentFromMonitorProcessing", readBuffer: () => Buffer.from([0]) } })).toBe("private-format");
  });
  it("CanIncludeInClipboardHistory: 0 → riêng tư; đọc được 1 → giữ; chỉ có tên (không đọc được) → riêng tư", () => {
    const f = (b: number[]) => ({ has: (n: string) => n === "CanIncludeInClipboardHistory", readBuffer: () => Buffer.from(b) });
    expect(reason("xin chào", { formats: f([0, 0, 0, 0]) })).toBe("private-format");
    expect(reason("xin chào", { formats: f([1, 0, 0, 0]) })).toBe("store");
    expect(reason("xin chào", { formats: ["CanIncludeInClipboardHistory"] })).toBe("private-format");
  });
  it("danh sách định dạng thường → giữ", () => expect(reason("xin chào", { formats: ["text/plain", "text/html"] })).toBe("store"));
  it("ứng dụng loại trừ mặc định (không phân biệt hoa thường, .exe, đường dẫn)", () => {
    for (const app of ["KeePass.exe", "keepassxc", "C:\\Program Files\\Bitwarden\\Bitwarden.exe", "1Password.exe", "Dashlane", "LastPass.exe", "NordPass.exe", "Enpass.exe", "RoboForm.exe", "ProtonPass.exe"])
      expect(reason("văn bản thường", { app }), app).toBe("excluded-app");
    expect(reason("văn bản thường", { app: "notepad.exe" })).toBe("store");
    expect(reason("văn bản thường", {})).toBe("store");
  });
  it("người dùng thêm ứng dụng loại trừ", () => {
    expect(reason("x y z", { app: "MySecretApp.exe", settings: { ...on, excludedApps: ["mysecretapp.exe"] } })).toBe("excluded-app");
    expect(isExcludedApp("foo.exe", ["bar.exe"])).toBe(false);
    expect(isExcludedApp(undefined, ["bar.exe"])).toBe(false);
    expect(normalizeApp("C:\\x\\Foo.EXE")).toBe("foo");
  });
  it("thứ tự lý do: định dạng > ứng dụng > mật khẩu > OTP > bí mật > quá dài", () => {
    expect(reason("P@ssw0rd!", { app: "keepass.exe", formats: ["Clipboard Viewer Ignore"] })).toBe("private-format");
    expect(reason("P@ssw0rd!", { app: "keepass.exe" })).toBe("excluded-app");
    expect(reason("P@ssw0rd!")).toBe("password-like");
    expect(reason("123456")).toBe("otp");
    expect(reason("API_KEY = abc123def456")).toBe("secret");
    expect(reason("lorem ".repeat(1000))).toBe("too-long");
  });
  it("công tắc bỏ qua tắt → vẫn lưu", () => {
    expect(reason("P@ssw0rd!", { settings: { ...on, skipPasswordLike: false } })).toBe("store");
    expect(reason("123456", { settings: { ...on, skipOtp: false } })).toBe("store");
    expect(reason("API_KEY = abc123def456", { settings: { ...on, skipSecretLike: false } })).toBe("store");
    // Định dạng riêng tư và ứng dụng loại trừ KHÔNG có công tắc.
    expect(reason("x", { app: "keepass.exe", settings: { ...on, skipPasswordLike: false, skipOtp: false, skipSecretLike: false } })).toBe("excluded-app");
  });
  it("maxChars", () => {
    expect(reason("a b ".repeat(10), { settings: { ...on, maxChars: 30 } })).toBe("too-long");
    expect(reason("a b ".repeat(5), { settings: { ...on, maxChars: 30 } })).toBe("store");
  });
  it("văn bản rỗng/khoảng trắng: không lưu", () => { expect(d("").store).toBe(false); expect(d("  \n ").store).toBe(false); });
  it("khóa PEM quá dài vẫn được xếp là bí mật (không phải too-long)", () => {
    expect(reason("-----BEGIN PRIVATE KEY-----\n" + "QUJD".repeat(200) + "\n-----END PRIVATE KEY-----", { settings: { ...on, maxChars: 100 } })).toBe("secret");
  });
});

describe("hiệu năng", () => {
  it("1 MB văn bản: quyết định nhanh (< 500 ms)", () => {
    const big = "lorem ipsum dolor ".repeat(60000);
    const t0 = performance.now();
    d(big);
    d("A".repeat(1_000_000));
    expect(performance.now() - t0).toBeLessThan(500);
  });
});

// Bộ gõ tiếng Việt đặt chữ đang gõ vào clipboard: nhận theo TÊN tiến trình (không đoán theo độ dài/dấu).
describe("isInputMethodApp: bộ gõ tiếng Việt", () => {
  it.each(["UniKeyNT.exe", "UniKey.exe", "C:\\Tools\\UniKey\\UniKeyNT.exe", "EVKey.exe", "EVKey32.exe", "EVKey64.exe", "OpenKey.exe", "OpenKey32.exe", "OpenKey64.exe", "GoTiengViet.exe", "VietKey.exe", "vknt.exe"])("%s là bộ gõ", (app) => {
    expect(isInputMethodApp(app)).toBe(true);
  });
  it.each(["Code.exe", "notepad.exe", "unikeyhelper.exe", "evkeyboard.exe", "openkeychain.exe", "myunikey.exe", "vkntool.exe", "", undefined])("%s không phải bộ gõ", (app) => {
    expect(isInputMethodApp(app)).toBe(false);
  });
});
