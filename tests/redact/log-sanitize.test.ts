// Kiểm toán log (M10 sec-redact, Prompt 14.4 mục 3): dữ liệu GIẢ đi qua sanitizeForLog / RotatingLog không để lại bí mật trong tệp log.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { RotatingLog, sanitizeForLog } from "../../src/main/crash-recovery";
import { isRiskyLogLine, scanMainLogSites } from "./log-scan";

const HOME = "C:\\Users\\fakeuser";
// Toàn bộ là dữ liệu giả, dựng bằng nối chuỗi để không trùng mẫu khóa thật trong kho mã.
const FAKE = {
  openai: "sk-" + "proj-" + "A1b2C3d4E5f6G7h8I9j0K1l2M3n4",
  gh: "ghp_" + "Zz9Yy8Xx7Ww6Vv5Uu4Tt3Ss2Rr1Qq0Pp9Oo8N",
  card: "4111 1111 1111 1111",
  iban: "DE89 3704 0044 0532 0130 00",
  pw: "hunter2-Correct-Horse",
  otp: "Mã OTP của bạn là 482913",
  stk: "STK 0123456789012",
  email: "nguyen.van.a@example.com",
  phone: "0912 345 678",
  db: "postgres://admin:S3cretPass@db.internal:5432/app",
  jwt: "eyJhbGciOiJIUzI1NiJ9." + "eyJzdWIiOiIxMjM0NTY3ODkwIn0." + "dBjftJeZ4CVPmB92K27uhbUJU1p1r_wW1gFWFOEjXk",
};
const SECRETS = ["proj-A1b2C3d4E5f6", "Zz9Yy8Xx7Ww6", "4111 1111 1111 1111", "4111111111111111", "3704 0044", "hunter2", "482913", "0123456789012", "nguyen.van.a@example.com", "0912 345 678", "S3cretPass", "eyJzdWIiOiIx"];

describe("sanitizeForLog (dữ liệu giả)", () => {
  it("che mọi loại bí mật trong một dòng log lẫn lộn", () => {
    const line = [`gửi tới ${FAKE.email}`, `key=${FAKE.openai}`, FAKE.gh, `thẻ ${FAKE.card}`, `IBAN ${FAKE.iban}`, `password: ${FAKE.pw}`, FAKE.otp, FAKE.stk, `gọi ${FAKE.phone}`, FAKE.db, `Bearer ${FAKE.jwt}`].join("; ");
    const out = sanitizeForLog(line, HOME);
    for (const s of SECRETS) expect(out, s).not.toContain(s);
    expect(out).toContain("••••");
  });
  it("khóa riêng nhiều dòng bị che toàn bộ", () => {
    const pem = ["-----BEGIN OPENSSH PRIVATE KEY-----", "b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAMwAAAAtzc2gtZW", "QyNTUxOQAAACDfakefakefakefakefakefakefakefakefakefakeAAAA", "-----END OPENSSH PRIVATE KEY-----"].join("\n");
    const out = sanitizeForLog(`lỗi đọc khóa\n${pem}\nxong`, HOME);
    expect(out).not.toContain("b3BlbnNzaC1r");
    expect(out).not.toContain("QyNTUxOQAAACDf");
  });
  it("nội dung tin nhắn có mã xác thực / thẻ không lọt vào log", () => {
    for (const msg of ["Ngân hàng: mã xác thực giao dịch 703518, không chia sẻ", "Your verification code is 094417", "Thanh toán thẻ 5555 5555 5555 4444 thành công"]) {
      const out = sanitizeForLog(`nhập tin lỗi: ${msg}`, HOME);
      expect(out).not.toMatch(/703518|094417|5555 5555 5555 4444/);
    }
  });
  it("rút đường dẫn home, cắt dài SAU khi che (không để nửa khóa ở chỗ cắt)", () => {
    expect(sanitizeForLog(`mở ${HOME}\\a.txt`, HOME)).toBe("mở ~\\a.txt");
    const long = "x".repeat(3990) + " " + FAKE.openai + " " + "y".repeat(500);
    const out = sanitizeForLog(long, HOME);
    expect(out.length).toBeLessThanOrEqual(4000);
    expect(out).not.toContain("proj-A1b2");
    expect(out).not.toContain("sk-pro");
  });
  it("không ném với đầu vào lạ (null, đối tượng, chuỗi rất dài)", () => {
    expect(() => sanitizeForLog(null as unknown as string, "")).not.toThrow();
    expect(() => sanitizeForLog({ a: 1 } as unknown as string, "")).not.toThrow();
    const t0 = Date.now();
    expect(sanitizeForLog("a1".repeat(500_000), "").length).toBeLessThanOrEqual(4000);
    expect(Date.now() - t0).toBeLessThan(3000);
  });
});

describe("RotatingLog ghi tệp thật (thư mục tạm)", () => {
  let dir = "";
  afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); dir = ""; });
  it("sau khi ghi, không tệp log nào chứa bí mật giả", () => {
    dir = mkdtempSync(join(tmpdir(), "ai-redact-log-"));
    const log = new RotatingLog(dir, { maxBytes: 1_000_000, keep: 2, home: HOME, now: () => 0 });
    log.write("error", `${FAKE.otp} | ${FAKE.card} | token=${FAKE.gh}`);
    log.write("warn", `${FAKE.db} ${FAKE.email}`);
    log.write("info", `password=${FAKE.pw}\n${FAKE.stk}`);
    const all = readdirSync(dir).map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
    expect(all.length).toBeGreaterThan(0);
    for (const s of SECRETS) expect(all, s).not.toContain(s);
  });
});

describe("kiểm toán chỗ ghi log trong src/main", () => {
  it("bộ quét thật sự bắt được dòng log nguy hiểm và bỏ qua dòng an toàn", () => {
    expect(isRiskyLogLine("log(`tin lỗi: ${n.body}`)")).toBe(true);
    expect(isRiskyLogLine("console.warn('x ' + item.preview)")).toBe(true);
    expect(isRiskyLogLine("f.log(`chạy ${req.command}`)")).toBe(true);
    expect(isRiskyLogLine("d.log(`đếm lỗi: ${(e as Error).message}`)")).toBe(false);
    expect(isRiskyLogLine("const body = makeBody(x);")).toBe(false);
  });
  it("không chỗ ghi log nào nội suy nội dung tin/lệnh/văn bản người dùng (body, preview, command, prompt, content, transcript)", () => {
    const bad = scanMainLogSites();
    expect(bad, "Chỗ log có thể ghi nội dung nhạy cảm (đưa qua sanitizeForLog hoặc bỏ nội dung):\n" + bad.join("\n")).toEqual([]);
  });
});
