// Mọi "bí mật" trong tệp này được SINH LÚC CHẠY từ hạt giống (ghép chuỗi từ mảnh), không gõ nguyên chuỗi giống khóa thật vào mã
// nguồn: vừa để chính cổng quét bí mật không thấy gì trong tệp này, vừa theo luật cứng của M11.
import { afterAll, describe, expect, it } from "vitest";
import { forAll, g, makeRng, envSeed, type Rng } from "../_pbt";
import {
  ALLOWLIST_FILE, RULES, applyAllowlist, entropy, fingerprint, formatFinding, globToRegExp, inlineAllow, isBinary, main, obviousFake, parseAllowlist,
  scanFiles, scanText,
} from "../../../scripts/secret-scan.mjs";
import { SEED, captureConsole, cleanTmp, commitAll, git, tmpRepo, tmpTree } from "./helpers";

afterAll(cleanTmp);
const seed = envSeed() ?? SEED;

const UP = "ABCDEFGHIJKLMNOPQRSTUVWXYZ", LO = "abcdefghijklmnopqrstuvwxyz", DG = "0123456789";
const ALNUM = UP + LO + DG;
/** Chuỗi ngẫu nhiên từ bảng ký tự; ép có cả chữ lẫn số (khóa thật luôn vậy) và không rơi vào mẫu "giả hiển nhiên". */
function rnd(r: Rng, n: number, alphabet = ALNUM): string {
  const needLetter = /[A-Za-z]/.test(alphabet), needDigit = /\d/.test(alphabet);
  // Ngưỡng entropy theo kích thước bảng ký tự (bảng 10 chữ số tối đa ~3,3 bit): đủ "ngẫu nhiên" mà luôn đạt được.
  const minH = Math.min(3.6, Math.log2(new Set(alphabet).size) * 0.8, Math.log2(n) * 0.85);
  for (let tries = 0; tries < 1000; tries++) {
    let s = "";
    for (let i = 0; i < n; i++) s += alphabet[r.int(0, alphabet.length - 1)];
    if ((!needLetter || /[A-Za-z]/.test(s)) && (!needDigit || /\d/.test(s)) && !obviousFake(s) && entropy(s) >= minH) return s;
  }
  throw new Error("không sinh được chuỗi ngẫu nhiên hợp lệ (kiểm bảng ký tự)");
}
const b64u = (s: string) => Buffer.from(s).toString("base64url");

/** Mỗi luật → hàm sinh một giá trị GIẢ đúng định dạng nhà cung cấp. */
const FAKE: Record<string, (r: Rng) => string> = {
  "aws-access-key-id": (r) => ["AK", "AS"].map((p) => `${p}IA`)[r.int(0, 1)]!.replace("ASIA", "ASIA") + rnd(r, 16, UP + DG),
  "aws-secret-key": (r) => `aws_secret_access_key = ${rnd(r, 40, ALNUM + "/+")}`,
  "github-token": (r) => `gh${r.pick(["p", "o", "u", "s", "r"])}_${rnd(r, 36)}`,
  "github-fine-grained": (r) => `github_pat_${rnd(r, 60, ALNUM + "_")}`,
  "gitlab-token": (r) => `glpat-${rnd(r, 22, ALNUM + "_-")}`,
  "slack-token": (r) => `xox${r.pick(["b", "p", "a"])}-${rnd(r, 12, DG)}-${rnd(r, 24)}`,
  "slack-webhook": (r) => `https://hooks.slack.com/services/T${rnd(r, 9, UP + DG)}/B${rnd(r, 9, UP + DG)}/${rnd(r, 24)}`,
  "anthropic-key": (r) => `sk-ant-api03-${rnd(r, 80, ALNUM + "_-")}`,
  "openai-key": (r) => `sk-${r.pick(["", "proj-", "svcacct-"])}${rnd(r, 48)}`,
  "google-api-key": (r) => `AIza${rnd(r, 35, ALNUM + "_-")}`,
  "google-oauth-secret": (r) => `GOCSPX-${rnd(r, 28, ALNUM + "_-")}`,
  "stripe-key": (r) => `${r.pick(["sk", "rk"])}_${r.pick(["live", "test"])}_${rnd(r, 26)}`,
  "npm-token": (r) => `npm_${rnd(r, 36)}`,
  "huggingface-token": (r) => `hf_${rnd(r, 36)}`,
  "sendgrid-key": (r) => `SG.${rnd(r, 22, ALNUM + "_-")}.${rnd(r, 43, ALNUM + "_-")}`,
  "telegram-bot-token": (r) => `${rnd(r, 9, DG).replace(/[A-Za-z]/g, "7")}:AA${rnd(r, 33, ALNUM + "_-")}`,
  "digitalocean-token": (r) => `dop_v1_${rnd(r, 64, "abcdef" + DG)}`,
  "azure-storage-key": (r) => `AccountKey=${rnd(r, 86, ALNUM + "+/")}==`,
  jwt: (r) => `${b64u(`{"alg":"HS256","typ":"JWT"}`)}.${b64u(`{"sub":"${rnd(r, 10)}","iat":${r.int(1e9, 2e9)}}`)}.${rnd(r, 43, ALNUM + "_-")}`,
  "basic-auth-url": (r) => `postgres://${r.pick(["admin", "svc", "deploy"])}:${rnd(r, 16)}@db.${r.pick(["internal", "local"])}:5432/app`,
  "authorization-header": (r) => `Authorization: Bearer ${rnd(r, 40, ALNUM + "._-")}`,
  "generic-secret-assignment": (r) => `${r.pick(["api_key", "client_secret", "access_token", "db_password"])} = "${rnd(r, 32, ALNUM + "/+")}"`,
  "pem-private-key": (r) => ["-----BEGIN ", "PRIVATE KEY-----\n", rnd(r, 64, ALNUM + "+/"), "\n", rnd(r, 64, ALNUM + "+/"), "\n-----END PRIVATE KEY-----"].join(""),
};
// "aws-access-key-id" ở trên ghép hơi vòng để mã nguồn không chứa tiền tố nguyên văn: chuẩn hóa lại cho rõ.
FAKE["aws-access-key-id"] = (r) => `${r.pick(["AK", "AS"])}IA${rnd(r, 16, UP + DG)}`;

const filterRules = (id: string) => RULES.find((x: { id: string }) => x.id === id);

describe("secret-scan: mỗi luật bắt được giá trị giả sinh lúc chạy", () => {
  for (const id of Object.keys(FAKE)) {
    it(`${id}`, () => {
      expect(filterRules(id), `luật ${id} phải tồn tại`).toBeTruthy();
      const r = makeRng(seed);
      for (let k = 0; k < 20; k++) {
        const v = FAKE[id]!(r);
        const text = `# tiêu đề\nconst x = 1;\n${v}\nkhác\n`;
        const f = scanText("a/b.txt", text).filter((x: { rule: string }) => x.rule === id);
        expect(f.length, `luật ${id} phải khớp (lần ${k})`).toBeGreaterThan(0);
        expect(f[0].line).toBe(id === "pem-private-key" ? 3 : 3);
      }
    });
  }
  it("mọi luật trong RULES đều có ca kiểm ở trên (không luật nào bị bỏ sót)", () => {
    expect(RULES.map((x: { id: string }) => x.id).sort()).toEqual(Object.keys(FAKE).sort());
  });
});

describe("secret-scan: không báo nhầm", () => {
  const none = (text: string) => expect(scanText("x.ts", text)).toEqual([]);
  it("tiêu đề PEM trơ trọi (tài liệu/regex/chuỗi dùng để kiểm) không phải khóa", () => {
    none("-----BEGIN " + "PRIVATE KEY-----");
    none("const RE = /-----BEGIN [A-Z ]*" + "PRIVATE KEY-----/;");
    none("Khóa dạng -----BEGIN " + "RSA PRIVATE KEY----- được che bởi redact.");
  });
  it("mẫu giả hiển nhiên (EXAMPLE, abcdefg…, 123456789, ký tự lặp) được bỏ qua", () => {
    none("key = AKIA" + "IOSFODNN7EXAMPLE");
    none("ghp" + "_abcdefghijklmnopqrstuvwxyz0123456789");
    none("sk-" + "a".repeat(40));
  });
  it("chữ thường gặp có gạch nối không bị coi là khóa sk-", () => {
    none("const task = 'sk-learn-is-a-python-machine-learning-library-name'; // không có chữ số");
    none("risk-assessment-framework-document-version-two-point-zero");
  });
  it("gán chung chung: giữ chỗ/biến môi trường/giá trị ngắn/entropy thấp thì bỏ qua", () => {
    none(`api_key = "your_api_key_goes_here_please_replace"`);
    none(`const token = process.env.SERVICE_TOKEN_FROM_ENVIRONMENT;`);
    none(`password = "short"`);
    none(`secret = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"`);
    none(`token: "${"ab".repeat(16)}"`);
  });
  it("URL có tên người dùng nhưng không có mật khẩu hoặc là giữ chỗ", () => {
    none("git clone https://github.com/org/repo.git");
    none("postgres://user:password@localhost/db");
    none("https://user:${PASSWORD}@host.example/x");
    none("ssh://git@host.example/x");
  });
  it("Authorization với giá trị giữ chỗ", () => {
    none("Authorization: Bearer <token>");
    none("Authorization: Bearer ${TOKEN}");
    none(`headers: { Authorization: "Bearer " + token }`);
  });
  it("văn bản thường, tiếng Việt, JSON, hash sha512 của package-lock không bị báo", () => {
    none("Đây là một câu tiếng Việt bình thường, có số 12345 và dấu chấm.");
    none(`{"integrity": "sha512-${"Zm9v".repeat(20)}=="}`);
    none("0123456789abcdef0123456789abcdef01234567");
  });
});

describe("secret-scan: ghi chú cho phép tại dòng", () => {
  const r = makeRng(seed);
  it("`secret-scan:allow <lý do>` ở cùng dòng hoặc dòng trên → được cho phép; thiếu lý do thì không", () => {
    const v = FAKE["github-token"]!(r);
    const ok1 = scanText("a.ts", `${v} // secret-scan:allow giá trị giả của ca kiểm`);
    expect(ok1[0].allowedInline).toMatch(/giá trị giả/);
    const ok2 = scanText("a.ts", `// secret-scan:allow giá trị giả của ca kiểm\n${v}`);
    expect(ok2[0].allowedInline).toBeTruthy();
    expect(scanText("a.ts", `${v} // secret-scan:allow ngắn`)[0].allowedInline).toBeUndefined();
    expect(scanText("a.ts", `${v} // secret-scan:allow`)[0].allowedInline).toBeUndefined();
    expect(scanText("a.ts", `${v}`)[0].allowedInline).toBeUndefined();
  });
  it("chỉ nhận khi nằm ngay sau dấu mở chú thích (không nhận khi nhắc tên trong văn bản)", () => {
    expect(inlineAllow("// secret-scan:allow đây là lý do đủ dài")).toBeTruthy();
    expect(inlineAllow("# secret-scan:allow đây là lý do đủ dài")).toBeTruthy();
    expect(inlineAllow("<!-- secret-scan:allow đây là lý do đủ dài -->")).toBeTruthy();
    expect(inlineAllow("xem `secret-scan:allow đây là lý do đủ dài` trong tài liệu")).toBeNull();
  });
  it("ghi chú ở dòng trên không lan sang dòng thứ hai", () => {
    const v = FAKE["github-token"]!(r);
    const f = scanText("a.ts", `// secret-scan:allow giá trị giả của ca kiểm\nx\n${v}`);
    expect(f[0].allowedInline).toBeUndefined();
  });
});

describe("secret-scan: danh sách cho phép", () => {
  const good = { path: "tests/**/*.ts", rule: "jwt", reason: "chuỗi giả sinh bởi ca kiểm tra này" };
  it("parseAllowlist đòi path, reason ≥ 10 ký tự, và rule hoặc fingerprint; luật phải tồn tại", () => {
    expect(() => parseAllowlist({ allow: [good] })).not.toThrow();
    expect(() => parseAllowlist({})).toThrow(/allow/);
    expect(() => parseAllowlist({ allow: [{ ...good, reason: "ngắn" }] })).toThrow(/reason/);
    expect(() => parseAllowlist({ allow: [{ ...good, reason: undefined }] })).toThrow(/reason/);
    expect(() => parseAllowlist({ allow: [{ ...good, path: "" }] })).toThrow(/path/);
    expect(() => parseAllowlist({ allow: [{ path: "a", reason: "lý do đủ dài nhé" }] })).toThrow(/rule.*fingerprint/);
    expect(() => parseAllowlist({ allow: [{ ...good, rule: "khong-co" }] })).toThrow(/không tồn tại/);
    expect(() => parseAllowlist({ allow: [{ path: "a", fingerprint: "abcd1234", reason: "lý do đủ dài nhé" }] })).not.toThrow();
  });
  it("globToRegExp: ** qua thư mục, * trong một cấp, ? một ký tự, dấu chấm là chữ", () => {
    expect(globToRegExp("tests/**/*.ts").test("tests/a/b/c.ts")).toBe(true);
    expect(globToRegExp("tests/**/*.ts").test("tests/c.ts")).toBe(true);
    expect(globToRegExp("tests/*.ts").test("tests/a/c.ts")).toBe(false);
    expect(globToRegExp("a?.json").test("ab.json")).toBe(true);
    expect(globToRegExp("a.json").test("aXjson")).toBe(false);
  });
  it("applyAllowlist: khớp path+rule(+fingerprint) mới được cho phép; mục không dùng được báo", () => {
    const r = makeRng(seed);
    const v = FAKE.jwt!(r);
    const f = scanText("tests/zz/a.ts", `x\n${v}`);
    expect(f).toHaveLength(1);
    const allow = parseAllowlist({ allow: [good, { path: "docs/**", rule: "jwt", reason: "không dùng đến mục này" }] });
    const res = applyAllowlist(f, allow);
    expect(res.blocked).toEqual([]);
    expect(res.allowed[0].by).toBe("allowlist");
    expect(res.unused.map((a: { path: string }) => a.path)).toEqual(["docs/**"]);
    // sai đường dẫn / sai luật / sai dấu vân → vẫn chặn
    expect(applyAllowlist(scanText("src/a.ts", v), parseAllowlist({ allow: [good] })).blocked).toHaveLength(1);
    expect(applyAllowlist(f, parseAllowlist({ allow: [{ ...good, rule: "github-token" }] })).blocked).toHaveLength(1);
    expect(applyAllowlist(f, parseAllowlist({ allow: [{ path: "tests/**", fingerprint: "00000000", reason: "dấu vân không khớp" }] })).blocked).toHaveLength(1);
    expect(applyAllowlist(f, parseAllowlist({ allow: [{ path: "tests/**", fingerprint: f[0].fp, reason: "đúng dấu vân giá trị giả này" }] })).blocked).toEqual([]);
  });
  it("tệp allowlist thật của repo hợp lệ", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const json = JSON.parse(readFileSync(join(__dirname, "..", "..", "..", ALLOWLIST_FILE), "utf8"));
    const parsed = parseAllowlist(json);
    expect(parsed.length).toBeGreaterThan(0);
    for (const a of parsed) expect(a.reason.length).toBeGreaterThanOrEqual(10);
  });
});

describe("secret-scan: KHÔNG bao giờ để lộ giá trị", () => {
  it("thuộc tính: với mọi luật/dòng ngẫu nhiên, báo cáo (JSON + formatFinding) không chứa giá trị hay 8 ký tự liên tiếp của nó", async () => {
    const ids = Object.keys(FAKE);
    await forAll(g.record({ rule: g.int(0, ids.length - 1), pre: g.int(0, 5), post: g.int(0, 5), s: g.int(1, 1e6) }), ({ rule, pre, post, s }) => {
      const r = makeRng(s);
      const v = FAKE[ids[rule]!]!(r);
      const text = [...Array.from({ length: pre }, () => "dòng thường"), v, ...Array.from({ length: post }, () => "dòng thường")].join("\n");
      const findings = scanText("tests/x.txt", text);
      const blob = JSON.stringify(findings) + findings.map(formatFinding).join("\n");
      if (findings.length === 0) return false;
      // vài ký tự đầu tiên có thể trùng tiền tố công khai (ghp_, sk-…): kiểm các đoạn 8 ký tự từ phần thân
      for (let i = 12; i + 8 <= v.length; i += 8) if (blob.includes(v.slice(i, i + 8))) return false;
      return true;
    }, { runs: 400, seed, name: "không lộ giá trị" });
  });

  it("chạy main trên kho git tạm có khóa giả: thoát 1, in tệp:dòng + luật, KHÔNG in giá trị (cả --json), và allowlist đưa về 0", () => {
    const r = makeRng(seed);
    const secret = FAKE["github-token"]!(r), jwt = FAKE.jwt!(r), pem = FAKE["pem-private-key"]!(r);
    const root = tmpRepo({ "src/ok.ts": "export const a = 1;\n", "cfg/leak.txt": `x\n${secret}\n`, "cfg/jwt.txt": `${jwt}\n`, "cfg/key.pem": `${pem}\n` });
    const env = { GITHUB_ACTIONS: "true" };
    const run = captureConsole(() => main([], { root, env }));
    expect(run.result).toBe(1);
    expect(run.out).toContain("cfg/leak.txt:2");
    expect(run.out).toContain("[github-token]");
    expect(run.out).toContain("cfg/jwt.txt:1");
    expect(run.out).toContain("cfg/key.pem:1");
    expect(run.out).toContain("::error file=cfg/leak.txt,line=2::");
    for (const v of [secret, jwt, pem]) for (let i = 0; i + 8 <= v.length; i += 8) expect(run.out.includes(v.slice(i, i + 8)), `lộ đoạn ${i}`).toBe(false);
    const js = captureConsole(() => main(["--json"], { root, env: {} }));
    expect(js.result).toBe(1);
    const j = JSON.parse(js.out);
    expect(j.blocked.map((f: { path: string }) => f.path).sort()).toEqual(["cfg/jwt.txt", "cfg/key.pem", "cfg/leak.txt"]);
    for (const v of [secret, jwt]) expect(js.out.includes(v)).toBe(false);
    // allowlist theo dấu vân: đưa về 0
    const fps = j.blocked.map((f: { path: string; rule: string; fp: string }) => ({ path: f.path, rule: f.rule, fingerprint: f.fp, reason: "giá trị giả do ca kiểm tra sinh" }));
    commitAll(root, { [ALLOWLIST_FILE]: JSON.stringify({ allow: fps }) }, "allowlist");
    const ok = captureConsole(() => main([], { root, env: {} }));
    expect(ok.result).toBe(0);
    expect(ok.out).toMatch(/Không có phát hiện chưa được cho phép/);
  });

  it("--diff chỉ quét tệp thêm/sửa trong nhánh; tệp cũ có khóa không bị tính", () => {
    const r = makeRng(seed);
    const old = FAKE["slack-token"]!(r), added = FAKE["npm-token"]!(r);
    const root = tmpRepo({ "old.txt": `${old}\n`, "x.txt": "x\n" });
    commitAll(root, { "new.txt": `${added}\n` }, "thêm");
    const d = captureConsole(() => main(["--diff", "HEAD~1", "--json"], { root, env: {} }));
    expect(d.result).toBe(1);
    expect(JSON.parse(d.out).blocked.map((f: { path: string }) => f.path)).toEqual(["new.txt"]);
    expect(captureConsole(() => main(["--diff", "khong-co-nhanh-nay"], { root, env: {} })).result).toBe(2);
    expect(captureConsole(() => main(["--diff"], { root, env: {} })).result).toBe(2);
  });

  it("allowlist hỏng → thoát 2 (lỗi cấu hình, không im lặng bỏ qua)", () => {
    const root = tmpRepo({ [ALLOWLIST_FILE]: JSON.stringify({ allow: [{ path: "a", rule: "jwt", reason: "ngắn" }] }), "a.txt": "x\n" });
    const res = captureConsole(() => main([], { root, env: {} }));
    expect(res.result).toBe(2);
    expect(res.out).toMatch(/reason/);
  });
});

describe("secret-scan: tệp và tên tệp", () => {
  it("tệp nhị phân, quá lớn bị bỏ qua và được đếm; tên tệp nhạy cảm được theo dõi bị báo", () => {
    const r = makeRng(seed);
    const secret = FAKE["github-token"]!(r);
    const root = tmpTree({ "bin.dat": `\0\0${secret}`, "a/.env": "A=1\n", "a/.env.example": "A=\n", "k/server.key": "không phải PEM\n", "ok.txt": "x\n" });
    const { findings, skipped } = scanFiles(root, ["bin.dat", "a/.env", "a/.env.example", "k/server.key", "ok.txt", "mat-tich.txt"]);
    expect(skipped).toMatchObject({ binary: 1, large: 0, missing: 1 });
    expect(findings.map((f: { path: string; rule: string }) => `${f.path}|${f.rule}`).sort()).toEqual(["a/.env|sensitive-file-env", "k/server.key|sensitive-file-key"]);
    expect(isBinary(Buffer.from([65, 0, 66]))).toBe(true);
    expect(isBinary(Buffer.from("văn bản"))).toBe(false);
  });
  it("CRLF và dòng rất dài không làm hỏng số dòng/hiệu năng", () => {
    const r = makeRng(seed);
    const v = FAKE["aws-access-key-id"]!(r);
    const long = "x".repeat(300_000);
    const t0 = Date.now();
    const f = scanText("a.txt", `a\r\nb\r\n${v}\r\n${long}\r\n`);
    expect(f.map((x: { line: number }) => x.line)).toEqual([3]);
    expect(Date.now() - t0).toBeLessThan(5000); // biên rộng; thực tế vài chục ms
  });
  it("fingerprint ổn định và không đảo ngược được trực quan (8 hex)", () => {
    expect(fingerprint("giá trị")).toBe(fingerprint("giá trị"));
    expect(fingerprint("a")).not.toBe(fingerprint("b"));
    expect(fingerprint("giá trị")).toMatch(/^[0-9a-f]{8}$/);
  });
});

describe("secret-scan: kho git thật của dự án (chỉ kiểm cấu trúc, không kết luận sạch ở đây)", () => {
  it("git có sẵn trong môi trường test (các ca trên dùng kho tạm)", () => {
    expect(git(process.cwd(), "--version")).toMatch(/git version/);
  });
});
