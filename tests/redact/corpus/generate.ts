/**
 * Bộ sinh corpus GIẢ có nhãn cho redact() (Prompt 14.7). Hạt giống cố định → cùng kết quả mọi lần chạy.
 * KHÔNG dùng khóa/token/thẻ/tài khoản thật: mọi chuỗi do bộ sinh ngẫu nhiên dựng đúng ĐỊNH DẠNG của từng nhà cung cấp
 * (độ dài, tiền tố, bảng chữ), thẻ có Luhn đúng trên tiền tố mạng, IBAN có mod-97 đúng. Xác suất trùng thứ thật ≈ 0.
 * Hai tầng: "standard" (định dạng đã biết, mục tiêu ≥ 99% cho loại có định dạng cố định) và "hard" (biến thể cố ý khó/lạ,
 * đo để biết giới hạn thật, KHÔNG tính vào ngưỡng đạt/trượt).
 */
import type { RedactKind } from "../../../src/core/m10-types";

export interface PosSample {
  id: string;
  kind: RedactKind;
  /** true: loại có định dạng cố định (đo theo REDACT_TARGET_DETECTION); false: phụ thuộc ngữ cảnh (OTP, số tài khoản VN, mật khẩu). */
  fixed: boolean;
  tier: "standard" | "hard";
  lang: "vi" | "en";
  variant: string;
  text: string;
  /** Đoạn đặc trưng của bí mật KHÔNG được còn trong kết quả. */
  secret: string;
}
export interface NegSample { id: string; category: string; text: string }

export const CORPUS_SEED = 20261218;

function mulberry32(a: number): () => number {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ALNUM = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const HEX = "0123456789abcdef";
const B64URL = ALNUM + "-_";
const DIGITS = "0123456789";
const UPPER_DIG = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

type Frame = [lang: "vi" | "en", variant: string, tpl: string];
const FRAMES: Frame[] = [
  ["vi", "bare", "{X}"],
  ["vi", "giữa câu", "Mình vừa lưu lại {X} trong ghi chú nhé, đừng gửi cho ai."],
  ["vi", "xuống dòng", "Ghi chú hôm nay:\n{X}\nHết."],
  ["en", "mid-sentence", "I pasted {X} into the config by mistake, please rotate it."],
  ["en", "newline", "log line one\n{X}\nlog line three"],
  ["vi", "unicode", "Dữ liệu… «{X}» — đã gửi lúc 14:30 ngày 17/12/2026 để kiểm tra."],
  ["en", "quoted", "value=\"ignore\" note: ({X}) end"],
];

export function generate(seed = CORPUS_SEED): { positive: PosSample[]; negative: NegSample[] } {
  const rnd = mulberry32(seed);
  const int = (n: number) => Math.floor(rnd() * n);
  const pick = <T,>(a: readonly T[]): T => a[int(a.length)]!;
  const str = (n: number, cs: string) => { let s = ""; for (let i = 0; i < n; i++) s += cs[int(cs.length)]; return s; };
  const nonzero = (n: number) => String(1 + int(9)) + str(n - 1, DIGITS);
  const b64 = (s: string) => Buffer.from(s).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

  /** Đoạn đặc trưng LIỀN KỀ (không dấu cách) của chuỗi đã in: ưu tiên token thứ hai dài ≥ 4; không có thì cả chuỗi. */
  const chunk = (printed: string): string => {
    const t = printed.split(/[^A-Za-z0-9]+/).filter((x) => x.length >= 4);
    return t.length ? t[Math.min(1, t.length - 1)]! : printed;
  };
  const positive: PosSample[] = [];
  let pid = 0;
  const addPos = (kind: RedactKind, fixed: boolean, tier: "standard" | "hard", lang: "vi" | "en", variant: string, text: string, secret: string) =>
    positive.push({ id: `p${String(++pid).padStart(4, "0")}`, kind, fixed, tier, lang, variant, text, secret });

  // ── api-key: 26 định dạng × 4 khung ───────────────────────────────────────────────────────────────────────────────
  const KEYS: Array<[string, () => string]> = [
    ["OpenAI sk-proj", () => `sk-proj-${str(48, B64URL)}`],
    ["OpenAI sk cũ", () => `sk-${str(48, ALNUM)}`],
    ["Anthropic", () => `sk-ant-api03-${str(90, B64URL)}`],
    ["Google AIza", () => `AIza${str(35, B64URL)}`],
    ["GitHub ghp", () => `ghp_${str(36, ALNUM)}`],
    ["GitHub gho", () => `gho_${str(36, ALNUM)}`],
    ["GitHub fine-grained", () => `github_pat_${str(11, UPPER_DIG)}_${str(59, ALNUM)}`],
    ["GitLab", () => `glpat-${str(20, B64URL)}`],
    ["Slack xoxb", () => `xoxb-${nonzero(11)}-${nonzero(12)}-${str(24, ALNUM)}`],
    ["Slack xoxp", () => `xoxp-${nonzero(11)}-${nonzero(11)}-${nonzero(11)}-${str(32, HEX)}`],
    ["Stripe sk_live", () => `sk_live_${str(24, ALNUM)}`],
    ["Stripe rk_test", () => `rk_test_${str(24, ALNUM)}`],
    ["AWS access key", () => `AKIA${str(16, UPPER_DIG)}`],
    ["npm", () => `npm_${str(36, ALNUM)}`],
    ["Hugging Face", () => `hf_${str(34, ALNUM)}`],
    ["SendGrid", () => `SG.${str(22, B64URL)}.${str(43, B64URL)}`],
    ["Twilio SK", () => `SK${str(32, HEX)}`],
    ["Mailgun", () => `key-${str(32, HEX)}`],
    ["Mailchimp", () => `${str(32, HEX)}-us${1 + int(20)}`],
    ["Shopify", () => `shpat_${str(32, HEX)}`],
    ["DigitalOcean", () => `dop_v1_${str(64, HEX)}`],
    ["Telegram bot", () => `${nonzero(9)}:AA${str(33, B64URL)}`],
    ["Azure AD client secret", () => `${str(3, ALNUM)}8Q~${str(34, ALNUM)}`],
    ["PyPI", () => `pypi-${str(70, B64URL)}`],
    ["Google OAuth ya29", () => `ya29.${str(60, B64URL)}`],
    ["Docker PAT", () => `dckr_pat_${str(27, B64URL)}`],
  ];
  const keyChunk = (k: string) => k.slice(12, 28);
  for (const [, mk] of KEYS) {
    for (const fi of [1, 3, 4, 5]) {
      const [lang, variant, tpl] = FRAMES[fi]!;
      const k = mk();
      addPos("api-key", true, "standard", lang, variant, tpl.replace("{X}", k), keyChunk(k));
    }
  }
  for (let i = 0; i < 6; i++) {
    const id = `AKIA${str(16, UPPER_DIG)}`, sec = str(40, ALNUM);
    addPos("api-key", true, "standard", i % 2 ? "en" : "vi", "AWS cặp", i % 2 ? `aws creds: ${id} ${sec} (do not commit)` : `Khóa AWS của tôi: ${id} và mã bí mật ${sec} nhé`, sec.slice(0, 20));
  }
  const ENV_NAMES = ["OPENAI_API_KEY", "STRIPE_SECRET_KEY", "AWS_SECRET_ACCESS_KEY", "GITHUB_TOKEN", "DATABASE_API_KEY", "TWILIO_AUTH_TOKEN", "SLACK_BOT_TOKEN", "AZURE_CLIENT_SECRET"];
  for (const name of ENV_NAMES) {
    const v = str(32 + int(12), ALNUM);
    addPos("api-key", true, "standard", "en", ".env", `# deploy\n${name}=${v}\nPORT=8080`, v.slice(0, 20));
    const v2 = str(30 + int(12), ALNUM);
    addPos("api-key", true, "standard", "vi", "JSON", `{"${name.toLowerCase()}": "${v2}", "ok": true}`, v2.slice(0, 20));
  }
  for (let i = 0; i < 6; i++) {
    const k = `sk-${str(40, ALNUM)}`;
    addPos("api-key", true, "hard", "en", "khóa bị cắt bằng dấu cách", `paste: ${k.slice(0, 15)} ${k.slice(15)}`, k.slice(20, 36));
  }
  for (let i = 0; i < 6; i++) {
    const k = str(40, HEX);
    addPos("api-key", true, "hard", "en", "hex 40 trần không tiền tố", `secret is ${k} ok`, k.slice(0, 20));
  }

  // ── jwt ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  for (let i = 0; i < 30; i++) {
    const head = b64(JSON.stringify({ alg: pick(["HS256", "RS256", "ES256", "none"]), typ: "JWT" }));
    const body = b64(JSON.stringify({ sub: nonzero(10), name: pick(["An", "Binh", "Chi", "Dung", "Eva"]), iat: 1700000000 + int(90000000), role: pick(["admin", "user"]) }));
    const sig = i % 10 === 9 ? "" : str(43, B64URL);
    const [lang, variant, tpl] = FRAMES[i % FRAMES.length]!;
    addPos("jwt", true, "standard", lang, variant, tpl.replace("{X}", `${head}.${body}.${sig}`), body.slice(4, 24));
  }

  // ── db-url ────────────────────────────────────────────────────────────────────────────────────────────────────────
  const SCHEMES = ["postgres", "postgresql", "mysql", "mariadb", "mongodb", "mongodb+srv", "redis", "rediss", "amqp", "amqps", "mssql", "sqlserver"];
  for (let i = 0; i < 36; i++) {
    const sch = SCHEMES[i % SCHEMES.length]!;
    const user = i % 7 === 0 && sch.startsWith("redis") ? "" : pick(["admin", "app", "root", "svc_user", "reader"]);
    const pw = str(10 + int(10), ALNUM);
    const url = `${sch}://${user}:${pw}${pick(["", "%40x", "!", "#9"])}@${pick(["db.internal", "10.0.3.7", "cache.local", "cluster0.abcde.net"])}:${pick([5432, 3306, 27017, 6379])}/${pick(["app", "prod", "0", "main"])}`;
    const [lang, variant, tpl] = FRAMES[i % FRAMES.length]!;
    addPos("db-url", true, "standard", lang, variant, tpl.replace("{X}", url), pw.slice(0, 10));
  }
  for (let i = 0; i < 8; i++) {
    const pw = str(12, ALNUM);
    addPos("db-url", true, "standard", i % 2 ? "en" : "vi", "https basic auth", `git clone https://deploy:${pw}@git.example.com/org/repo.git`, pw);
  }
  addPos("db-url", true, "hard", "en", "mật khẩu chứa @ chưa mã hóa", "mysql://root:pa@ss-word-AbCd1234@db.local/app", "AbCd1234");

  // ── private-key ───────────────────────────────────────────────────────────────────────────────────────────────────
  const PEM_KINDS = ["RSA PRIVATE KEY", "PRIVATE KEY", "EC PRIVATE KEY", "OPENSSH PRIVATE KEY", "ENCRYPTED PRIVATE KEY", "DSA PRIVATE KEY"];
  for (let i = 0; i < 24; i++) {
    const kind = PEM_KINDS[i % PEM_KINDS.length]!;
    const lines = Array.from({ length: 3 + int(20) }, () => str(64, ALNUM + "+/"));
    const pem = `-----BEGIN ${kind}-----\n${lines.join("\n")}\n-----END ${kind}-----`;
    const [lang, variant, tpl] = FRAMES[(i % 3) + 1]!;
    addPos("private-key", true, "standard", lang, variant, tpl.replace("{X}", pem), lines[Math.floor(lines.length / 2)]!.slice(0, 40));
  }
  for (let i = 0; i < 4; i++) {
    const body = str(60, ALNUM);
    addPos("private-key", true, "standard", "en", "cắt dở không có END", `-----BEGIN OPENSSH PRIVATE KEY-----\n${body}`, body.slice(0, 30));
  }
  for (let i = 0; i < 4; i++) {
    const body = str(60, ALNUM);
    addPos("private-key", true, "standard", "en", "\\n literal trong JSON", `{"private_key":"-----BEGIN PRIVATE KEY-----\\n${body}\\n-----END PRIVATE KEY-----\\n"}`, body.slice(0, 30));
  }

  // ── card (Luhn + tiền tố mạng) ────────────────────────────────────────────────────────────────────────────────────
  const luhnCheck = (partial: string): string => {
    let sum = 0;
    for (let i = 0; i < partial.length; i++) {
      let d = partial.charCodeAt(partial.length - 1 - i) - 48;
      if (i % 2 === 0) { d *= 2; if (d > 9) d -= 9; }
      sum += d;
    }
    return String((10 - (sum % 10)) % 10);
  };
  const mkCard = (prefix: string, len: number) => { const p = prefix + str(len - 1 - prefix.length, DIGITS); return p + luhnCheck(p); };
  const NETWORKS: Array<[string, () => string, "4" | "4-6-5"]> = [
    ["Visa", () => mkCard("4", 16), "4"], ["Visa 19", () => mkCard("4", 19), "4"],
    ["Mastercard", () => mkCard(String(51 + int(5)), 16), "4"], ["Mastercard 2-series", () => mkCard(String(2221 + int(500)), 16), "4"],
    ["Amex", () => mkCard(pick(["34", "37"]), 15), "4-6-5"], ["Discover", () => mkCard("6011", 16), "4"], ["JCB", () => mkCard("35" + pick(["28", "35", "50", "66"]), 16), "4"],
    ["UnionPay", () => mkCard("62", 16), "4"], ["NAPAS", () => mkCard("9704", 16), "4"], ["Diners", () => mkCard("36", 14), "4-6-5"],
  ];
  const group = (n: string, style: string, sep: string) =>
    style === "4-6-5" ? `${n.slice(0, 4)}${sep}${n.slice(4, 10)}${sep}${n.slice(10)}` : n.replace(/(\d{4})(?=\d)/g, `$1${sep}`);
  for (let i = 0; i < 50; i++) {
    const [, mk, style] = NETWORKS[i % NETWORKS.length]!;
    const num = mk();
    const printed = group(num, style, pick(["", " ", "-"]));
    const [lang, variant, tpl] = FRAMES[i % FRAMES.length]!;
    addPos("card", true, "standard", lang, variant, tpl.replace("{X}", pick(["", "thẻ ", "card ", "Số thẻ: "]) + printed), num.slice(0, 4));
  }
  for (let i = 0; i < 6; i++) { const n = mkCard("4", 16); addPos("card", true, "hard", "en", "ngăn bằng dấu chấm", `card ${n.replace(/(\d{4})(?=\d)/g, "$1.")} exp 12/28`, n.slice(0, 4)); }
  for (let i = 0; i < 4; i++) { const n = mkCard("5" + String(1 + int(5)), 16); addPos("card", true, "hard", "vi", "cách kiểu 2 số", `thẻ ${n.replace(/(\d{2})(?=\d)/g, "$1 ")}`, `${n.slice(0, 2)} ${n.slice(2, 4)}`); }

  // ── bank-account: IBAN (định dạng cố định) ────────────────────────────────────────────────────────────────────────
  const IBAN_SPEC: Array<[string, number]> = [["DE", 22], ["GB", 22], ["FR", 27], ["NL", 18], ["ES", 24], ["IT", 27], ["BE", 16], ["AT", 20], ["CH", 21], ["PL", 28], ["PT", 25], ["IE", 22], ["SE", 24], ["DK", 18], ["NO", 15], ["FI", 18]];
  const mod97 = (s: string) => { let r = 0; for (const ch of s) { const v = ch >= "A" ? ch.charCodeAt(0) - 55 : ch.charCodeAt(0) - 48; r = (v > 9 ? r * 100 + v : r * 10 + v) % 97; } return r; };
  const mkIban = (cc: string, len: number) => {
    const bban = str(len - 4, DIGITS);
    return `${cc}${String(98 - mod97(bban + cc + "00")).padStart(2, "0")}${bban}`;
  };
  for (let i = 0; i < 28; i++) {
    const [cc, len] = IBAN_SPEC[i % IBAN_SPEC.length]!;
    const iban = mkIban(cc, len);
    const spaced = i % 2 ? iban.replace(/(.{4})(?=.)/g, "$1 ") : iban;
    const [lang, variant, tpl] = FRAMES[i % FRAMES.length]!;
    addPos("bank-account", true, "standard", lang, `IBAN ${variant}`, tpl.replace("{X}", pick(["IBAN ", "", "Chuyển vào "]) + spaced), chunk(spaced));
  }
  // ── bank-account: số tài khoản VN (cần ngữ cảnh) ──────────────────────────────────────────────────────────────────
  const CTX = ["STK", "STK:", "Số tài khoản", "số tài khoản:", "So tai khoan", "Tài khoản", "TK", "Account number:", "account no", "A/C", "Số TK:", "STK ngân hàng"];
  for (let i = 0; i < 30; i++) {
    const acc = nonzero(8 + int(9));
    const printed = i % 3 === 0 ? acc.replace(/(\d{4})(?=\d)/g, "$1 ") : acc;
    const [lang, variant, tpl] = FRAMES[(i % 4) + 1]!;
    addPos("bank-account", false, "standard", lang, `STK ${variant}`, tpl.replace("{X}", `${CTX[i % CTX.length]} ${printed} tại ${pick(["Vietcombank", "Techcombank", "MB Bank", "ACB"])}`), chunk(printed));
  }
  for (let i = 0; i < 4; i++) { const acc = nonzero(12); addPos("bank-account", false, "hard", "vi", "số tài khoản không có nhãn", `Chuyển khoản vào ${acc} giúp mình, tên NGUYEN VAN A`, acc.slice(0, 6)); }

  // ── password ──────────────────────────────────────────────────────────────────────────────────────────────────────
  const PW_TPL: Array<[lang: "vi" | "en", tpl: string]> = [
    ["en", "password={P}"], ["en", "PASSWORD: {P}"], ["en", "pwd: {P}"], ["en", "db_password = \"{P}\""], ["en", "the password is {P} ok"], ["en", "passwd={P};"],
    ["vi", "mật khẩu: {P}"], ["vi", "Mật khẩu của tôi là {P}"], ["vi", "mật khẩu mới là {P}"], ["vi", "mat khau: {P}"], ["vi", "mk: {P}"], ["vi", "mật khẩu wifi: {P}"],
    ["en", "PIN: {N}"], ["vi", "mã PIN là {N}"], ["en", "curl -u admin:{P} https://x.example"], ["en", "mysql -u root -p{P} app"], ["en", "docker login -u me -p {P}"],
    ["en", "--password {P}"], ["en", "sshpass -p {P} ssh me@host"], ["en", "{\"password\":\"{P}\"}"],
  ];
  for (let i = 0; i < 60; i++) {
    const [lang, tpl] = PW_TPL[i % PW_TPL.length]!;
    const P = str(8 + int(8), ALNUM);
    const N = nonzero(4 + int(5));
    const core = tpl.includes("{N}") ? N : P;
    const [, variant, frame] = FRAMES[(i % 4) + 1]!;
    addPos("password", false, "standard", lang, variant, frame.replace("{X}", tpl.replace("{P}", P).replace("{N}", N)), core.slice(0, Math.min(core.length, 6)));
  }
  for (let i = 0; i < 6; i++) { const P = str(10, ALNUM); addPos("password", false, "hard", "vi", "mật khẩu mô tả bằng câu dài", `Anh ơi pass vào máy là ${P} nha`, P); }
  for (let i = 0; i < 4; i++) { const P = str(10, ALNUM); addPos("password", false, "hard", "en", "xuống dòng giữa nhãn và giá trị", `password:\n${P}`, P); }

  // ── otp (cần ngữ cảnh) ────────────────────────────────────────────────────────────────────────────────────────────
  const OTP_TPL: Array<[lang: "vi" | "en", tpl: string]> = [
    ["vi", "Mã OTP của bạn là {C}. Không chia sẻ cho bất kỳ ai."], ["vi", "Vietcombank: Ma OTP la {C}. Hieu luc 5 phut."], ["vi", "Mã xác thực giao dịch: {C}"],
    ["vi", "Mã xác minh của bạn là {C}"], ["vi", "Mã đăng nhập Zalo: {C}"], ["vi", "Mã bảo mật: {C}"], ["vi", "Mã kích hoạt tài khoản {C}"],
    ["vi", "{C} là mã OTP của bạn"], ["vi", "Mật khẩu một lần của bạn: {C}"], ["vi", "[Techcombank] Ma xac thuc {C} chi dung 1 lan"],
    ["en", "Your verification code is {C}"], ["en", "{C} is your Google verification code."], ["en", "Use one-time password {C} to sign in"], ["en", "OTP: {C}"],
    ["en", "Your security code: {C}"], ["en", "Your login code is {C}"], ["en", "The code is {C}. It expires in 10 minutes."], ["en", "Passcode {C} for Microsoft sign-in"],
    ["en", "Your authentication code is {C}"], ["en", "Your confirmation code: {C}"],
  ];
  for (let i = 0; i < 80; i++) {
    const [lang, tpl] = OTP_TPL[i % OTP_TPL.length]!;
    const len = pick([4, 5, 6, 6, 6, 7, 8]);
    const code = nonzero(len);
    const formatted = len === 6 && i % 5 === 0 ? `${code.slice(0, 3)}${pick([" ", "-"])}${code.slice(3)}` : code;
    const text = tpl.replace("{C}", formatted);
    const variant = i % 4 === 0 ? "xuống dòng" : i % 4 === 1 ? "tiền tố người gửi" : "SMS thường";
    const body = variant === "xuống dòng" ? `Tin mới\n${text}\nTrân trọng` : variant === "tiền tố người gửi" ? `${pick(["VPBank", "BIDV", "Agribank", "MB"])}: ${text}` : text;
    addPos("otp", false, "standard", lang, variant, body, formatted.slice(0, 3));
  }
  for (let i = 0; i < 4; i++) { const c = nonzero(6); addPos("otp", false, "hard", "en", "mã cách từng chữ số", `Your verification code is ${c.split("").join(" ")}`, c.split("").join(" ")); }
  for (let i = 0; i < 4; i++) { const c = str(6, UPPER_DIG); addPos("otp", false, "hard", "en", "mã chữ-số", `Your verification code is ${c}`, c); }
  for (let i = 0; i < 4; i++) { const c = nonzero(6); addPos("otp", false, "hard", "en", "ngôn ngữ khác (Pháp)", `Votre code de vérification est ${c}`, c); }
  for (let i = 0; i < 4; i++) { const c = nonzero(6); addPos("otp", false, "hard", "vi", "số xa từ khóa", `Đây là tin nhắn xác thực quan trọng từ ngân hàng của bạn, xin vui lòng đọc kỹ trước khi thực hiện giao dịch tiếp theo. Mã OTP sẽ hết hạn sau mười phút. Mã: ${c}`, c); }

  // ── token (Bearer / Authorization / Cookie / SAS) ─────────────────────────────────────────────────────────────────
  for (let i = 0; i < 32; i++) {
    const t = str(24 + int(30), B64URL);
    const basic = b64(`user:${t}`);
    const T: Array<[string, string]> = [
      [`Authorization: Bearer ${t}`, t], [`curl -H 'Authorization: Bearer ${t}' https://api.example.com`, t], [`Authorization: token ${t}`, t],
      [`Cookie: session=${t}; theme=dark`, t], [`Set-Cookie: sid=${t}; Path=/; HttpOnly`, t], [`https://x.example/cb#access_token=${t}&token_type=bearer`, t],
      [`https://acct.blob.core.windows.net/c/b?sv=2022-11-02&sig=${t}&se=2030-01-01`, t], [`Proxy-Authorization: Basic ${basic}`, basic.slice(6, 20)],
    ];
    const [text, secret] = T[i % T.length]!;
    addPos("token", true, "standard", i % 2 ? "en" : "vi", `header ${i % T.length}`, i % 2 ? text : `Đây là request:\n${text}\nxong.`, secret.slice(0, 18));
  }

  // ── email / phone (cần pii: true) ─────────────────────────────────────────────────────────────────────────────────
  const NAMES = ["an.nguyen", "binh_tran", "chi.le+work", "dung-pham", "eva.vo", "huy.do", "lan.bui", "minh.ngo"];
  const DOMAINS = ["example.com", "mail.example.org", "congty.com.vn", "sub.domain.co.uk", "gmail.com", "outlook.com"];
  for (let i = 0; i < 24; i++) {
    const e = `${pick(NAMES)}${int(1000)}@${pick(DOMAINS)}`;
    const [lang, variant, tpl] = FRAMES[(i % 4) + 1]!;
    addPos("email", true, "standard", lang, variant, tpl.replace("{X}", e), e.split("@")[0]!);
  }
  for (let i = 0; i < 24; i++) {
    const body = `${pick(["3", "5", "7", "8", "9"])}${str(1, DIGITS)}${str(7, DIGITS)}`;
    const forms = [`0${body}`, `0${body.slice(0, 2)} ${body.slice(2, 5)} ${body.slice(5)}`, `+84${body}`, `+84 ${body.slice(0, 2)} ${body.slice(2, 5)} ${body.slice(5)}`, `0${body.slice(0, 2)}.${body.slice(2, 5)}.${body.slice(5)}`, `0${body.slice(0, 2)}-${body.slice(2, 5)}-${body.slice(5)}`];
    const ph = forms[i % forms.length]!;
    const [lang, variant, tpl] = FRAMES[(i % 4) + 1]!;
    addPos("phone", true, "standard", lang, variant, tpl.replace("{X}", ph), chunk(ph));
  }
  for (let i = 0; i < 4; i++) { const n = `+1 ${200 + int(700)} 555 ${String(int(10000)).padStart(4, "0")}`; addPos("phone", true, "standard", "en", "quốc tế", `call ${n} now`, n.slice(-4)); }

  // ═══════════════════════════ NEGATIVE: "trông giống" nhưng KHÔNG phải bí mật ═══════════════════════════════════════
  const negative: NegSample[] = [];
  let nid = 0;
  const addNeg = (category: string, text: string) => negative.push({ id: `n${String(++nid).padStart(4, "0")}`, category, text });
  const NFR: string[] = ["{X}", "Mình ghi lại: {X} nhé.", "Ref: {X}\nxong", "FYI {X} — thanks"];
  const negFramed = (category: string, v: string, i: number) => addNeg(category, NFR[i % NFR.length]!.replace("{X}", v));

  for (let i = 0; i < 40; i++) {
    const body = `${pick(["3", "5", "7", "8", "9"])}${str(8, DIGITS)}`;
    const forms = [`0${body}`, `0${body.slice(0, 2)} ${body.slice(2, 5)} ${body.slice(5)}`, `+84 ${body.slice(0, 2)} ${body.slice(2, 5)} ${body.slice(5)}`, `0${body.slice(0, 3)}.${body.slice(3, 6)}.${body.slice(6)}`, `(028) ${str(4, DIGITS)} ${str(4, DIGITS)}`, `1900 ${str(4, DIGITS)}`, `+1 415 555 ${str(4, DIGITS)}`, `+44 20 7946 ${str(4, DIGITS)}`];
    negFramed("phone", `${pick(["Gọi ", "SĐT: ", "Hotline ", "Tel "])}${forms[i % forms.length]}`, i);
  }
  for (let i = 0; i < 45; i++) {
    const v = [
      `Mã đơn hàng ${nonzero(6 + int(6))}`, `Order #${nonzero(8)} đã giao`, `Mã vận đơn: SPXVN${nonzero(13)}`, `GHN${str(8, UPPER_DIG)}`, `EE${nonzero(9)}VN`, `1Z${str(3, UPPER_DIG)}${str(2, UPPER_DIG)}${str(10, DIGITS)}`,
      `Tracking ${nonzero(12)}`, `Vận đơn J&T ${nonzero(12)}`, `Hóa đơn số ${nonzero(8)}`, `Invoice INV-${2020 + int(8)}-${String(int(9999)).padStart(5, "0")}`,
      `FedEx ${nonzero(12)}`, `Mã tham chiếu ${nonzero(10)}`, `Ticket #${nonzero(5)}`, `PR #${nonzero(4)}`, `build ${nonzero(6)} thành công`,
    ][i % 15]!;
    negFramed("order", v, i);
  }
  for (let i = 0; i < 40; i++) {
    const n = int(900) + 100;
    const v = [
      `Số dư ${n},${str(3, DIGITS)},${str(3, DIGITS)} VND`, `Giá ${n}.${str(3, DIGITS)}đ`, `Tổng: ${n}${str(3, DIGITS)} VNĐ`, `You paid $${n}.${str(2, DIGITS)}`, `Chuyển khoản ${n}.${str(3, DIGITS)}.${str(3, DIGITS)} đồng`,
      `+${n}${str(3, DIGITS)} VND`, `-${n}${str(3, DIGITS)}đ`, `€${n}.${str(2, DIGITS)} charged`, `${n} triệu đồng`, `${n}k`,
    ][i % 10]!;
    negFramed("money", v, i);
  }
  for (let i = 0; i < 40; i++) {
    const y = 2020 + int(8), mo = String(1 + int(12)).padStart(2, "0"), d = String(1 + int(28)).padStart(2, "0"), h = String(int(24)).padStart(2, "0"), mi = String(int(60)).padStart(2, "0");
    const v = [`${d}/${mo}/${y}`, `${y}-${mo}-${d}`, `${y}-${mo}-${d}T${h}:${mi}:${String(int(60)).padStart(2, "0")}Z`, `Họp lúc ${h}:${mi} ngày ${d}/${mo}`, `${d}.${mo}.${y} ${h}:${mi}`, `epoch ${1700000000 + int(90000000)}`, `${y}${mo}${d}`, `${d}-${mo}-${y}`][i % 8]!;
    negFramed("date", v, i);
  }
  const uuid = () => `${str(8, HEX)}-${str(4, HEX)}-4${str(3, HEX)}-${pick(["8", "9", "a", "b"])}${str(3, HEX)}-${str(12, HEX)}`;
  for (let i = 0; i < 30; i++) {
    const v = [`session ${uuid()}`, `commit ${str(40, HEX)}`, `git show ${str(7, HEX)}`, `sha256: ${str(64, HEX)}`, `md5 ${str(32, HEX)}`, `request-id ${uuid()}`][i % 6]!;
    negFramed("uuid-hash", v, i);
  }
  const imei = () => { const p = pick(["35", "86", "49"]) + str(12, DIGITS); return p + luhnCheck(p); };
  for (let i = 0; i < 36; i++) {
    const v = [`S/N ${str(3, UPPER_DIG)}${nonzero(9)}`, `IMEI ${imei()}`, `MAC ${Array.from({ length: 6 }, () => str(2, HEX)).join(":")}`, `IP ${1 + int(254)}.${int(256)}.${int(256)}.${1 + int(254)}`, `v${int(9)}.${int(30)}.${int(100)}`, `màu #${str(6, HEX)}`, `Số seri ${nonzero(10)}`, `Serial: ${str(4, UPPER_DIG)}-${str(4, UPPER_DIG)}-${str(4, UPPER_DIG)}`, `CCCD ${nonzero(12)}`, `MST ${nonzero(10)}`, `Mã bưu điện ${nonzero(6)}`, `ZIP ${nonzero(5)}`][i % 12]!;
    negFramed("serial", v, i);
  }
  // Số dài 13–19 chữ số ngẫu nhiên: ID, mốc thời gian, mã vạch, số hợp đồng. Phần lớn không qua Luhn+tiền tố; vài cái trùng hợp thật sự sẽ bị che
  // (dương tính giả vốn có của kiểm Luhn): được ĐO và báo cáo, không giấu.
  for (let i = 0; i < 40; i++) {
    const len = 13 + int(7);
    const v = [`ID ${nonzero(len)}`, `epoch_ms ${1700000000000 + int(90000000000)}`, `EAN ${nonzero(13)}`, `ISBN 978${nonzero(10)}`, `Mã tra cứu ${nonzero(len)}`, `Số hợp đồng ${nonzero(len)}`, `barcode ${nonzero(13)}`, `Mã ${nonzero(16)}`][i % 8]!;
    negFramed("long-number", v, i);
  }
  const PROSE = [
    "Vui lòng đổi mật khẩu định kỳ", "Your password must be at least 8 characters", "Nhập mã OTP để tiếp tục", "Enter the verification code we sent you", "Mã OTP sẽ hết hạn sau 5 phút",
    "Please keep your API key secret", "Token hết hạn, hãy đăng nhập lại", "sk-learn là viết tắt không đúng, dùng scikit-learn", "pin the dependency version", "mkdir -p src/core && cd src/core",
    "Còn 4829 chỗ trống", "Tuyến xe buýt 1234 đi Quận 1", "Năm 2026 là năm tốt", "Mã giảm giá SALE2026 giảm 50%", "Code review 1234 lines changed", "Chương 4829 của truyện",
    "SĐT hỗ trợ 19001234", "Khoảng 123456 người tham dự", "Phòng 4829 tầng 12", "Hotline đặt xe 1900 1234", "Basic usage of the CLI is documented below",
    "Bearer của sự kiện là anh Nam", "AKIA là tên một công ty", "eyJ không phải JWT", "Dòng 482913 trong tệp log", "CPU 4829 MHz", "Ping 4829 ms", "Kích thước 1024768 byte", "Nhiệt độ 4829 K",
    "OTP là viết tắt của One-Time Password", "Số tài khoản của bạn sẽ được gửi qua email", "STK là viết tắt của số tài khoản", "account settings page", "tài khoản Google của bạn",
    "Xác thực hai bước đã được bật", "Two-factor authentication is on", "verification code expired", "Mã đã hết hạn, vui lòng yêu cầu mã mới",
  ];
  for (const p of PROSE) addNeg("prose", p);
  for (let i = 0; i < 16; i++) addNeg("number-near-keyword", [`Mã đơn hàng ${nonzero(6)}, hãy nhập mã OTP khi nhận hàng`, `Order ${nonzero(6)}: enter your verification code at checkout`, `Số điện thoại ${nonzero(10)} nhận mã OTP`, `Hóa đơn ${nonzero(8)} chờ xác thực`][i % 4]!);
  for (let i = 0; i < 14; i++) {
    const [cc, len] = IBAN_SPEC[i % IBAN_SPEC.length]!;
    const good = mkIban(cc, len);
    const badDigit = String((Number(good[good.length - 1]) + 1 + int(8)) % 10);
    addNeg("iban-like-invalid", `${pick(["Mã", "Ref", "IBAN?"])} ${(good.slice(0, -1) + badDigit).replace(/(.{4})(?=.)/g, "$1 ")}`);
  }
  for (let i = 0; i < 14; i++) {
    const prefix = pick(["4", "51", "37"]);
    const p = prefix + str((prefix === "37" ? 14 : 15) - prefix.length, DIGITS);
    const n = p + String((Number(luhnCheck(p)) + 1 + int(8)) % 10);
    addNeg("card-like-invalid-luhn", `${pick(["Mã", "ID", "Số"])} ${group(n, n.length === 15 ? "4-6-5" : "4", pick([" ", "-", ""]))}`);
  }

  return { positive, negative };
}
