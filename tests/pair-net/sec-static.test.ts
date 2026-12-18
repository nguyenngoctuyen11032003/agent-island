/**
 * Prompt 14.3 (M10 sec-pair): các bất biến KHÓA BẰNG QUÉT MÃ, để không ai vô tình lùi lại:
 * không HTTP trần, không nghe 0.0.0.0, nguồn ngẫu nhiên là CSPRNG, PhoneLink cũ không được nối, `allowDanger` mặc định TẮT.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_PAIRING_SETTINGS } from "../../src/core/m7-types";
import { DEFAULT_AGENTS_SETTINGS } from "../../src/core/agent-types";
import pairing from "../../src/main/settings-fragments/pairing";
import agents from "../../src/main/settings-fragments/agents";

const ROOT = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const walk = (dir: string, out: string[] = []): string[] => {
  for (const n of readdirSync(join(ROOT, dir))) {
    const rel = join(dir, n);
    if (statSync(join(ROOT, rel)).isDirectory()) walk(rel, out);
    else if (/\.(ts|tsx)$/.test(n)) out.push(rel.replace(/\\/g, "/"));
  }
  return out;
};
/** Bỏ chú thích để các dòng giải thích ("không dùng 0.0.0.0") không làm test báo nhầm. */
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

const PHONE_FILES = walk("src/main/phone");

describe("không HTTP trần, không nghe mọi giao diện", () => {
  it("không tệp nào trong src/main/phone/** tạo máy chủ node:http; chỉ node:https (và chỉ nhập KIỂU từ node:http)", () => {
    for (const f of PHONE_FILES) {
      const s = code(read(f));
      expect(s, f).not.toMatch(/import\s*\{[^}]*\bcreateServer\b[^}]*\}\s*from\s*"node:http"/);
      expect(s, f).not.toMatch(/\bhttp\.createServer\b/);
      for (const imp of s.match(/^\s*import[^;]*from\s*"node:http";?/gm) ?? []) expect(imp, f).toMatch(/^\s*import type\b/);
    }
    expect(code(read("src/main/phone/server.ts"))).toMatch(/createServer as createHttpsServer\b.*from "node:https"/);
  });

  it("không có chuỗi 0.0.0.0 / '::' làm địa chỉ nghe ở đâu trong src/main/phone/** (và listen luôn truyền host)", () => {
    for (const f of PHONE_FILES) {
      const s = code(read(f));
      // net.ts định nghĩa HẰNG để TỪ CHỐI địa chỉ đại diện; ngoài nó không tệp nào được nhắc tới.
      if (f.endsWith("/net.ts")) continue;
      expect(s, f).not.toMatch(/["'`]0\.0\.0\.0["'`]/);
      expect(s, f).not.toMatch(/host:\s*["'`]::["'`]/);
    }
    const srv = code(read("src/main/phone/server.ts"));
    const listens = srv.match(/\.listen\(\{[^}]*\}/g) ?? [];
    expect(listens.length).toBe(1);
    expect(listens[0]).toMatch(/host:\s*address\b/);
  });

  it("PhoneLink cũ (HTTP trần) đã bị xóa: tệp không còn và không mã sản phẩm nào dựng/nhập nó", () => {
    expect(existsSync("src/main/phone.ts")).toBe(false);
    for (const f of walk("src")) {
      const raw = read(f);
      if (!raw.includes("PhoneLink")) continue; // nhanh: chỉ tệp có nhắc tới mới cần bỏ chú thích và so khớp
      expect(code(raw), f).not.toMatch(/\bPhoneLink\b/);
    }
  }, 60_000); // quét cả cây src: chậm khi máy đang chạy nhiều tiến trình

  it("máy chủ phone/server.ts từ chối khởi động khi không có TLS (không HTTP trần dự phòng)", () => {
    const s = code(read("src/main/phone/server.ts"));
    expect(s).toMatch(/if \(!opts\.tls\) throw new PhoneServerError\("no-tls"\)/);
    expect(s).toMatch(/minVersion:\s*"TLSv1\.2"/);
  });
});

describe("nguồn ngẫu nhiên", () => {
  it("không dùng Math.random cho bí mật: lõi và các tệp phone/** (ngoại lệ DUY NHẤT: chọn số cổng trong controller)", () => {
    expect(code(read("src/core/pairing.ts"))).not.toMatch(/Math\.random/);
    for (const f of PHONE_FILES) {
      const hits = (code(read(f)).match(/Math\.random/g) ?? []).length;
      if (f.endsWith("/controller.ts")) expect(hits, f).toBe(1); // randomPort(): số cổng, không phải bí mật
      else expect(hits, f).toBe(0);
    }
    expect(code(read("src/main/phone/controller.ts"))).toMatch(/const randomPort = \(\) => 49152 \+ Math\.floor\(Math\.random\(\)/);
  });

  it("production tiêm crypto.randomBytes vào lõi; mã/bí mật/nonce/serial TLS đều từ nguồn đó hoặc node:crypto", () => {
    expect(code(read("src/main/phone/store.ts"))).toMatch(/systemRandomBytes = \(n: number\): Uint8Array => randomBytes\(n\)/);
    expect(code(read("src/main/features/pair.ts"))).toMatch(/randomBytes: systemRandomBytes/);
    expect(code(read("src/main/phone/tls.ts"))).toMatch(/randomBytes\(16\)/);
    expect(code(read("src/main/phone/server.ts"))).toMatch(/randomBytes\(16\)\.toString\("base64"\)/); // nonce CSP
  });
});

describe("phone.allowDanger mặc định TẮT (khóa bằng test)", () => {
  it("hằng số mặc định, mảnh cài đặt và cài đặt cũ đều là false", () => {
    expect(DEFAULT_PAIRING_SETTINGS.allowDanger).toBe(false);
    expect(DEFAULT_PAIRING_SETTINGS.enabled).toBe(false);
    expect(DEFAULT_PAIRING_SETTINGS.iface).toBe("");
    expect(pairing.defaults.allowDanger).toBe(false);
    expect(pairing.defaults.enabled).toBe(false);
    // Công tắc cũ `agents.phone.allowDanger` (của PhoneLink) đã xóa: không còn trong mặc định, và cài đặt cũ còn khóa đó bị bỏ, không bật được gì.
    expect("phone" in DEFAULT_AGENTS_SETTINGS).toBe(false);
    expect("phone" in agents.validate({ phone: { allowDanger: true } }, agents.defaults)).toBe(false);
  });
  it("dữ liệu rác/thiếu/không phải boolean thật không bao giờ bật được allowDanger hay enabled", () => {
    const v = (raw: unknown) => pairing.validate(raw, pairing.defaults);
    for (const raw of [undefined, null, {}, [], "true", 1, { allowDanger: "true" }, { allowDanger: 1 }, { allowDanger: "yes" }, { allowDanger: null }, { enabled: "true" }, { enabled: 1 }]) {
      const out = v(raw);
      expect(out.allowDanger, JSON.stringify(raw)).toBe(false);
      expect(out.enabled, JSON.stringify(raw)).toBe(false);
    }
    expect(v({ allowDanger: true }).allowDanger).toBe(true); // chỉ boolean true thật mới bật
  });
  it("giao diện máy chủ đọc cài đặt MỖI yêu cầu (bật/tắt có hiệu lực ngay) và chỉ chấp nhận 'cho phép' lệnh nguy hiểm ở chế độ hold", () => {
    const s = code(read("src/main/phone/server.ts"));
    expect(s).toMatch(/const st = getSettings\(\);/);
    expect(s).toMatch(/if \(decision === "allow" && perm\.danger && mode !== "hold"\) return fail\(res, 403, "danger-disabled"\)/);
    expect(s).toMatch(/if \(b\.hold !== true \|\| at === undefined\) return fail\(res, 403, "hold-required"\)/);
  });
});

describe("không ghi bí mật vào log hệ thống", () => {
  it("src/main/phone/** và lõi ghép đôi không có console.* nào", () => {
    for (const f of [...PHONE_FILES, "src/core/pairing.ts"]) expect(code(read(f)), f).not.toMatch(/\bconsole\.(log|info|warn|error|debug)\b/);
  });
  it("nhật ký chỉ ghi siêu dữ liệu: dòng 'decide' không chèn lệnh/đích của yêu cầu", () => {
    const s = code(read("src/main/phone/server.ts"));
    const decideLog = s.split("\n").find((l) => l.includes('kind: "decide"'))!;
    expect(decideLog).toBeTruthy();
    expect(decideLog).not.toMatch(/perm\.(detail|target|diff|command)/);
  });
});
