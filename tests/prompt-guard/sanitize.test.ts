import { describe, expect, it } from "vitest";
import { ibanValid, luhn, plausibleIssuer, redactionTotal, sanitizeForModel, type RedactionKind } from "../../src/core/prompt-guard";

const kinds = (s: string) => sanitizeForModel(s).redactions.map((r) => r.kind);
const out = (s: string) => sanitizeForModel(s).text;

describe("sanitizeForModel: OTP / mã xác thực", () => {
  const che: Array<[string, string]> = [
    ["Mã OTP của bạn là 482913", "482913"],
    ["OTP: 482913", "482913"],
    ["Mã xác minh của bạn là: 193847. Không chia sẻ cho ai.", "193847"],
    ["Mã xác thực 55667788 có hiệu lực 5 phút", "55667788"],
    ["Mã đăng nhập: 123 456", "123 456"],
    ["Your verification code is 482913.", "482913"],
    ["Use 771234 as your security code", "771234"],
    ["482913 is your verification code", "482913"],
    ["G-482913 is your Google verification code", "482913"],
    ["One-time passcode: 9988", "9988"],
    ["ma xac minh cua ban: 654321", "654321"],
    ["2FA code 4455", "4455"],
    ["Sign-in code: 901 234", "901 234"],
  ];
  for (const [input, secret] of che) {
    it(`che: ${input}`, () => {
      const r = sanitizeForModel(input);
      expect(r.text).not.toContain(secret);
      expect(r.redactions.map((x) => x.kind)).toEqual(["otp"]);
      expect(r.redactions[0]!.count).toBe(1);
    });
  }
  const giu = [
    "Đơn hàng 20260117 đã giao",
    "Tôi cần 482913 đồng",
    "Mã đơn hàng 12345678",
    "Hôm nay là 2026-12-17, họp lúc 15:30",
    "Số điện thoại 0912345678",
    "Your verification code expires in 10 minutes. Order 12345678",
    "The zip code is 100000",
    "mã xác minh 12345678901234",
    "OTP là gì và vì sao nên dùng?",
  ];
  for (const s of giu) it(`KHÔNG che số thường: ${s}`, () => expect(sanitizeForModel(s)).toEqual({ text: s, redactions: [] }));
});

describe("sanitizeForModel: mật khẩu", () => {
  it("che giá trị sau 'mật khẩu:' / 'password=' / 'mật khẩu wifi là'", () => {
    expect(out("mật khẩu: Hunter2!x rồi")).toBe("mật khẩu: [đã che: mật khẩu] rồi");
    expect(out("password = s3cret-pass")).not.toContain("s3cret-pass");
    expect(out("Mật khẩu wifi nhà là Abc12345")).not.toContain("Abc12345");
    expect(out("my password is P@ssw0rd")).not.toContain("P@ssw0rd");
    expect(out('pwd: "với dấu cách 1"')).not.toContain("dấu cách");
    expect(kinds("mật khẩu: Hunter2!x")).toEqual(["password"]);
  });
  it("không che câu hỏi về mật khẩu (mẫu của prompt-guard; redact.ts cũ có thể vẫn che 'mật khẩu là gì' — hành vi có sẵn)", () => {
    for (const s of ["Mật khẩu là gì?", "how do I reset my password", "password is required", "Đổi mật khẩu mới thế nào", "mã pin là gì"]) {
      expect(sanitizeForModel(s, { disable: ["token", "secret-key"] }).redactions, s).toEqual([]);
    }
  });
  it("dấu che không bị redact.ts nuốt thành ***, chạy lại không đổi", () => {
    const a = sanitizeForModel("Mã xác thực: 482913\nmật khẩu: Hunter2!x");
    expect(a.text).toBe("Mã xác thực: [đã che: OTP]\nmật khẩu: [đã che: mật khẩu]");
    expect(sanitizeForModel(a.text)).toEqual({ text: a.text, redactions: [] });
  });
  it("ký tự vùng riêng trong đầu vào không giả được dấu che", () => {
    expect(out("a\uE002b")).toBe("ab");
  });
});

describe("sanitizeForModel: mã khôi phục", () => {
  it("che danh sách mã sau 'recovery codes' / 'mã dự phòng'", () => {
    const txt = "Recovery codes:\nabcde-12345\nfghij-67890\n12345678\n";
    const r = sanitizeForModel(txt);
    expect(r.text).not.toMatch(/abcde-12345|fghij-67890|12345678/);
    expect(r.redactions).toEqual([{ kind: "recovery-code", count: 3 }]);
    expect(out("Mã dự phòng 2FA: 8841-2299 7730-1184")).not.toMatch(/8841|7730/);
  });
  it("che dạng XXXX-XXXX-XXXX đứng riêng", () => {
    expect(out("key A1B2-C3D4-E5F6 nhé")).toBe("key [đã che: mã khôi phục] nhé");
    expect(kinds("ABCD-EFGH-1234-WXYZ")).toEqual(["recovery-code"]);
  });
  it("không che UUID, ngày, slug, văn xuôi", () => {
    for (const s of [
      "id 123e4567-e89b-12d3-a456-426614174000",
      "ngày 2026-12-17 và 17-12-2026",
      "nhánh feat-agents-assistant-2026",
      "test-data-1234 build",
      "Recovery codes are stored safely in your vault",
      "ABCD-EFGH-IJKL",
    ]) expect(sanitizeForModel(s).redactions, s).toEqual([]);
  });
});

describe("sanitizeForModel: số thẻ", () => {
  it("che số thẻ Luhn hợp lệ (liền, cách, gạch)", () => {
    for (const c of ["4111111111111111", "4111 1111 1111 1111", "4111-1111-1111-1111", "5555555555554444", "378282246310005", "6011111111111117"]) {
      const r = sanitizeForModel(`thẻ của tôi ${c} nhé`);
      expect(r.text, c).toContain("[đã che: số thẻ]");
      expect(r.text).not.toMatch(/\d{4}[ -]?\d{4}/);
      expect(r.redactions, c).toEqual([{ kind: "card", count: 1 }]);
    }
  });
  it("không che số thường: mã đơn hàng, dấu thời gian, số sai Luhn, số tiền", () => {
    for (const s of [
      "Đơn hàng 1234567890123456",   // sai Luhn
      "ts=1765900000000",            // 13 chữ số, không có đầu số thẻ
      "Tổng 4111111111111112 đồng",  // đầu 4 nhưng sai Luhn
      "Số tiền 1.250.000.000 VND",
      "id 0000000000000000",
      "tài khoản 970412345678",
    ]) expect(kinds(s), s).not.toContain("card");
  });
  it("Luhn hợp lệ nhưng đầu số lạ: chỉ che khi có từ khóa thẻ ngay cạnh", () => {
    // 1765900000000 không Luhn; dùng số 13 chữ số bắt đầu 1 có Luhn hợp lệ.
    let n = "1000000000000"; while (!luhn(n)) n = String(Number(n) + 1);
    expect(plausibleIssuer(n)).toBe(false);
    expect(kinds(`Mã đơn ${n}`)).not.toContain("card");
    expect(kinds(`Số thẻ tín dụng ${n}`)).toContain("card");
  });
  it("số thẻ đứng sau một dãy số khác vẫn tìm thấy", () => {
    expect(kinds("2026-12-17 4111111111111111")).toContain("card");
  });
});

describe("sanitizeForModel: CCCD/CMND, hộ chiếu, IBAN", () => {
  it("CCCD 12 số / CMND 9 số khi có từ khóa", () => {
    expect(out("Số CCCD của tôi là 012345678901")).not.toContain("012345678901");
    expect(out("CMND: 123456789")).toBe("CMND: [đã che: số định danh]");
    expect(out("012345678901 là số căn cước công dân của tôi")).not.toContain("0123");
    expect(kinds("SSN 123-45-6789")).toEqual(["id-number"]);
    expect(out("Hộ chiếu số B1234567")).not.toContain("B1234567");
  });
  it("không che số 9/12 chữ số không có từ khóa", () => {
    for (const s of ["Mã đơn 012345678901", "Chuyển 123456789 đồng", "Số 9 chữ số 987654321"]) expect(sanitizeForModel(s).redactions, s).toEqual([]);
  });
  it("IBAN hợp lệ (mod 97); sai checksum thì giữ", () => {
    expect(ibanValid("GB82 WEST 1234 5698 7654 32")).toBe(true);
    expect(out("Chuyển vào GB82 WEST 1234 5698 7654 32 nhé")).toBe("Chuyển vào [đã che: IBAN] nhé");
    expect(kinds("DE89370400440532013000")).toEqual(["iban"]);
    expect(kinds("GB83 WEST 1234 5698 7654 32")).toEqual([]);
  });
});

describe("sanitizeForModel: token / khóa (bọc redact.ts)", () => {
  it("phân loại secret-key và token", () => {
    const k = sanitizeForModel("ANTHROPIC key sk-ant-api03-abcdefghijklmnop và AKIAABCDEFGHIJKLMNOP");
    expect(k.text).not.toMatch(/abcdefghijklmnop|AKIAABCDEF/);
    expect(k.redactions.find((r) => r.kind === "secret-key")?.count).toBe(2);
    const t = sanitizeForModel("Authorization: Bearer abcdefghijklmnop12345 và ghp_abcdefghijklmnopqrst");
    expect(t.text).not.toMatch(/abcdefghijkl/);
    expect(t.redactions.find((r) => r.kind === "token")?.count).toBeGreaterThanOrEqual(1);
    expect(kinds("-----BEGIN PRIVATE KEY-----\nMIIEvQ\n-----END PRIVATE KEY-----")).toContain("secret-key");
  });
  it("văn xuôi bình thường không bị đụng", () => {
    const s = "Chiều nay họp lúc 15:00 với team, nhắc tôi gửi báo cáo tuần. Monkey và tokenizer là từ thường.";
    expect(sanitizeForModel(s)).toEqual({ text: s, redactions: [] });
  });
});

describe("sanitizeForModel: tính chất chung", () => {
  it("không đổi chuỗi vô hại, idempotent, tắt từng loại bằng disable", () => {
    const dirty = "OTP 482913; mật khẩu: Hunter2!; thẻ 4111 1111 1111 1111; CCCD 012345678901; key sk-abcdefghijkl";
    const a = sanitizeForModel(dirty);
    expect(a.redactions.map((r) => r.kind).sort()).toEqual(["card", "id-number", "otp", "password", "secret-key"].sort() as RedactionKind[]);
    expect(redactionTotal(a.redactions)).toBe(5);
    expect(sanitizeForModel(a.text).text).toBe(a.text);
    expect(sanitizeForModel(a.text).redactions).toEqual([]);
    expect(sanitizeForModel(dirty, { disable: ["otp"] }).text).toContain("482913");
  });
  it("đầu vào lạ không làm hỏng", () => {
    expect(sanitizeForModel("")).toEqual({ text: "", redactions: [] });
    expect(sanitizeForModel(undefined as unknown as string).text).toBe("");
  });
  it("chuẩn hóa tổ hợp dấu (NFD) tiếng Việt vẫn nhận ra từ khóa", () => {
    expect(out("Mã xác minh: 482913".normalize("NFD"))).not.toContain("482913");
  });
});

describe("sanitizeForModel: chống ReDoS (1 MB)", () => {
  const MB = 1024 * 1024;
  const cases: Record<string, string> = {
    "chữ số liền": "1".repeat(MB),
    "chữ số cách nhau": "1 ".repeat(MB / 2),
    "otp lặp": "otp ".repeat(MB / 4),
    "otp + số": "mã xác minh 12 ".repeat(MB / 15),
    "mật khẩu lặp": "mật khẩu ".repeat(MB / 9),
    "gạch": "A1B2-".repeat(MB / 5),
    "mã khôi phục lặp": "recovery code ".repeat(MB / 14),
    "iban giả": "GB82 WEST ".repeat(MB / 10),
    "KEY lặp": "KEY".repeat(MB / 3),
    "dấu =": "a=".repeat(MB / 2),
    "văn xuôi": "Hôm nay trời đẹp, tôi đi họp lúc 15:30 và ăn trưa. ".repeat(MB / 52),
  };
  for (const [name, input] of Object.entries(cases)) {
    it(`${name}: ≤ 2 giây`, () => {
      const t0 = performance.now();
      sanitizeForModel(input);
      expect(performance.now() - t0).toBeLessThan(2000);
    }, 20_000);
  }
});

describe("hàm phụ", () => {
  it("luhn / plausibleIssuer", () => {
    expect(luhn("4111111111111111")).toBe(true);
    expect(luhn("4111111111111112")).toBe(false);
    expect(plausibleIssuer("4111111111111111")).toBe(true);
    expect(plausibleIssuer("1234567812345670")).toBe(false);
  });
});
