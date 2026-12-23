import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readScheduleFile, readSecretsFile, writeScheduleFile, writeSecretsFile } from "../../../src/main/modules/small-stores";
import { createRuleStore } from "../../../src/main/permrules/rule-store";
import { recentRecoveries, resetRecoveries } from "../../../src/main/safe-fs";
import { clock, rule } from "../../perm-rules/helpers";

const dirs: string[] = [];
const tmp = () => { const d = mkdtempSync(join(tmpdir(), "ai-qa-integ-")); dirs.push(d); return d; };
beforeEach(() => resetRecoveries());
afterEach(() => { resetRecoveries(); while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });

/** Khóa giả sinh lúc chạy (không gõ chuỗi giống khóa thật vào mã nguồn). */
const fakeCipher = () => Buffer.from(`enc-${Math.random().toString(36).slice(2)}-${Date.now()}`).toString("base64");

describe("khóa API của trợ lý (secrets.json) qua writeJsonAtomic/readJsonSafe", () => {
  it("định dạng không đổi ({\"key\":…} gọn một dòng; xóa = {}), đọc lại đúng, không để file tạm", () => {
    const f = join(tmp(), "secrets.json");
    const c = fakeCipher();
    writeSecretsFile(f, c);
    expect(readFileSync(f, "utf8")).toBe(JSON.stringify({ key: c }));
    expect(readSecretsFile(f)).toEqual({ key: c });
    writeSecretsFile(f, null);
    expect(readFileSync(f, "utf8")).toBe("{}");
    expect(readSecretsFile(f)).toEqual({});
    expect(readdirSync(join(f, "..")).sort()).toEqual(["secrets.json"]);
  });

  it("KHÔNG để lại .bak: xóa khóa rồi thì bản cũ không nằm lại trên đĩa", () => {
    const f = join(tmp(), "secrets.json");
    writeSecretsFile(f, fakeCipher());
    writeSecretsFile(f, fakeCipher());
    writeSecretsFile(f, null);
    expect(existsSync(`${f}.bak`)).toBe(false);
    expect(readdirSync(join(f, "..")).filter((n) => n !== "secrets.json")).toEqual([]);
  });

  it("file thiếu → {}; file cụt/rác → {} (không ném), bản hỏng được cách ly và có sự cố 'lost' cho trang Sức khỏe", () => {
    const d = tmp();
    const f = join(d, "secrets.json");
    expect(readSecretsFile(f)).toEqual({});
    expect(recentRecoveries()).toEqual([]);
    writeFileSync(f, '{"key":"abc');
    expect(readSecretsFile(f)).toEqual({});
    const ev = recentRecoveries();
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ label: "assistant-secrets", kind: "lost" });
    expect(readdirSync(d).some((n) => n.startsWith("secrets.json.corrupt"))).toBe(true);
    writeFileSync(f, JSON.stringify({ key: 42 })); // sai hình dạng
    expect(readSecretsFile(f)).toEqual({});
    writeFileSync(f, JSON.stringify([1, 2]));
    expect(readSecretsFile(f)).toEqual({});
  });

  it.skipIf(process.platform === "win32")("giữ mode 0600 (POSIX)", () => {
    const f = join(tmp(), "secrets.json");
    writeSecretsFile(f, fakeCipher());
    expect(statSync(f).mode & 0o777).toBe(0o600);
  });
});

describe("lịch hẹn (schedules.json)", () => {
  const item = (id: number) => ({ id, kind: "remind" as const, at: 1000 * id, text: `việc ${id}`, repeat: "none" as const, createdAt: 1 });

  it("ghi/đọc đúng, định dạng {\"items\":[…]} gọn, mục rác bị bỏ", () => {
    const f = join(tmp(), "schedules.json");
    expect(readScheduleFile(f)).toEqual([]);
    expect(writeScheduleFile(f, [item(1), item(2)])).toBe(true);
    expect(readFileSync(f, "utf8")).toBe(JSON.stringify({ items: [item(1), item(2)] }));
    expect(readScheduleFile(f)).toEqual([item(1), item(2)]);
    writeFileSync(f, JSON.stringify({ items: [item(3), "rác", null, { id: "x" }, 7] }));
    expect(readScheduleFile(f)).toEqual([item(3)]);
  });

  it("file chính bị cắt cụt → dùng bản trước (.bak) và có sự cố 'restored'; không có bản trước → rỗng + 'lost'", () => {
    const d = tmp();
    const f = join(d, "schedules.json");
    writeScheduleFile(f, [item(1)]);
    writeScheduleFile(f, [item(1), item(2)]); // .bak = bản có 1 mục
    const full = readFileSync(f, "utf8");
    writeFileSync(f, full.slice(0, Math.floor(full.length / 2)));
    expect(readScheduleFile(f)).toEqual([item(1)]);
    expect(recentRecoveries().at(-1)).toMatchObject({ label: "schedule", kind: "restored", from: "bak" });
    expect(readScheduleFile(f)).toEqual([item(1)]); // đã sửa lại file chính
    resetRecoveries();
    const g = join(d, "only.json");
    writeScheduleFile(g, [item(5)]);
    writeFileSync(g, '{"items":[{"id":5,"kin');
    expect(readScheduleFile(g)).toEqual([]);
    expect(recentRecoveries().at(-1)).toMatchObject({ label: "schedule", kind: "lost" });
  });

  it("mục sai kiểu (at không phải số, chữ không phải chuỗi) bị bỏ: không làm hẹn giờ NaN chạy liên tục hay làm module không khởi động", () => {
    const f = join(tmp(), "schedules.json");
    writeFileSync(f, JSON.stringify({ items: [item(1), { ...item(2), at: "mai" }, { ...item(3), at: null }, { ...item(4), text: 7 }, { ...item(5), text: " " }, { ...item(6), kind: "xóa ổ đĩa" }, { ...item(7), repeat: "weekly" }, { id: 8, at: 5, kind: "remind", text: "thiếu trường phụ" }] }));
    expect(readScheduleFile(f)).toEqual([item(1), { ...item(7), repeat: "none" }, { id: 8, at: 5, kind: "remind", text: "thiếu trường phụ", repeat: "none", createdAt: 0 }]);
  });

  it("lỗi ghi (đường dẫn không tạo được) trả false, không ném", () => {
    const d = tmp();
    writeFileSync(join(d, "chan"), "x"); // cha là FILE
    expect(writeScheduleFile(join(d, "chan", "s.json"), [item(1)])).toBe(false);
  });
});

describe("luật quyền: phía nạp dùng .bak (rule-store)", () => {
  const open = (dir: string) => createRuleStore({ file: join(dir, "perm-rules.json"), now: clock() });

  it("file chính bị cắt cụt → nạp lại từ .bak, cách ly bản hỏng thành .corrupt-<ms>, sửa file chính, báo sự cố", () => {
    const dir = tmp();
    const s = open(dir);
    expect(s.add(rule({ id: "a" }))).toBe(true);
    expect(s.add(rule({ id: "b" }))).toBe(true); // .bak = bản chỉ có "a"
    const file = join(dir, "perm-rules.json");
    const full = readFileSync(file, "utf8");
    writeFileSync(file, full.slice(0, full.length - 40));
    resetRecoveries();
    const again = open(dir);
    expect(again.list().map((r) => r.id)).toEqual(["a"]);
    expect(recentRecoveries().at(-1)).toMatchObject({ label: "perm-rules", kind: "restored", from: "bak" });
    expect(readdirSync(dir).some((n) => n.startsWith("perm-rules.json.corrupt-"))).toBe(true);
    expect(open(dir).list().map((r) => r.id)).toEqual(["a"]); // file chính đã được sửa
  });

  it("file chính không tồn tại: rỗng, KHÔNG hồi sinh từ .bak (người dùng đã đặt lại)", () => {
    const dir = tmp();
    const s = open(dir);
    s.add(rule({ id: "a" })); s.add(rule({ id: "b" }));
    rmSync(join(dir, "perm-rules.json"));
    expect(open(dir).list()).toEqual([]);
  });

  it("hỏng cả chính lẫn .bak: bắt đầu rỗng, báo 'lost', không ném", () => {
    const dir = tmp();
    writeFileSync(join(dir, "perm-rules.json"), "}{ không phải json");
    resetRecoveries();
    expect(open(dir).list()).toEqual([]);
    expect(recentRecoveries().at(-1)).toMatchObject({ label: "perm-rules", kind: "lost" });
  });
});
