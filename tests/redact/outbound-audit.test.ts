// Kiểm toán đường dữ liệu RA NGOÀI (M10 sec-redact, 14.4 mục 2): mỗi đường trong vùng sec-redact phải qua bộ lọc.
// Dữ liệu giả; mã OTP/thẻ/khóa không được xuất hiện ở đầu ra của bất kỳ đường nào.
import { describe, expect, it } from "vitest";
import { composeOutgoing, sanitizeForModel } from "../../src/core/prompt-guard";
import { buildParts, describeSources, type InboxContextSource, type PartsEnv } from "../../src/main/chat-context";

const FAKE = {
  otpMsg: "Ngân hàng ABC: mã xác thực giao dịch của bạn là 703518. Không chia sẻ.",
  otpEn: "Your verification code is 094417",
  card: "thẻ Visa 4111 1111 1111 1111",
  iban: "IBAN DE89 3704 0044 0532 0130 00",
  jwt: "eyJhbGciOiJIUzI1NiJ9." + "eyJzdWIiOiIxMjM0NTY3ODkwIn0." + "dBjftJeZ4CVPmB92K27uhbUJU1p1r_wW1gFWFOEjXk",
  db: "postgres://admin:S3cretPass@db.internal:5432/app",
  gh: "ghp_" + "Zz9Yy8Xx7Ww6Vv5Uu4Tt3Ss2Rr1Qq0Pp9Oo8N",
  stk: "STK 0123456789012",
  pw: "mật khẩu: hunter2-Correct",
  pem: ["-----BEGIN RSA PRIVATE KEY-----", "MIIEowIBAAKCAQEAfakefakefakefakefakefakefakefakefakefake", "-----END RSA PRIVATE KEY-----"].join("\n"),
};
const LEAKS = ["703518", "094417", "4111 1111 1111 1111", "3704 0044", "eyJzdWIiOiIx", "S3cretPass", "Zz9Yy8Xx7Ww6", "0123456789012", "hunter2", "MIIEowIBAAKC"];
const noLeak = (s: string) => { for (const l of LEAKS) expect(s, l).not.toContain(l); };

describe("đường tới CLI/mô hình: composeOutgoing + sanitizeForModel", () => {
  const all = Object.values(FAKE).join("\n");
  it("sanitizeForModel che mọi loại", () => { noLeak(sanitizeForModel(all).text); });
  it("câu hỏi, tin cũ, hộp thư (đã chọn), tệp đính kèm đều qua bộ lọc; bản xem trước 'Sẽ gửi' cũng sạch", () => {
    const c = composeOutgoing({
      question: `giúp tôi xem ${FAKE.otpMsg} ${FAKE.card}`,
      past: [{ role: "user", content: FAKE.otpEn }, { role: "assistant", content: FAKE.jwt }],
      inbox: { optIn: true, items: [{ id: "i1", text: `${FAKE.db} ${FAKE.gh} ${FAKE.stk}`, selected: true }] },
      attachments: [{ id: "a1", text: `${FAKE.pem}\n${FAKE.pw}\n${FAKE.iban}` }],
    });
    noLeak(c.messages.map((m) => m.content).join("\n"));
    noLeak(c.items.map((i) => i.sample ?? "").join("\n"));
  });
  it("hộp thư tắt (optIn=false) hoặc không chọn → nội dung KHÔNG vào lời nhắc", () => {
    const off = composeOutgoing({ question: "hi", inbox: { optIn: false, items: [{ id: "i1", text: "NỘI-DUNG-RIÊNG-TƯ", selected: true }] } });
    expect(off.messages.map((m) => m.content).join("\n")).not.toContain("NỘI-DUNG-RIÊNG-TƯ");
    const notSel = composeOutgoing({ question: "hi", inbox: { optIn: true, items: [{ id: "i1", text: "NỘI-DUNG-RIÊNG-TƯ", selected: false }] } });
    expect(notSel.messages.map((m) => m.content).join("\n")).not.toContain("NỘI-DUNG-RIÊNG-TƯ");
  });
});

describe("đường ngữ cảnh trợ lý: tin nhạy cảm (có mã OTP) không bao giờ được đọc", () => {
  const read: string[][] = [];
  const src: InboxContextSource = {
    list: () => [{ id: "otp1", label: "Vietcombank: Tin mới", sensitive: true }, { id: "n1", label: "Zalo: chào", sensitive: false }],
    read: (ids) => { read.push([...ids]); return ids.map((id) => ({ id, text: id === "otp1" ? FAKE.otpMsg : "chào bạn" })); },
  };
  const env = {
    agentsEnabled: false, agents: () => "", calendarEnabled: false, calendar: () => "", calendarHint: /$^/, inboxOptIn: true, inbox: src,
  } as unknown as PartsEnv;
  it("dù người dùng chọn cả hai, chỉ tin thường được đọc; tin OTP trả text rỗng", () => {
    const parts = buildParts(env, { question: "tóm tắt", choice: { inbox: ["otp1", "n1"] } });
    expect(read.flat()).toEqual(["n1"]);
    const items = parts.inbox!.items;
    expect(items.find((i) => i.id === "otp1")!.text).toBe("");
    const out = composeOutgoing(parts).messages.map((m) => m.content).join("\n");
    expect(out).not.toContain("703518");
    expect(describeSources(env, { question: "x", choice: { inbox: ["otp1"] } }).find((s) => s.id === "inbox")!.items!.find((i) => i.id === "otp1")).toMatchObject({ selected: false, sensitive: true });
  });
});
