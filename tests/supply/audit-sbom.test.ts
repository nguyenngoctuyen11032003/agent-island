import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error script .mjs không có khai báo kiểu
import { evaluateAudit, formatAudit, isInfraError } from "../../scripts/audit-gate.mjs";
// @ts-expect-error script .mjs không có khai báo kiểu
import { validateSbom } from "../../scripts/sbom.mjs";
import { ROOT } from "./helpers";

let dir = "";
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); dir = ""; });
const tmp = () => (dir = mkdtempSync(join(tmpdir(), "ai-sup-")));

const advisory = (sev: string, id: string) => ({ source: 1, name: "electron", title: `Lỗi ${id}`, url: `https://github.com/advisories/${id}`, severity: sev, range: "<=1" });
const auditJson = (vulns: Record<string, unknown>) => ({ auditReportVersion: 2, vulnerabilities: vulns, metadata: { vulnerabilities: { high: 1 } } });

describe("audit-gate: phân loại kết quả npm audit", () => {
  it("không có lỗ hổng → ok", () => {
    expect(evaluateAudit({ vulnerabilities: {}, metadata: {} }, "", { level: "high" }).status).toBe("ok");
  });
  it("mức dưới ngưỡng bị bỏ qua, mức ≥ ngưỡng làm 'vulnerable'", () => {
    const j = auditJson({ a: { severity: "moderate", via: [], isDirect: true }, b: { severity: "high", via: [advisory("high", "GHSA-1")], isDirect: false, fixAvailable: { name: "b", version: "2.0.0", isSemVerMajor: true } } });
    const r = evaluateAudit(j, "", { level: "high" });
    expect(r.status).toBe("vulnerable");
    expect(r.findings.map((f: { name: string }) => f.name)).toEqual(["b"]);
    expect(r.findings[0].fix).toBe("b@2.0.0 (major)");
    expect(evaluateAudit(j, "", { level: "moderate" }).findings).toHaveLength(2);
  });
  it("--only chỉ xét đúng một gói; khuyến cáo xếp theo mức giảm dần", () => {
    const j = auditJson({ electron: { severity: "high", via: [advisory("low", "GHSA-L"), advisory("high", "GHSA-H"), "chuỗi-bỏ-qua"] }, other: { severity: "critical", via: [] } });
    const r = evaluateAudit(j, "", { level: "high", only: "electron" });
    expect(r.findings.map((f: { name: string }) => f.name)).toEqual(["electron"]);
    expect(r.findings[0].advisories.map((a: { severity: string }) => a.severity)).toEqual(["high", "low"]);
    expect(evaluateAudit(auditJson({ other: { severity: "critical", via: [] } }), "", { level: "high", only: "electron" }).status).toBe("ok");
  });
  it("lỗi mạng/registry là 'infra' (cảnh báo), KHÔNG phải 'vulnerable' và KHÔNG phải 'ok'", () => {
    const infra = [
      evaluateAudit(null, "npm error code ENOTFOUND\nnpm error request to https://registry.npmjs.org failed", {}),
      evaluateAudit({ error: { code: "ENOTFOUND", summary: "audit endpoint returned an error", detail: "getaddrinfo ENOTFOUND registry.npmjs.org" } }, "", {}),
      evaluateAudit({ error: { code: "E503", summary: "Service Unavailable" } }, "", {}),
    ];
    for (const r of infra) { expect(r.status).toBe("infra"); expect(formatAudit(r, { level: "high" })).toMatch(/^::warning::.*KHÔNG coi là đạt/); }
  });
  it("lỗi lạ không phải mạng là 'error' (không im lặng cho qua)", () => {
    expect(evaluateAudit(null, "kaboom", {}).status).toBe("error");
    expect(evaluateAudit({ error: { code: "EAUDITNOLOCK", summary: "cần lockfile" } }, "", {}).status).toBe("error");
    expect(isInfraError("ETIMEDOUT")).toBe(true);
    expect(isInfraError("something else")).toBe(false);
  });
});

describe("audit-gate CLI (đọc JSON đã lưu, không gọi mạng)", () => {
  const run = (obj: unknown, args: string[] = []) => {
    const f = join(tmp(), "audit.json");
    writeFileSync(f, typeof obj === "string" ? obj : JSON.stringify(obj));
    return spawnSync(process.execPath, [join(ROOT, "scripts", "audit-gate.mjs"), "--from-file", f, ...args], { encoding: "utf8" });
  };
  const vuln = auditJson({ electron: { severity: "high", via: [advisory("high", "GHSA-H")], isDirect: true } });
  it("lỗ hổng ≥ high → thoát 1; chế độ --report → thoát 0 nhưng vẫn in", () => {
    const a = run(vuln, ["--level", "high"]);
    expect(a.status).toBe(1);
    expect(a.stdout).toMatch(/electron \[high\]/);
    const b = run(vuln, ["--level", "high", "--report", "--only", "electron"]);
    expect(b.status).toBe(0);
    expect(b.stdout).toMatch(/chế độ báo cáo/);
  });
  it("lỗi hạ tầng → thoát 0 kèm ::warning::, sạch → thoát 0", () => {
    const a = run("npm error code ENOTFOUND registry.npmjs.org");
    expect(a.status).toBe(0);
    expect(a.stdout).toMatch(/::warning::/);
    expect(run({ vulnerabilities: {}, metadata: {} }).status).toBe(0);
  });
  it("mức --level sai → thoát 2", () => {
    expect(run({ vulnerabilities: {} }, ["--level", "huge"]).status).toBe(2);
  });
});

describe("SBOM CycloneDX", () => {
  const good = { bomFormat: "CycloneDX", specVersion: "1.5", metadata: { component: { name: "x" } }, components: [{ name: "a", version: "1.0.0", purl: "pkg:npm/a@1.0.0" }] };
  it("validateSbom chấp nhận BOM đúng và từ chối BOM thiếu/sai", () => {
    expect(validateSbom(good)).toEqual([]);
    expect(validateSbom({ ...good, bomFormat: "SPDX" })).not.toEqual([]);
    expect(validateSbom({ ...good, components: [] })).not.toEqual([]);
    expect(validateSbom({ ...good, components: [{ name: "a" }] })).not.toEqual([]);
    expect(validateSbom({ ...good, metadata: {} })).not.toEqual([]);
    expect(validateSbom(null)).not.toEqual([]);
  });
  it("`npm sbom` thật (lock-only) sinh BOM hợp lệ: bản chạy thật gọn hơn bản đầy đủ", () => {
    const d = tmp();
    const rt = join(d, "rt.json"), full = join(d, "full.json");
    const a = spawnSync(process.execPath, [join(ROOT, "scripts", "sbom.mjs"), "--out", rt], { cwd: ROOT, encoding: "utf8" });
    const b = spawnSync(process.execPath, [join(ROOT, "scripts", "sbom.mjs"), "--out", full, "--all"], { cwd: ROOT, encoding: "utf8" });
    expect(a.status, a.stderr).toBe(0);
    expect(b.status, b.stderr).toBe(0);
    const bomRt = JSON.parse(readFileSync(rt, "utf8"));
    const bomFull = JSON.parse(readFileSync(full, "utf8"));
    expect(validateSbom(bomRt)).toEqual([]);
    expect(validateSbom(bomFull)).toEqual([]);
    expect(bomFull.components.length).toBeGreaterThan(bomRt.components.length);
    const names = bomRt.components.map((c: { name: string }) => c.name);
    for (const n of ["react", "react-dom", "motion", "qrcode-generator"]) expect(names).toContain(n);
    expect(names).not.toContain("vitest");
    expect(bomFull.components.map((c: { name: string }) => c.name)).toContain("electron");
  }, 120_000);
  it("thiếu --out → thoát 1", () => {
    expect(spawnSync(process.execPath, [join(ROOT, "scripts", "sbom.mjs")], { cwd: ROOT, encoding: "utf8" }).status).toBe(1);
  });
});
