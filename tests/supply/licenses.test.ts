import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error script .mjs không có khai báo kiểu
import { checkLicenses, expressionAllowed, formatReport, nameFromLockPath, normalizeLicenseField, parseSpdx, validatePolicy } from "../../scripts/check-licenses.mjs";
import { ROOT, read } from "./helpers";

const SCRIPT = join(ROOT, "scripts", "check-licenses.mjs");
const policy = JSON.parse(read("scripts/license-policy.json"));

let dirs: string[] = [];
afterEach(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); dirs = []; });

type Pkg = { name: string; version?: string; license?: unknown; dev?: boolean; optional?: boolean; inLock?: boolean };
/** Dựng cây giả: package-lock.json + node_modules/<tên>/package.json. `inLock:false` = lock không ghi giấy phép, chỉ có trong node_modules. */
function fakeTree(pkgs: Pkg[]): string {
  const root = mkdtempSync(join(tmpdir(), "ai-lic-"));
  dirs.push(root);
  const packages: Record<string, Record<string, unknown>> = { "": { name: "demo", version: "1.0.0" } };
  for (const p of pkgs) {
    const path = `node_modules/${p.name}`;
    const entry: Record<string, unknown> = { version: p.version ?? "1.0.0" };
    if (p.dev) entry.dev = true;
    if (p.optional) entry.optional = true;
    if (p.license !== undefined && p.inLock !== false) entry.license = p.license;
    packages[path] = entry;
    if (p.license !== undefined && p.inLock === false) {
      mkdirSync(join(root, path), { recursive: true });
      writeFileSync(join(root, path, "package.json"), JSON.stringify({ name: p.name, version: p.version ?? "1.0.0", license: p.license }));
    }
  }
  writeFileSync(join(root, "package-lock.json"), JSON.stringify({ name: "demo", lockfileVersion: 3, packages }));
  return root;
}
const pol = (extra: object = {}) => ({ allowed: ["MIT", "ISC", "Apache-2.0", "BSD-3-Clause"], exceptions: [], ...extra });

describe("biểu thức SPDX", () => {
  it("OR: một nhánh đạt là đủ; AND: mọi nhánh phải đạt", () => {
    expect(expressionAllowed("MIT", ["MIT"])).toBe(true);
    expect(expressionAllowed("(MIT OR GPL-2.0-only)", ["MIT"])).toBe(true);
    expect(expressionAllowed("MIT AND GPL-2.0-only", ["MIT"])).toBe(false);
    expect(expressionAllowed("(MIT OR Apache-2.0) AND ISC", ["MIT", "ISC"])).toBe(true);
    expect(expressionAllowed("mit", ["MIT"])).toBe(true);
  });
  it("giấy phép lạ, UNLICENSED, 'SEE LICENSE IN', biểu thức hỏng đều KHÔNG được cho qua", () => {
    for (const e of ["UNLICENSED", "SEE LICENSE IN LICENSE.txt", "Custom-Thing", "(MIT", "MIT OR", ""]) expect(expressionAllowed(e, ["MIT"]), e).toBe(false);
  });
  it("WITH exception được tách; parse cây đúng", () => {
    expect(parseSpdx("GPL-3.0-or-later WITH Classpath-exception-2.0")).toEqual({ id: "GPL-3.0-or-later", exception: "Classpath-exception-2.0" });
    expect(parseSpdx("A OR B AND C")).toEqual({ op: "or", items: [{ id: "A" }, { op: "and", items: [{ id: "B" }, { id: "C" }] }] });
  });
  it("chuẩn hoá các kiểu khai báo cũ của npm", () => {
    expect(normalizeLicenseField({ license: "MIT" })).toBe("MIT");
    expect(normalizeLicenseField({ license: { type: "ISC", url: "x" } })).toBe("ISC");
    expect(normalizeLicenseField({ licenses: [{ type: "MIT" }, { type: "Apache-2.0" }] })).toBe("(MIT OR Apache-2.0)");
    expect(normalizeLicenseField({})).toBeNull();
    expect(nameFromLockPath("node_modules/a/node_modules/@s/b")).toBe("@s/b");
  });
});

describe("checkLicenses trên cây giả", () => {
  it("giấy phép lạ và thiếu giấy phép được GHI NHẬN thành vi phạm (không bỏ qua)", () => {
    const root = fakeTree([
      { name: "ok-pkg", license: "MIT" },
      { name: "weird", license: "Weird-1.0" },
      { name: "missing" },
      { name: "gpl2", license: "GPL-2.0-only" },
    ]);
    const r = checkLicenses({ root, policy: pol() });
    expect(r.total).toBe(4);
    expect(r.violations.map((v: { name: string }) => v.name).sort()).toEqual(["gpl2", "missing", "weird"]);
    expect(r.violations.find((v: { name: string }) => v.name === "missing").status).toBe("unknown");
    expect(r.violations.find((v: { name: string }) => v.name === "weird").status).toBe("disallowed");
    expect(formatReport(r)).toMatch(/VI PHẠM.*\(3\)[\s\S]*weird@1\.0\.0 \[Weird-1\.0\][\s\S]*missing@1\.0\.0 \[KHÔNG RÕ\]/);
  });
  it("bù giấy phép còn thiếu trong lock bằng node_modules/*/package.json", () => {
    const root = fakeTree([{ name: "only-on-disk", license: "ISC", inLock: false }]);
    const r = checkLicenses({ root, policy: pol() });
    expect(r.violations).toEqual([]);
    expect(r.packages[0].source).toBe("node_modules");
  });
  it("gói dev vi phạm chỉ là cảnh báo; gói chạy thật vi phạm là lỗi", () => {
    const root = fakeTree([{ name: "dev-weird", license: "Weird-1.0", dev: true }, { name: "prod-weird", license: "Weird-2.0" }]);
    const r = checkLicenses({ root, policy: pol() });
    expect(r.devViolations.map((v: { name: string }) => v.name)).toEqual(["dev-weird"]);
    expect(r.violations.map((v: { name: string }) => v.name)).toEqual(["prod-weird"]);
  });
  it("ngoại lệ có lý do cho qua và hiện trong báo cáo; ngoại lệ thừa bị nêu", () => {
    const root = fakeTree([{ name: "odd", version: "2.0.0", license: "Weird-1.0" }]);
    const reason = "Đã đọc giấy phép, cho phép liên kết với GPL-3.0; người duyệt: chủ dự án.";
    const r = checkLicenses({ root, policy: pol({ exceptions: [{ package: "odd", license: "Weird-1.0", reason }, { package: "ghost", reason: "không còn dùng nữa nhưng quên xóa khỏi chính sách" }] }) });
    expect(r.violations).toEqual([]);
    expect(r.exceptions[0].reason).toBe(reason);
    expect(r.unusedExceptions.map((e: { package: string }) => e.package)).toEqual(["ghost"]);
    expect(formatReport(r)).toMatch(/Ngoại lệ đã ghi \(1\)[\s\S]*odd@2\.0\.0/);
  });
  it("ngoại lệ theo phiên bản/giấy phép không áp sang phiên bản khác", () => {
    const root = fakeTree([{ name: "odd", version: "3.0.0", license: "Weird-1.0" }]);
    const r = checkLicenses({ root, policy: pol({ exceptions: [{ package: "odd", version: "2.0.0", reason: "chỉ duyệt riêng phiên bản 2.0.0 đã đọc kỹ" }] }) });
    expect(r.violations).toHaveLength(1);
  });
  it("chính sách: ngoại lệ không lý do hoặc lý do quá ngắn bị từ chối", () => {
    expect(validatePolicy(pol({ exceptions: [{ package: "x" }] }))).toHaveLength(1);
    expect(validatePolicy(pol({ exceptions: [{ package: "x", reason: "ok" }] }))).toHaveLength(1);
    expect(validatePolicy(pol({ exceptions: [{ package: "x", reason: "Đã duyệt, xem issue #1 và đọc giấy phép." }] }))).toEqual([]);
    expect(validatePolicy({ allowed: [] })).not.toEqual([]);
  });
});

describe("CLI check-licenses (tiến trình thật trên cây giả)", () => {
  const run = (root: string, policyObj: object, extra: string[] = []) => {
    const pf = join(root, "policy.json");
    writeFileSync(pf, JSON.stringify(policyObj));
    return spawnSync(process.execPath, [SCRIPT, "--root", root, "--policy", pf, ...extra], { encoding: "utf8" });
  };
  it("thoát 0 khi sạch, 1 khi có giấy phép lạ ở gói chạy thật, 2 khi thiếu lock", () => {
    expect(run(fakeTree([{ name: "a", license: "MIT" }]), pol()).status).toBe(0);
    const bad = run(fakeTree([{ name: "a", license: "Nope-1.0" }]), pol());
    expect(bad.status).toBe(1);
    expect(bad.stdout).toMatch(/KHÔNG ĐẠT/);
    const empty = mkdtempSync(join(tmpdir(), "ai-lic-"));
    dirs.push(empty);
    writeFileSync(join(empty, "p.json"), JSON.stringify(pol()));
    expect(spawnSync(process.execPath, [SCRIPT, "--root", empty, "--policy", join(empty, "p.json")], { encoding: "utf8" }).status).toBe(2);
  });
  it("gói dev lạ: đạt mặc định, KHÔNG ĐẠT với --strict-dev", () => {
    const root = fakeTree([{ name: "d", license: "Nope-1.0", dev: true }]);
    expect(run(root, pol()).status).toBe(0);
    expect(run(root, pol(), ["--strict-dev"]).status).toBe(1);
  });
  it("chính sách hỏng → thoát 2", () => {
    expect(run(fakeTree([{ name: "a", license: "MIT" }]), pol({ exceptions: [{ package: "x" }] })).status).toBe(2);
  });
  it("--json ghi báo cáo máy đọc được", () => {
    const root = fakeTree([{ name: "a", license: "MIT" }]);
    const out = join(root, "out.json");
    run(root, pol(), ["--json", out]);
    const j = JSON.parse(readFileSync(out, "utf8"));
    expect(j.total).toBe(1);
    expect(j.violations).toEqual([]);
  });
});

describe("kiểm trên repo THẬT (package-lock.json hiện tại)", () => {
  const r = checkLicenses({ root: ROOT, policy });
  it("chính sách thật hợp lệ và mọi ngoại lệ có lý do", () => {
    expect(validatePolicy(policy)).toEqual([]);
  });
  it("không có gói chạy thật nào vi phạm; giấy phép lạ (nếu có) hiện trong devViolations, không bị nuốt", () => {
    expect(r.total).toBeGreaterThan(100);
    expect(r.violations.map((v: { name: string; license: string }) => `${v.name} ${v.license}`)).toEqual([]);
    // Mọi gói phải có trạng thái; không gói nào "vô hình".
    for (const p of r.packages) expect(["ok", "exception", "disallowed", "unknown"]).toContain(p.status);
    expect(r.packages.filter((p: { status: string }) => p.status === "ok" || p.status === "exception").length + r.violations.length + r.devViolations.length).toBe(r.total);
  });
  it("ngoại lệ trong chính sách thật đều còn dùng (không để ngoại lệ ma)", () => {
    expect(r.unusedExceptions).toEqual([]);
  });
  it("CLI thật trên repo thật thoát 0", () => {
    const c = spawnSync(process.execPath, [SCRIPT], { cwd: ROOT, encoding: "utf8" });
    expect(c.status).toBe(0);
    expect(c.stdout).toMatch(/KẾT QUẢ: đạt/);
  });
  it("danh sách cho phép không chứa giấy phép không tương thích GPL-3.0", () => {
    for (const bad of ["GPL-2.0-only", "GPL-2.0", "SSPL-1.0", "BUSL-1.1", "CC-BY-NC-4.0", "Elastic-2.0", "Apache-1.0", "OSL-3.0"]) expect(policy.allowed).not.toContain(bad);
  });
});
