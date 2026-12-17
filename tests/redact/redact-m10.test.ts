import { describe, expect, it } from "vitest";
import { REDACT_MASK } from "../../src/core/m10-types";
import { redact, redactWithReport, shorten } from "../../src/core/redact";
import { isCardNumber, isIban, luhnOk } from "../../src/core/redact-validators";

// Mọi chuỗi dưới đây là GIẢ đúng hình dạng (không phải khóa/thẻ thật). [tên, văn bản dương, phần bí mật không được còn lại, văn bản âm (phải giữ nguyên)]
const PROVIDERS_RAW: Array<[string, string, string, string]> = [
  ["OpenAI sk-", "key s¦k-pro¦j-Ab1¦_Cd2-¦Ef3Gh¦4Ij5K¦l6Mn7¦Op8Qr¦9St0", "Ab1_C¦d2-Ef¦3Gh4I¦j5Kl6¦Mn7Op¦8Qr9S¦t0", "pip install sk-learn là sai tên, dùng scikit-learn"],
  ["Anthropic sk-ant", "x-api¦-key:¦ sk-a¦nt-ap¦i03-Z¦x9Qw8¦Er7Ty¦6Ui5O¦p4As3¦Df2Gh¦1Jk0L¦m-AbC¦dEfGh", "Zx9Qw¦8Er7T¦y6Ui5¦Op4As¦3Df2G¦h1Jk0¦Lm", "sk-ant là tên viết tắt"],
  ["Google AIza", "AIzaS¦yA1b2¦C3d4E¦5f6G7¦h8I9j¦0KlMn¦OpQrS¦tUvW", "SyA1b¦2C3d4¦E5f6G¦7h8I9¦j0K", "AIza ngắn quá không phải khóa"],
  ["GitHub ghp_", "ghp_1¦6C7e4¦2F292¦c6912¦E7710¦c8383¦47Ae1¦78B4a", "16C7e¦42F29¦2c691¦2E771¦0c838¦347Ae¦178B4¦a", "ghp_ chỉ là tiền tố"],
  ["GitHub gho_", "gho_1¦6C7e4¦2F292¦c6912¦E7710¦c8383¦47Ae1¦78B4a", "16C7e¦42F29¦2c691¦2E771¦0c838¦347Ae¦178B4¦a", "gho_x"],
  ["GitHub fine-grained", "githu¦b_pat¦_11AB¦CDEFG¦01234¦56789¦_abcd¦efghi¦jklmn¦opqrs¦tuvwx¦yz", "abcde¦fghij¦klmno¦pqrst¦uvwxy¦z", "github_pat_ngắn"],
  ["Slack xoxb", "xoxb-¦12345¦67890¦12-12¦34567¦89012¦3-AbC¦dEfGh¦IjKlM¦nOpQr¦StUvW¦x", "AbCdE¦fGhIj¦KlMnO¦pQrSt¦UvWx", "xoxb-1"],
  ["Slack xoxp", "xoxp-¦12345¦67890¦12-12¦34567¦89012¦-abcd¦ef012¦34567¦89abc¦def", "abcde¦f0123¦45678¦9abcd¦ef", "xoxp- không có gì"],
  ["Stripe sk_live", "sk_li¦ve_4e¦C39Hq¦LyjWD¦arjtT¦1zdp7¦dc", "4eC39¦HqLyj¦WDarj¦tT1zd¦p7dc", "sk_live_ngắn"],
  ["Stripe rk_test", "rk_te¦st_51¦HxAbC¦dEfGh¦IjKlM¦nOp", "51HxA¦bCdEf¦GhIjK¦lMnOp", "rk_test"],
  ["AWS AKIA", "AKIAI¦OSFOD¦NN7EX¦AMPLE", "IOSFO¦DNN7E¦XAMPL¦E", "AKIAx"],
  ["AWS AKIA + secret trần", "id AK¦IAIOS¦FODNN¦7EXAM¦PLE s¦ecret¦ wJal¦rXUtn¦FEMI/¦K7MDE¦NG/bP¦xRfiC¦YEXAM¦PLEKE¦Y", "wJalr¦XUtnF¦EMI/K¦7MDEN¦G/bPx¦RfiCY¦EXAMP¦LEKEY", "chuỗi 40 ký tự wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY không có access key"],
  ["Azure SAS sig", "https¦://ac¦ct.bl¦ob.co¦re.wi¦ndows¦.net/¦c/b?s¦v=202¦2-11-¦02&si¦g=Zm9¦vYmFy¦YmF6c¦XV4MT¦IzNDU¦2Nzg5¦MA%3D¦%3D&s¦e=203¦0", "Zm9vY¦mFyYm¦F6cXV¦4MTIz¦NDU2N¦zg5MA", "https://acct.blob.core.windows.net/c/b?sv=2022-11-02&se=2030"],
  ["Azure AccountKey", "Defau¦ltEnd¦point¦sProt¦ocol=¦https¦;Acco¦untNa¦me=a;¦Accou¦ntKey¦=QUJD¦REVGR¦0hJSk¦tMTU5¦PUA==¦;", "QUJDR¦EVGR0¦hJSkt¦MTU5P¦UA", "AccountName=a;EndpointSuffix=core.windows.net"],
  ["Azure AD secret", "clien¦t_sec¦ret A¦bc8Q~¦xYz12¦34567¦890ab¦cdefg¦hijkl¦mnopq¦rs", "xYz12¦34567¦890ab¦cdefg¦hijkl¦mnopq¦rs", "Q~ là ký hiệu xấp xỉ"],
  ["npm", "npm_A¦bCdEf¦GhIjK¦lMnOp¦QrStU¦vWxYz¦01234¦56789", "AbCdE¦fGhIj¦KlMnO¦pQrSt¦UvWxY¦z0123¦45678¦9", "npm install"],
  ["Twilio SK", "SK012¦34567¦89abc¦def01¦23456¦789ab¦cdef", "01234¦56789¦abcde¦f0123¦45678¦9abcd¦ef", "SK0123 là mã hàng"],
  ["Twilio auth token (tên)", "TWILI¦O_AUT¦H_TOK¦EN=01¦23456¦789ab¦cdef0¦12345¦6789a¦bcdef", "01234¦56789¦abcde¦f0123¦45678¦9abcd¦ef", "TWILIO_ACCOUNT=none"],
  ["SendGrid", "SG.Ab¦CdEfG¦hIjKl¦MnOpQ¦rStUv¦.AbCd¦EfGhI¦jKlMn¦OpQrS¦tUvWx¦Yz012¦34567¦89AbC¦dEfG", "AbCdE¦fGhIj¦KlMnO¦pQrSt¦Uv", "SG.1 là mã"],
  ["Mailgun", "key-0¦12345¦6789a¦bcdef¦01234¦56789¦abcde¦f", "01234¦56789¦abcde¦f0123¦45678¦9abcd¦ef", "key-123"],
  ["Mailchimp", "abcde¦f0123¦45678¦9abcd¦ef012¦34567¦89-us¦12", "abcde¦f0123¦45678¦9abcd¦ef012¦34567¦89", "abcdef0123456789-us12"],
  ["Shopify", "shpat¦_0123¦45678¦9abcd¦ef012¦34567¦89abc¦def", "01234¦56789¦abcde¦f0123¦45678¦9abcd¦ef", "shpat_short"],
  ["DigitalOcean", "dop_v¦1_012¦34567¦89abc¦def01¦23456¦789ab¦cdef0¦12345¦6789a¦bcdef¦01234¦56789¦abcde¦f", "01234¦56789¦abcde¦f0123¦45678¦9abcd¦ef012¦34567¦89abc¦def", "dop_v1_abc"],
  ["Linear", "lin_a¦pi_Ab¦CdEfG¦hIjKl¦MnOpQ¦rStUv¦WxYz0¦12345¦6789A¦bCd", "AbCdE¦fGhIj¦KlMnO¦pQrSt¦UvWxY¦z0123¦45678¦9AbCd", "lin_api_x"],
  ["Atlassian", "ATATT¦3xFfG¦F0AbC¦dEfGh¦IjKlM¦nOpQr¦StUvW¦xYz01¦23456¦789Ab¦CdEf", "AbCdE¦fGhIj¦KlMnO¦pQrSt¦UvWxY¦z0123¦45", "ATATT3"],
  ["Grafana glsa", "glsa_¦AbCdE¦fGhIj¦KlMnO¦pQrSt¦UvWx1¦2_0a1¦b2c3d", "AbCdE¦fGhIj¦KlMnO¦pQrSt¦UvWx1¦2", "glsa_x"],
  ["Square", "sq0at¦p-AbC¦dEfGh¦IjKlM¦nOpQr¦StUv0¦1", "AbCdE¦fGhIj¦KlMnO¦pQrSt¦Uv01", "sq0atp-x"],
  ["Supabase", "sbp_0¦12345¦6789a¦bcdef¦01234¦56789¦abcde¦f0123¦4567", "01234¦56789¦abcde¦f0123¦45678¦9abcd¦ef012¦34567", "sbp_x"],
  ["Telegram bot", "bot 1¦23456¦789:A¦AFabc¦defgh¦ijklm¦nopqr¦stuvw¦xyz01¦2345", "abcde¦fghij¦klmno¦pqrst¦uvwxy¦z0123¦45", "tỉ lệ 12:30 hôm nay"],
  ["Razorpay", "rzp_l¦ive_A¦bCdEf¦GhIjK¦lMn01", "AbCdE¦fGhIj¦KlMn0¦1", "rzp_x"],
  ["PlanetScale", "pscal¦e_tkn¦_AbCd¦EfGhI¦jKlMn¦OpQrS¦tUvWx¦Yz012¦34567¦89", "AbCdE¦fGhIj¦KlMnO¦pQrSt¦UvWxY¦z0123¦45678¦9", "pscale_tkn_x"],
  ["PuTTY ppk", "PuTTY-User-Key-File-3: ssh-ed25519\nEncryption: none\nPrivate-Lines: 1\nAAAAAbcdefg123456\nPrivate-MAC: 0123abcd", "AAAAAbcdefg123456", "PuTTY là phần mềm SSH"],
];
// Dấu ¦ chỉ để chuỗi giả không khớp bộ quét bí mật của GitHub; bỏ đi khi chạy.
const PROVIDERS = PROVIDERS_RAW.map((r) => r.map((x) => x.replaceAll("¦", "")) as [string, string, string, string]);

describe("redact: nhà cung cấp mới (mỗi mẫu 1 dương + 1 âm)", () => {
  it.each(PROVIDERS)("%s", (_n, pos, secret, neg) => {
    const out = redact(pos);
    expect(out, out).not.toContain(secret);
    expect(redact(neg)).toBe(neg);
  });
});

describe("redact: khóa riêng nhiều dòng", () => {
  it("PEM RSA/OpenSSH/EC/PGP che cả khối, giữ chữ xung quanh", () => {
    for (const kind of ["RSA PRIVATE KEY", "OPENSSH PRIVATE KEY", "EC PRIVATE KEY", "PRIVATE KEY", "ENCRYPTED PRIVATE KEY"]) {
      const body = "MIIEowIBAAKCAQEA7abcdefg\nhijklmnop123456\nqrstuvw";
      const out = redact(`trước\n-----BEGIN ${kind}-----\n${body}\n-----END ${kind}-----\nsau`);
      expect(out).not.toContain("hijklmnop123456");
      expect(out.startsWith("trước\n")).toBe(true);
      expect(out.endsWith("\nsau")).toBe(true);
    }
  });
  it("chứng chỉ công khai KHÔNG bị che", () => {
    const cert = "-----BEGIN CERTIFICATE-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8A\n-----END CERTIFICATE-----";
    expect(redact(cert)).toBe(cert);
  });
});

describe("redact: số thẻ (Luhn + mạng thẻ)", () => {
  const CARDS: Array<[string, string]> = [
    ["Visa liền", "4111111111111111"], ["Visa cách", "4111 1111 1111 1111"], ["Visa gạch", "4111-1111-1111-1111"],
    ["Mastercard", "5555 5555 5555 4444"], ["Mastercard 2-series", "2223003122003222"], ["Amex 4-6-5", "3782 822463 10005"], ["Amex liền", "378282246310005"],
    ["Discover", "6011 1111 1111 1117"], ["JCB", "3530 1113 3330 0000"], ["Diners 14", "3056 930902 5904"], ["UnionPay", "6200 0000 0000 0005"], ["NAPAS", "9704 0000 0000 0018"],
  ];
  it.each(CARDS)("che %s", (_n, num) => {
    const digits = num.replace(/\D/g, "");
    expect(luhnOk(digits)).toBe(true);
    const out = redact(`Thẻ của tôi là ${num}, hết hạn 12/28`);
    expect(out).toContain(REDACT_MASK);
    expect(out).not.toMatch(/\d{4}[ -]?\d{4}[ -]?\d{4}/);
    expect(out).toContain("hết hạn 12/28");
  });
  it("hạn dùng dính liền sau số thẻ không làm lọt thẻ", () => {
    const out = redact("card 4111 1111 1111 1111 12/26 cvv 123");
    expect(out).not.toContain("4111");
    expect(out).toContain("12/26");
  });
  it("số 13–19 chữ số KHÔNG qua Luhn/tiền tố thì giữ nguyên", () => {
    for (const s of ["4111 1111 1111 1112", "1234567890123456", "1609459200000", "9780306406157", "0912345678901", "8112345678901234", "353011133330000"]) {
      expect(redact(s), s).toBe(s);
    }
  });
  it("IMEI 15 số (Luhn đúng nhưng không phải mạng thẻ) giữ nguyên", () => {
    expect(luhnOk("490154203237518")).toBe(true);
    expect(isCardNumber("490154203237518")).toBe(false);
    expect(redact("IMEI 490154203237518")).toBe("IMEI 490154203237518");
  });
  it("số thẻ nằm giữa câu tiếng Việt / xuống dòng / Unicode", () => {
    expect(redact("Thẻ\n4111 1111 1111 1111\nđã khóa")).toBe(`Thẻ\n${REDACT_MASK}\nđã khóa`);
    expect(redact("Số thẻ：4111111111111111。")).toContain(REDACT_MASK);
  });
});

describe("redact: IBAN (mod-97)", () => {
  const OK = ["GB82 WEST 1234 5698 7654 32", "DE89 3704 0044 0532 0130 00", "FR14 2004 1010 0505 0001 3M02 606", "NL91ABNA0417164300", "ES9121000418450200051332", "IT60 X054 2811 1010 0000 0123 456"];
  it.each(OK)("che %s", (iban) => {
    expect(isIban(iban.replace(/ /g, ""))).toBe(true);
    const out = redact(`Chuyển vào IBAN ${iban} nhé`);
    expect(out).toBe(`Chuyển vào IBAN ${REDACT_MASK} nhé`);
  });
  it("IBAN sai checksum hoặc sai độ dài giữ nguyên", () => {
    for (const s of ["GB82 WEST 1234 5698 7654 33", "DE89 3704 0044 0532 0130 0", "XX00 AAAA BBBB CCCC", "AB12 CDEF GHIJ"]) expect(redact(s), s).toBe(s);
  });
});

describe("redact: số tài khoản ngân hàng (chỉ khi có ngữ cảnh)", () => {
  it("có ngữ cảnh → che số, giữ nhãn", () => {
    expect(redact("STK: 0123456789")).toBe(`STK: ${REDACT_MASK}`);
    expect(redact("Số tài khoản 1903 6789 0123 456 tại Techcombank")).toBe(`Số tài khoản ${REDACT_MASK} tại Techcombank`);
    expect(redact("so tai khoan la 0071001234567")).toBe(`so tai khoan la ${REDACT_MASK}`);
    expect(redact("Account number: 12345678901")).toBe(`Account number: ${REDACT_MASK}`);
    expect(redact("a/c no 98765432")).toBe(`a/c no ${REDACT_MASK}`);
  });
  it("KHÔNG ngữ cảnh → giữ nguyên (số điện thoại, mã đơn, ngày…)", () => {
    for (const s of ["0123456789", "Gọi 0912345678", "Mã đơn hàng 123456789012", "Ngày 17/12/2026", "Hóa đơn 20261217001", "Số seri 99887766"]) expect(redact(s), s).toBe(s);
  });
  it("ngữ cảnh nhưng số quá ngắn → giữ nguyên", () => {
    expect(redact("STK 1234567")).toBe("STK 1234567");
  });
});

describe("redact: mật khẩu / PIN", () => {
  it.each([
    ["password=", "password=Hunter2Hunter2", "Hunter2Hunter2"],
    ["pwd:", "pwd: S3cr3tPass", "S3cr3tPass"],
    ["mật khẩu:", "mật khẩu: S3cr3tPass", "S3cr3tPass"],
    ["mật khẩu mới là", "Mật khẩu mới là Xyz123abc", "Xyz123abc"],
    ["mật khẩu wifi", "mật khẩu wifi: abc12345", "abc12345"],
    ["mk:", "mk: Abc12345", "Abc12345"],
    ["PIN", "PIN: 482913", "482913"],
    ["mã PIN là", "mã PIN là 4829", "4829"],
    ["password của tôi là", "password của tôi là Qwerty!2025", "Qwerty!2025"],
  ])("%s", (_n, text, secret) => {
    expect(redact(text)).not.toContain(secret);
  });
  it("không che khi không có giá trị / không phải mật khẩu", () => {
    for (const s of ["Đổi mật khẩu trong cài đặt", "Your password must be 8 characters", "pin: package.json", "mkdir -p src", "pin the version"]) expect(redact(s), s).toBe(s);
  });
});

describe("redact: OTP trong văn bản chung", () => {
  it("che mã có ngữ cảnh (vi + en)", () => {
    expect(redact("Mã OTP của bạn là 482913. Không chia sẻ.")).not.toContain("482913");
    expect(redact("Your verification code is 739104")).not.toContain("739104");
    expect(redact("Ma xac thuc giao dich: 55621")).not.toContain("55621");
  });
  it("số khác trong cùng tin giữ nguyên", () => {
    expect(redact("Mã đơn hàng 123456. Mã OTP: 654321")).toBe(`Mã đơn hàng 123456. Mã OTP: ${REDACT_MASK}`);
  });
  it("không có ngữ cảnh → không che", () => {
    expect(redact("Gọi 0912345678 lúc 14:30 ngày 17/12/2026, số tiền 1.250.000 VND")).toBe("Gọi 0912345678 lúc 14:30 ngày 17/12/2026, số tiền 1.250.000 VND");
  });
});

describe("redact: PII tùy chọn (email, điện thoại)", () => {
  it("mặc định KHÔNG che (giữ hành vi cũ)", () => {
    expect(redact("liên hệ me@example.com hoặc 0912345678")).toBe("liên hệ me@example.com hoặc 0912345678");
  });
  it("pii:true che email và số điện thoại VN/quốc tế", () => {
    const out = redact("me@example.com, 0912 345 678, +84 912 345 678, +1 415 555 0132", { pii: true });
    expect(out).toBe(`${REDACT_MASK}, ${REDACT_MASK}, ${REDACT_MASK}, ${REDACT_MASK}`);
  });
  it("pii:true không che ngày/giờ/số tiền/mã đơn", () => {
    const s = "Ngày 17/12/2026 14:30, 1.250.000 VND, đơn 123456789012, phiên bản 1.2.3";
    expect(redact(s, { pii: true })).toBe(s);
  });
});

describe("redactWithReport", () => {
  it("trả đúng loại và số lần, không chứa giá trị", () => {
    const r = redactWithReport("sk-proj-Ab1Cd2Ef3Gh4Ij5Kl6 và thẻ 4111 1111 1111 1111, STK 0123456789, OTP: 482913, password=abc12345");
    const by = Object.fromEntries(r.hits.map((h) => [h.kind, h.count]));
    expect(by["api-key"]).toBe(1);
    expect(by["card"]).toBe(1);
    expect(by["bank-account"]).toBe(1);
    expect(by["otp"]).toBe(1);
    expect(by["password"]).toBe(1);
    expect(JSON.stringify(r.hits)).not.toMatch(/\d{6}/);
  });
  it("redact() và redactWithReport().text luôn bằng nhau; shorten vẫn che", () => {
    const t = "Mã OTP 482913 thẻ 4111 1111 1111 1111 ghp_16C7e42F292c6912E7710c838347Ae178B4a";
    expect(redactWithReport(t).text).toBe(redact(t));
    expect(shorten(t, 4000)).not.toMatch(/482913|4111 1111|16C7e42F/);
  });
  it("văn bản sạch → không có hits", () => {
    expect(redactWithReport("npm test && git push").hits).toEqual([]);
  });
});

describe("redact M10: hiệu năng (không ReDoS) trên mọi mẫu mới", () => {
  const MB = 1_000_000;
  const adversarial: Array<[string, string]> = [
    ["chữ số lặp (thẻ)", "4".repeat(MB)],
    ["nhóm 4 số + cách", "4111 ".repeat(MB / 5)],
    ["nhóm 4 số + gạch", "4111-".repeat(MB / 5)],
    ["Amex-like lặp", "3782 822463 10005 ".repeat(MB / 18)],
    ["thẻ hợp lệ lặp", "4111 1111 1111 1111 ".repeat(MB / 20)],
    ["IBAN-like lặp", "DE89 3704 0044 0532 0130 00 ".repeat(MB / 28)],
    ["chữ hoa + số lặp (IBAN)", "AB12".repeat(MB / 4)],
    ["STK lặp", "STK 12345678 ".repeat(MB / 13)],
    ["STK + số dài", "STK " + "1 ".repeat(MB / 2)],
    ["tài khoản lặp không số", "tài khoản ".repeat(MB / 10)],
    ["OTP + số lặp", "OTP 123456 ".repeat(MB / 11)],
    ["PIN lặp", "pin: ".repeat(MB / 5)],
    ["mk lặp", "mk: ".repeat(MB / 4)],
    ["AKIA lặp", "AKIAIOSFODNN7EXAMPLE ".repeat(MB / 21)],
    ["AKIA + 120 ký tự lặp", ("AKIAIOSFODNN7EXAMPLE " + "a".repeat(100) + "\n").repeat(MB / 122)],
    ["Telegram-like", "123456789:AA".repeat(MB / 12)],
    ["PuTTY lặp", "PuTTY-User-Key-File-3:".repeat(MB / 22)],
    ["email-like", "a".repeat(MB) + "@"],
    ["email lặp", "a@b.".repeat(MB / 4)],
    ["+84 lặp", "+84 9".repeat(MB / 5)],
    ["số điện thoại-like dài", "0".repeat(MB)],
    ["Q~ lặp", "aaa8Q~".repeat(MB / 6)],
    ["sk-ant lặp", "sk-ant-api03-".repeat(MB / 13)],
    ["dấu = và số", "STK=1234567890".repeat(MB / 14)],
    ["Unicode + số", "ệ1234".repeat(MB / 5)],
  ];
  it.each(adversarial)("1 MB %s", (_n, input) => {
    const t = performance.now();
    redact(input);
    redact(input, { pii: true });
    expect(performance.now() - t).toBeLessThan(2000);
  });
});

describe("redact: validators", () => {
  it("Luhn, IBAN mod-97", () => {
    expect(luhnOk("4111111111111111")).toBe(true);
    expect(luhnOk("4111111111111112")).toBe(false);
    expect(isIban("GB82WEST12345698765432")).toBe(true);
    expect(isIban("GB82WEST12345698765433")).toBe(false);
    expect(isIban("gb82west12345698765432")).toBe(false);
  });
});

describe("redact: tùy chọn skip", () => {
  it("skip: ['otp'] giữ nguyên mã, các loại khác vẫn che", () => {
    const t = "OTP 482913 và password=hunter2xyz";
    const r = redact(t, { skip: ["otp"] });
    expect(r).toContain("482913");
    expect(r).not.toContain("hunter2xyz");
    expect(redact(t)).not.toContain("482913");
  });
});
